'use strict';
// electron/main/backup/backupFormat.js — 독립형 백업 파일(.wrbackup) 형식(REFACTORING_ROADMAP Phase 3 P3-27a, 구간 B 계획 8절). 순수 모듈.
//
// 파일 = 44바이트 이진 머리글 + AES-256-GCM 본문(암호문 ‖ 인증 태그 16). 머리글 전체가 AAD다.
//   머리글: 매직 'WRBACKUP'(8) · 형식 버전 u16 · KDF 종류 u8(1 = scrypt) · log2 N u8 · r u8 · p u8 · 예비 u16(0) · salt 16 · nonce 12
//   키: scrypt(비밀번호, salt, 32, { N, r, p, maxmem 64 MiB }) — 가져올 때는 매개변수 범위와 필요 메모리 상한을 먼저 검사한다
// **인증이 끝나기 전에는 본문을 해석하지 않는다**(압축 해제·프레임 읽기는 인증 뒤). 인증 실패는 비밀번호 틀림과 변조를 가르지 않는다.
// 본문(평문) = deflateRaw(프레임 열). 프레임 = 종류 u8 · id 바이트 길이 u16 · id(UTF-8) · JSON 바이트 길이 u32 · JSON(UTF-8).
//   첫 프레임은 목록표(종류 0): { v: 1, counts: {종류: 개수}, frames: [{ kind, id, sha256 }] } — 뒤 프레임의 순서·개수·sha256(JSON 글자)과 맞아야 한다.
//   담는 것: 저장 목록(saved) · 환자(patients) · 목록(index) · 자동저장(autosave) · 설정(settings — API 키 칸 없음) · 사용자 프리셋(presets).
// **프레임 검증기는 하나**(validateFrames)다 — 내보내기의 마지막 확인(다시 읽어 풀기)과 가져오기가 같은 decodeBackup을 쓴다.
// 모르는 형식 버전 · 모르는 항목 종류는 전체를 거부한다.
const crypto = require('crypto');
const zlib = require('zlib');
const { ALL_FIELDS: KEY_FIELDS } = require('../secrets/keyFields');

const BACKUP_EXT = '.wrbackup';
const MAGIC = Buffer.from('WRBACKUP', 'ascii');
const FORMAT_VERSION = 1;
const HEADER_BYTES = 44;
const SALT_BYTES = 16;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const KDF_SCRYPT = 1;
const MiB = 1024 * 1024;
/** 기본 키 유도 매개변수(계획 8절 — S0 실측: x64 약 0.29초 · ia32 약 0.42초, 메모리 약 32 MiB) */
const DEFAULT_KDF = Object.freeze({ logN: 15, r: 8, p: 3 });
const SCRYPT_MAXMEM = 64 * MiB;
/** 가져올 때 받는 범위 — 필요 메모리(128·N·r)는 32 MiB 이하 */
const KDF_RANGE = Object.freeze({ logN: [14, 17], r: [1, 16], p: [1, 4], memBytes: 32 * MiB });
/** 크기 상한(멈춤 ① 확정 — 파일 · 압축을 푼 본문 합계) */
const LIMITS = Object.freeze({ fileBytes: 100 * MiB, contentBytes: 100 * MiB });
/** 백업 비밀번호 최소 길이(사용자 결정 A — 조합 규칙 없음) */
const MIN_PASSWORD_LENGTH = 10;

const KIND_CODES = Object.freeze({ manifest: 0, saved: 1, patients: 2, index: 3, autosave: 4, settings: 5, presets: 6 });
const CODE_KINDS = Object.freeze(Object.fromEntries(Object.entries(KIND_CODES).map(([k, c]) => [c, k])));
const COLLECTION_KINDS = Object.freeze(['saved', 'patients']);
const SINGLE_KINDS = Object.freeze(['index', 'autosave', 'settings', 'presets']);
const DATA_KINDS = Object.freeze([...COLLECTION_KINDS, ...SINGLE_KINDS]);
const ID_PATTERN = /^[\w-]+$/; // jsonStore.sanitizeId와 같은 규칙(파일 이름이 된다)
const ID_MAX_BYTES = 200;
// Windows 예약 이름(대소문자 무시 — 'CON.enc'처럼 확장자가 붙어도 열리지 않는다)
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

class BackupFormatError extends Error {
  constructor(reason, detail) {
    super(`backup: ${reason}${detail ? ` (${detail})` : ''}`);
    this.name = 'BackupFormatError';
    this.code = 'BACKUP_FORMAT';
    this.reason = reason;
    this.detail = detail ?? null;
  }
}
const fail = (reason, detail) => ({ ok: false, reason, ...(detail !== undefined ? { detail: String(detail) } : {}) });

