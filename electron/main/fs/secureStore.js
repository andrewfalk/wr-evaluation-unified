'use strict';
// electron/main/fs/secureStore.js — 독립형 저장소의 암호화 백엔드(REFACTORING_ROADMAP Phase 3 P3-23c)
//
// 한 데이터 세대 폴더(secure\gen-<n>\) 안의 항목을 종류별로 읽고 쓴다. 평문 백엔드(plainStore.js)와 같은 인터페이스다 —
// 공통 틀은 createItemBackend, 다른 것은 파일 확장자와 부호화(봉투)뿐이다.
//   종류: saved(<id>) · patients(<id>) · index · autosave · settings · presets(custom-presets)
//   읽기: { state: 'absent' } | { state: 'ok', value, text, sha256 } | { state: 'unreadable', reason }
//         — ENOENT만 absent. 입출력 오류·봉투 깨짐·복호화 실패·JSON 해석 실패는 모두 unreadable(조용히 기본값으로 바꾸지 않는다)
//   쓰기: atomicFile의 원자적 쓰기(최종 이름 fsync까지). writeText는 원본 글자 그대로(이전 때 바이트 대조용)
//   지우기는 없다: moveToPending이 옛 사본을 지연 삭제함으로 옮긴다(원칙 4)
// 봉투: 한 줄 JSON {"v":1,"enc":"safeStorage","data":"<base64>"} — 암호화 함수는 주입(safeStorage.encryptString·decryptString).
// 키 확인 파일(secure\keycheck.enc)은 세대 밖에 둔다: writeKeyCheck · checkKey.
// 이 파일은 아직 어디에도 연결하지 않는다(원칙 6).
const path = require('path');
const crypto = require('crypto');
const { sanitizeId } = require('./jsonStore');
const { TMP_PATTERN } = require('./atomicFile');

const KINDS = Object.freeze({
  saved: { dir: 'saved' },
  patients: { dir: 'patients' },
  index: { file: 'index' },
  autosave: { file: 'autosave' },
  settings: { file: 'settings' },
  presets: { file: 'custom-presets' },
});
const COLLECTION_KINDS = Object.freeze(['saved', 'patients']);
const SINGLE_KINDS = Object.freeze(['index', 'autosave', 'settings', 'presets']);

const ENVELOPE_VERSION = 1;
const ENVELOPE_ENC = 'safeStorage';
const KEYCHECK_FILE = 'keycheck.enc';
const KEYCHECK_PREFIX = 'wr-keycheck-v1:';

const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');
const isContainer = (v) => v !== null && typeof v === 'object';

function assertKind(kind) {
  if (!Object.prototype.hasOwnProperty.call(KINDS, kind)) throw new Error(`store: unknown kind ${String(kind).slice(0, 30)}`);
}

/** 항목 id 규칙(sanitizeId와 같은 문자 집합). 맞으면 그 id, 아니면 null. */
function validId(id) {
  try { return sanitizeId(id); } catch { return null; }
}

/**
 * 종류별 항목 저장 틀(두 백엔드 공통).
 * @param {{
 *   atomic: ReturnType<import('./atomicFile').createAtomicFile>,
 *   rootDir: string,
 *   ext: string,
 *   encodeText: (text: string) => string,
 *   decode: (data: Buffer) => ({ ok: true, text: string } | { ok: false, reason: string }),
 *   formatValue: (value: unknown) => string,
 * }} spec
 */
function createItemBackend(spec) {
  const { atomic, rootDir, ext, encodeText, decode, formatValue } = spec;

  function relPathOf(kind, id) {
    assertKind(kind);
    const k = KINDS[kind];
    if (k.dir) {
      const safe = sanitizeId(id);
      return path.join(k.dir, `${safe}${ext}`);
    }
    return `${k.file}${ext}`;
  }
  const pathOf = (kind, id) => path.join(rootDir, relPathOf(kind, id));

  /** 파일 내용(Buffer)을 해석한다 — 봉투·복호화·JSON까지. */
  function decodeItem(data) {
    const d = decode(data);
    if (!d.ok) return { state: 'unreadable', reason: d.reason };
    let value;
    try { value = JSON.parse(d.text); } catch { return { state: 'unreadable', reason: 'json' }; }
    return { state: 'ok', value, text: d.text, sha256: sha256(d.text) };
  }

  function read(kind, id) {
    const r = atomic.readStrict(pathOf(kind, id));
    if (r.state !== 'ok') return r;
    return decodeItem(r.data);
  }

  function writeText(kind, id, text) {
    if (typeof text !== 'string') throw new Error('store: writeText needs a string');
    // 해석되지 않는 글자와 최상위가 객체·배열이 아닌 값은 쓰지 않는다(던진다) — 저장 항목은 모두 객체·배열이다. 그래야 끊긴 임시
    // 파일의 앞부분이 우연히 해석되는 일(예: 숫자 123456이 123에서 잘림)이 없다(잘린 객체·배열은 해석되지 않는다).
    if (!isContainer(JSON.parse(text))) throw new Error('store: top-level value must be an object or array');
    const target = pathOf(kind, id);
    atomic.ensureDir(path.dirname(target));
    atomic.writeAtomic(target, encodeText(text));
    return { sha256: sha256(text) };
  }

  function write(kind, id, value) {
    return writeText(kind, id, formatValue(value));
  }

  /**
   * 옛 사본을 지우지 않고 pendingDir 아래 같은 상대 경로로 옮긴다.
   * 그 항목의 남은 임시 파일(끊긴 덮어쓰기)도 먼저 함께 옮긴다 — 남겨 두면 다음 복구가 최종 파일이 없다고 보고 그것을 되살린다.
   * 폴더 목록을 읽지 못하거나 하나라도 옮기지 못하면 던진다(최종 파일은 그 자리에 남는다).
   * @returns {'moved' | 'absent'}  최종 파일 기준
   */
  function moveToPending(kind, id, pendingDir) {
    const rel = relPathOf(kind, id);
    const itemDir = path.dirname(pathOf(kind, id));
    const base = path.basename(rel);
    const listed = atomic.listDir(itemDir);
    if (listed.state !== 'ok') {
      const err = new Error(`store: cannot list ${path.basename(itemDir)}`);
      err.code = listed.reason;
      throw err;
    }
    const baseKey = base.toLowerCase(); // Windows 폴더는 대소문자를 가리지 않는다 — 같은 최종 파일을 가리키는 임시 파일은 모두
    for (const name of listed.names) {
      const m = TMP_PATTERN.exec(name);
      if (!m || m[1].toLowerCase() !== baseKey) continue;
      atomic.moveAside(path.join(itemDir, name), path.join(pendingDir, path.dirname(rel), name));
    }
    return atomic.moveAside(pathOf(kind, id), path.join(pendingDir, rel));
  }

  /**
   * 모음 종류(saved·patients)의 항목 목록(엄격). 이름 규칙에 맞는 id와 맞지 않는 파일 이름을 나눠 돌려준다.
   * 임시 파일(.tmp)은 항목이 아니다.
   */
  function list(kind) {
    assertKind(kind);
    const k = KINDS[kind];
    if (!k.dir) throw new Error(`store: ${kind} is not a collection`);
    const listed = atomic.listDir(path.join(rootDir, k.dir));
    if (listed.state !== 'ok') return listed;
    const ids = [];
    const badNames = [];
    for (const name of listed.names) {
      if (!name.endsWith(ext)) continue;
      const id = name.slice(0, -ext.length);
      if (validId(id) === id) ids.push(id); else badNames.push(name);
    }
    return { state: 'ok', ids, badNames };
  }

  /** 모든 항목을 엄격하게 읽어 본다. 목록을 읽지 못한 모음은 listErrors로. */
  function verifyAll() {
    const items = [];
    const listErrors = [];
    const badNames = [];
    for (const kind of COLLECTION_KINDS) {
      const l = list(kind);
      if (l.state !== 'ok') { listErrors.push({ kind, reason: l.reason }); continue; }
      for (const name of l.badNames) badNames.push({ kind, name });
      for (const id of l.ids) {
        const r = read(kind, id);
        items.push({ kind, id, state: r.state, ...(r.state === 'ok' ? { sha256: r.sha256 } : {}), ...(r.state === 'unreadable' ? { reason: r.reason } : {}) });
      }
    }
    for (const kind of SINGLE_KINDS) {
      const r = read(kind);
      if (r.state === 'absent') continue;
      items.push({ kind, id: null, state: r.state, ...(r.state === 'ok' ? { sha256: r.sha256 } : {}), ...(r.state === 'unreadable' ? { reason: r.reason } : {}) });
    }
    return { items, listErrors, badNames };
  }

  /**
   * 남은 임시 파일 복구(지우지 않는다) — 내용이 온전히 해석될 때만 이름 바꾸기를 마저 한다.
   * 폴더 목록을 읽지 못하면 listErrors로 알린다(복구하지 못한 임시 파일이 있을 수 있다 — 빈 폴더와 구분한다).
   */
  function recoverTemps() {
    // 온전함 = 끝까지 해석되고 최상위가 객체·배열(writeText가 그것만 쓴다 — 잘린 앞부분이 우연히 해석되는 값을 승격하지 않게)
    const validate = (data) => {
      const d = decodeItem(data);
      return d.state === 'ok' && isContainer(d.value);
    };
    const out = { recovered: [], orphans: [], unsynced: [], listErrors: [] };
    const dirs = [rootDir, ...COLLECTION_KINDS.map((k) => path.join(rootDir, KINDS[k].dir))];
    for (const dir of dirs) {
      const r = atomic.recoverTemps(dir, validate);
      const rel = path.relative(rootDir, dir).split(path.sep).join('/');
      const prefix = rel ? `${rel}/` : '';
      if (r.listError) out.listErrors.push({ dir: rel || '.', reason: r.listError });
      for (const name of r.recovered) out.recovered.push(prefix + name);
      for (const o of r.orphans) out.orphans.push({ name: prefix + o.name, reason: o.reason });
      for (const u of r.unsynced) out.unsynced.push({ name: prefix + u.name, reason: u.reason });
    }
    return out;
  }

  return { rootDir, ext, pathOf, relPathOf, read, write, writeText, moveToPending, list, verifyAll, recoverTemps, decodeItem };
}