const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');
const isContainer = (v) => v !== null && typeof v === 'object';
const isPlainObject = (v) => isContainer(v) && !Array.isArray(v);

function scryptMemBytes({ logN, r }) { return 128 * (2 ** logN) * r; }

function kdfParamsOk(k) {
  const inRange = (v, [lo, hi]) => Number.isInteger(v) && v >= lo && v <= hi;
  // scrypt 자체의 제약 N < 2^(16·r)도 본다(어기면 키 유도가 던진다 — 범위 밖과 같이 kdf_params로)
  return inRange(k.logN, KDF_RANGE.logN) && inRange(k.r, KDF_RANGE.r) && inRange(k.p, KDF_RANGE.p) && k.logN < 16 * k.r && scryptMemBytes(k) <= KDF_RANGE.memBytes;
}

function deriveKey(password, salt, k) {
  return crypto.scryptSync(Buffer.from(String(password), 'utf8'), salt, KEY_BYTES, { N: 2 ** k.logN, r: k.r, p: k.p, maxmem: SCRYPT_MAXMEM });
}

function writeHeader({ kdf, salt, nonce }) {
  const h = Buffer.alloc(HEADER_BYTES);
  MAGIC.copy(h, 0);
  h.writeUInt16BE(FORMAT_VERSION, 8);
  h.writeUInt8(KDF_SCRYPT, 10);
  h.writeUInt8(kdf.logN, 11);
  h.writeUInt8(kdf.r, 12);
  h.writeUInt8(kdf.p, 13);
  h.writeUInt16BE(0, 14);
  salt.copy(h, 16);
  nonce.copy(h, 32);
  return h;
}

/**
 * 머리글만 읽는다(인증 전 — 매개변수 검사에만 쓴다).
 * @returns {{ ok: true, header: Buffer, kdf: { logN: number, r: number, p: number }, salt: Buffer, nonce: Buffer } | { ok: false, reason: string }}
 */
function parseHeader(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < HEADER_BYTES + TAG_BYTES) return fail('not_backup');
  if (!buf.subarray(0, 8).equals(MAGIC)) return fail('not_backup');
  if (buf.readUInt16BE(8) !== FORMAT_VERSION) return fail('unsupported_version');
  if (buf.readUInt8(10) !== KDF_SCRYPT || buf.readUInt16BE(14) !== 0) return fail('unsupported_version');
  const kdf = { logN: buf.readUInt8(11), r: buf.readUInt8(12), p: buf.readUInt8(13) };
  if (!kdfParamsOk(kdf)) return fail('kdf_params');
  return { ok: true, header: buf.subarray(0, HEADER_BYTES), kdf, salt: buf.subarray(16, 32), nonce: buf.subarray(32, HEADER_BYTES) };
}

// ── 프레임 ────────────────────────────────────────────────────────────────
function encodeFrames(frames) {
  const parts = [];
  for (const f of frames) {
    const id = Buffer.from(f.id ?? '', 'utf8');
    const text = Buffer.from(f.text, 'utf8');
    const head = Buffer.alloc(7);
    head.writeUInt8(KIND_CODES[f.kind], 0);
    head.writeUInt16BE(id.length, 1);
    head.writeUInt32BE(text.length, 3);
    parts.push(head.subarray(0, 3), id, head.subarray(3, 7), text);
  }
  return Buffer.concat(parts);
}

/** 프레임 열 → [{ kind, id, text }]. 모르는 종류 · 잘린 프레임 · UTF-8이 아닌 글자는 거부한다. */
function decodeFrames(buf) {
  const frames = [];
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  let at = 0;
  while (at < buf.length) {
    if (at + 3 > buf.length) return fail('invalid', 'truncated');
    const code = buf.readUInt8(at);
    const kind = CODE_KINDS[code];
    if (!kind) return fail('invalid', `unknown_kind:${code}`);
    const idLen = buf.readUInt16BE(at + 1);
    at += 3;
    if (at + idLen + 4 > buf.length) return fail('invalid', 'truncated');
    let id;
    let text;
    try {
      id = utf8.decode(buf.subarray(at, at + idLen));
      at += idLen;
      const textLen = buf.readUInt32BE(at);
      at += 4;
      if (at + textLen > buf.length) return fail('invalid', 'truncated');
      text = utf8.decode(buf.subarray(at, at + textLen));
      at += textLen;
    } catch {
      return fail('invalid', 'utf8');
    }
    frames.push({ kind, id: id === '' ? null : id, text });
  }
  return { ok: true, frames };
}