/** 봉투 만들기·풀기(암호화 함수 주입). */
function createEnvelopeCodec({ encryptString, decryptString }) {
  return {
    encodeText(text) {
      const data = encryptString(text).toString('base64');
      return `${JSON.stringify({ v: ENVELOPE_VERSION, enc: ENVELOPE_ENC, data })}\n`;
    },
    decode(buf) {
      let env;
      try { env = JSON.parse(buf.toString('utf8')); } catch { return { ok: false, reason: 'envelope' }; }
      if (!env || env.v !== ENVELOPE_VERSION || env.enc !== ENVELOPE_ENC || typeof env.data !== 'string') return { ok: false, reason: 'envelope' };
      let text;
      try { text = decryptString(Buffer.from(env.data, 'base64')); } catch { return { ok: false, reason: 'decrypt' }; }
      if (typeof text !== 'string') return { ok: false, reason: 'decrypt' };
      return { ok: true, text };
    },
  };
}

/**
 * 암호화 백엔드 — 한 세대 폴더.
 * @param {{ atomic: object, genDir: string, encryptString: (s: string) => Buffer, decryptString: (b: Buffer) => string }} opts
 */
function createSecureStore({ atomic, genDir, encryptString, decryptString }) {
  const codec = createEnvelopeCodec({ encryptString, decryptString });
  return createItemBackend({
    atomic,
    rootDir: genDir,
    ext: '.enc',
    encodeText: codec.encodeText,
    decode: codec.decode,
    formatValue: (value) => JSON.stringify(value),
  });
}

/** 키 확인 토큰을 쓴다(secure\keycheck.enc). */
function writeKeyCheck({ atomic, secureDir, encryptString, randomHex = () => crypto.randomBytes(16).toString('hex') }) {
  const codec = createEnvelopeCodec({ encryptString, decryptString: () => { throw new Error('unused'); } });
  atomic.ensureDir(secureDir);
  atomic.writeAtomic(path.join(secureDir, KEYCHECK_FILE), codec.encodeText(`${KEYCHECK_PREFIX}${randomHex()}`));
}

/**
 * 키 확인. 'ok' — 지금 열쇠로 풀린다 · 'mismatch' — 봉투는 맞는데 풀리지 않는다(열쇠가 바뀜) ·
 * 'absent' — 파일 없음 · 'unreadable' — 읽지 못함·봉투 깨짐·내용이 토큰이 아님.
 * @returns {{ state: 'ok'|'mismatch'|'absent'|'unreadable', reason?: string }}
 */
function checkKey({ atomic, secureDir, decryptString }) {
  const r = atomic.readStrict(path.join(secureDir, KEYCHECK_FILE));
  if (r.state === 'absent') return { state: 'absent' };
  if (r.state === 'unreadable') return { state: 'unreadable', reason: r.reason };
  const d = createEnvelopeCodec({ encryptString: () => Buffer.alloc(0), decryptString }).decode(r.data);
  if (!d.ok) return d.reason === 'decrypt' ? { state: 'mismatch' } : { state: 'unreadable', reason: d.reason };
  if (!d.text.startsWith(KEYCHECK_PREFIX)) return { state: 'unreadable', reason: 'token' };
  return { state: 'ok' };
}

module.exports = {
  KINDS, COLLECTION_KINDS, SINGLE_KINDS, KEYCHECK_FILE,
  createItemBackend, createEnvelopeCodec, createSecureStore, writeKeyCheck, checkKey, validId, sha256,
};