function checkId(kind, id) {
  if (COLLECTION_KINDS.includes(kind)) {
    if (typeof id !== 'string' || !ID_PATTERN.test(id) || Buffer.byteLength(id, 'utf8') > ID_MAX_BYTES) return 'bad_id';
    if (WINDOWS_RESERVED.test(id)) return 'reserved_id';
    return null;
  }
  return id === null || id === undefined ? null : 'bad_id';
}

/**
 * 프레임 검증기(하나뿐 — 내보내기의 마지막 확인과 가져오기가 같이 쓴다).
 * 허용 종류 · 목록표가 첫 프레임 · id 규칙 · Windows 예약 이름 · 대소문자만 다른 중복 · 한 벌짜리 종류는 하나 · JSON 모양 ·
 * 저장 항목·환자의 id = 값의 id · 설정에 API 키 칸 없음 · 목록이 가리키는 환자가 모두 있음 · 목록표의 개수와 sha256.
 * @param {Array<{ kind: string, id: string|null, text: string }>} frames
 * @returns {{ ok: true, entries: Array<{ kind: string, id: string|null, text: string, value: unknown, sha256: string }>, manifest: object } | { ok: false, reason: 'invalid', detail: string }}
 */
function validateFrames(frames) {
  if (!Array.isArray(frames) || frames.length === 0) return fail('invalid', 'empty');
  const [head, ...rest] = frames;
  if (head.kind !== 'manifest' || head.id !== null) return fail('invalid', 'manifest_first');
  let manifest;
  try { manifest = JSON.parse(head.text); } catch { return fail('invalid', 'manifest_json'); }
  if (!isPlainObject(manifest) || manifest.v !== 1 || !isPlainObject(manifest.counts) || !Array.isArray(manifest.frames)) return fail('invalid', 'manifest_shape');
  if (manifest.frames.length !== rest.length) return fail('invalid', 'manifest_count');

  const entries = [];
  const seen = new Map(); // kind → Set(소문자 id)
  const counts = {};
  for (let i = 0; i < rest.length; i += 1) {
    const f = rest[i];
    if (!DATA_KINDS.includes(f.kind)) return fail('invalid', `kind:${f.kind}`);
    const idProblem = checkId(f.kind, f.id);
    if (idProblem) return fail('invalid', `${idProblem}:${f.kind}`);
    const key = f.id === null ? '' : f.id.toLowerCase();
    const set = seen.get(f.kind) ?? new Set();
    if (set.has(key)) return fail('invalid', `duplicate:${f.kind}`);
    set.add(key);
    seen.set(f.kind, set);
    const m = manifest.frames[i];
    const digest = sha256(f.text);
    if (!isPlainObject(m) || m.kind !== f.kind || (m.id ?? null) !== f.id || m.sha256 !== digest) return fail('invalid', `manifest_mismatch:${i}`);
    let value;
    try { value = JSON.parse(f.text); } catch { return fail('invalid', `json:${f.kind}`); }
    if (!isContainer(value)) return fail('invalid', `shape:${f.kind}`);
    if (COLLECTION_KINDS.includes(f.kind) && (!isPlainObject(value) || value.id !== f.id)) return fail('invalid', `id_mismatch:${f.kind}`);
    if (f.kind === 'index' && !Array.isArray(value)) return fail('invalid', 'shape:index');
    if (f.kind === 'settings' && (!isPlainObject(value) || KEY_FIELDS.some((k) => Object.prototype.hasOwnProperty.call(value, k)))) return fail('invalid', 'settings_key_fields');
    counts[f.kind] = (counts[f.kind] ?? 0) + 1;
    entries.push({ kind: f.kind, id: f.id, text: f.text, value, sha256: digest });
  }
  for (const k of new Set([...Object.keys(counts), ...Object.keys(manifest.counts)])) {
    if (!DATA_KINDS.includes(k) || (counts[k] ?? 0) !== manifest.counts[k]) return fail('invalid', `counts:${k}`);
  }
  // 목록 대조: 목록이 가리키는 환자가 모두 있고, 목록의 id는 규칙에 맞고 겹치지 않는다
  const index = entries.find((e) => e.kind === 'index');
  if (index) {
    const patients = new Set(entries.filter((e) => e.kind === 'patients').map((e) => e.id));
    const listed = new Set();
    for (const meta of index.value) {
      const id = isPlainObject(meta) ? meta.id : undefined;
      if (checkId('patients', id)) return fail('invalid', 'index_bad_id');
      if (listed.has(id)) return fail('invalid', 'index_duplicate');
      listed.add(id);
      if (!patients.has(id)) return fail('invalid', 'listed_missing');
    }
  }
  return { ok: true, entries, manifest };
}

/** 항목 → 프레임(목록표 포함). 설정의 API 키 칸은 뺀다. */
function buildFrames(entries) {
  const frames = [];
  for (const e of entries) {
    if (!DATA_KINDS.includes(e?.kind)) throw new BackupFormatError('invalid', `kind:${e?.kind}`);
    let value = e.value;
    if (e.kind === 'settings' && isPlainObject(value)) {
      value = { ...value };
      for (const k of KEY_FIELDS) delete value[k];
    }
    const text = JSON.stringify(value);
    if (typeof text !== 'string') throw new BackupFormatError('invalid', `json:${e.kind}`);
    frames.push({ kind: e.kind, id: COLLECTION_KINDS.includes(e.kind) ? e.id : null, text });
  }
  const counts = {};
  for (const f of frames) counts[f.kind] = (counts[f.kind] ?? 0) + 1;
  const manifest = { v: 1, counts, frames: frames.map((f) => ({ kind: f.kind, id: f.id, sha256: sha256(f.text) })) };
  return [{ kind: 'manifest', id: null, text: JSON.stringify(manifest) }, ...frames];
}

/**
 * 백업 파일 만들기. 같은 검증기를 먼저 통과해야 한다(통과하지 못하는 내용은 만들지 않는다).
 * @param {{ entries: Array<{ kind: string, id?: string, value: unknown }>, password: string,
 *           randomBytes?: (n: number) => Buffer, kdf?: { logN: number, r: number, p: number } }} o
 * @returns {Buffer}
 */
function encodeBackup({ entries, password, randomBytes = crypto.randomBytes, kdf = DEFAULT_KDF }) {
  if (typeof password !== 'string' || [...password].length < MIN_PASSWORD_LENGTH) throw new BackupFormatError('weak_password');
  if (!kdfParamsOk(kdf)) throw new BackupFormatError('kdf_params');
  const frames = buildFrames(entries);
  const v = validateFrames(frames);
  if (!v.ok) throw new BackupFormatError(v.reason, v.detail);
  const plain = encodeFrames(frames);
  if (plain.length > LIMITS.contentBytes) throw new BackupFormatError('too_large', 'content');
  const body = zlib.deflateRawSync(plain, { level: 6 });
  const salt = randomBytes(SALT_BYTES);
  const nonce = randomBytes(NONCE_BYTES);
  const header = writeHeader({ kdf, salt, nonce });
  const key = deriveKey(password, salt, kdf);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(header);
  const out = Buffer.concat([header, cipher.update(body), cipher.final(), cipher.getAuthTag()]);
  if (out.length > LIMITS.fileBytes) throw new BackupFormatError('too_large', 'file');
  return out;
}

/**
 * 백업 파일 풀기(가져오기 · 내보내기의 마지막 확인). 순서: 크기 상한 → 머리글 → 키 유도 → 인증 → 압축 해제(상한) → 프레임 → 검증기.
 * @param {Buffer} buf
 * @param {string} password
 * @returns {{ ok: true, entries: Array<object>, manifest: object } |
 *           { ok: false, reason: 'too_large'|'not_backup'|'unsupported_version'|'kdf_params'|'auth'|'invalid', detail?: string }}
 */
function decodeBackup(buf, password) {
  if (!Buffer.isBuffer(buf)) return fail('not_backup');
  if (buf.length > LIMITS.fileBytes) return fail('too_large', 'file');
  const h = parseHeader(buf);
  if (!h.ok) return h;
  let body;
  try {
    const key = deriveKey(password, h.salt, h.kdf);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, h.nonce);
    decipher.setAAD(h.header);
    decipher.setAuthTag(buf.subarray(buf.length - TAG_BYTES));
    body = Buffer.concat([decipher.update(buf.subarray(HEADER_BYTES, buf.length - TAG_BYTES)), decipher.final()]);
  } catch {
    return fail('auth'); // 비밀번호 틀림과 변조를 가르지 않는다(문구는 하나)
  }
  let plain;
  try {
    plain = zlib.inflateRawSync(body, { maxOutputLength: LIMITS.contentBytes });
  } catch (err) {
    return err?.code === 'ERR_BUFFER_TOO_LARGE' ? fail('too_large', 'content') : fail('invalid', 'inflate');
  }
  const d = decodeFrames(plain);
  if (!d.ok) return d;
  return validateFrames(d.frames);
}

module.exports = {
  BACKUP_EXT, FORMAT_VERSION, HEADER_BYTES, DEFAULT_KDF, KDF_RANGE, LIMITS, MIN_PASSWORD_LENGTH, DATA_KINDS, COLLECTION_KINDS, SINGLE_KINDS,
  BackupFormatError, encodeBackup, decodeBackup, parseHeader, validateFrames, buildFrames, encodeFrames, decodeFrames,
};
