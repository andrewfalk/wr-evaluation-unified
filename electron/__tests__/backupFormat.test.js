// 독립형 백업 파일 형식(Phase 3 구간 B 계획 8절, P3-27a): 머리글 · scrypt · AES-256-GCM(머리글 = AAD) · 압축한 프레임 열 · 하나뿐인
// 프레임 검증기. 아직 어디에도 연결하지 않는다(P3-27b). 픽스처는 지어낸 값이고 비밀번호는 시험용 글자다.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const b = require('../main/backup/backupFormat.js');

const PW = 'test-password-0'; // 시험용
const FAST = { logN: 14, r: 1, p: 1 }; // 시험 속도용(받는 범위 안)
const patient = (id) => ({ id, data: { shared: { name: `합성 ${id}` }, modules: {}, activeModules: [] } });
const full = () => [
  { kind: 'saved', id: 'item-1', value: { id: 'item-1', name: '합성 저장', patients: [patient('p-1')] } },
  { kind: 'patients', id: 'p-1', value: patient('p-1') },
  { kind: 'patients', id: 'p-2', value: patient('p-2') },
  { kind: 'index', value: [{ id: 'p-1' }, { id: 'p-2' }] },
  { kind: 'autosave', value: { patients: [patient('p-1')] } },
  { kind: 'settings', value: { theme: 'dark', geminiApiKey: 'x-test', claudeApiKey: 'y-test', __shellAiKeyState: { gemini: 'set' } } },
  { kind: 'presets', value: [{ id: 'preset-1' }] },
];
const encode = (entries = full(), o = {}) => b.encodeBackup({ entries, password: PW, kdf: FAST, ...o });

/** 형식 그대로 봉하기(검증기를 거치지 않는다 — 가져오기가 손으로 만든 파일을 거부하는지 보는 데만 쓴다) */
function seal(plain, { password = PW, kdf = FAST, version = 1, compress = true } = {}) {
  const header = Buffer.alloc(44);
  Buffer.from('WRBACKUP', 'ascii').copy(header, 0);
  header.writeUInt16BE(version, 8);
  header.writeUInt8(1, 10);
  header.writeUInt8(kdf.logN, 11);
  header.writeUInt8(kdf.r, 12);
  header.writeUInt8(kdf.p, 13);
  const salt = crypto.randomBytes(16);
  const nonce = crypto.randomBytes(12);
  salt.copy(header, 16);
  nonce.copy(header, 32);
  const key = crypto.scryptSync(password, salt, 32, { N: 2 ** kdf.logN, r: kdf.r, p: kdf.p, maxmem: 64 * 1024 * 1024 });
  const c = crypto.createCipheriv('aes-256-gcm', key, nonce);
  c.setAAD(header);
  const body = compress ? zlib.deflateRawSync(plain) : plain;
  return Buffer.concat([header, c.update(body), c.final(), c.getAuthTag()]);
}
/** 프레임을 손으로 고쳐 봉한다 */
function sealFrames(mutate) {
  const frames = b.buildFrames(full());
  mutate(frames);
  return seal(b.encodeFrames(frames));
}
const sha = (t) => crypto.createHash('sha256').update(t, 'utf8').digest('hex');
/** 목록표를 다시 맞춘다(검증기의 다른 규칙만 보려고) */
function remanifest(frames) {
  const rest = frames.slice(1);
  const counts = {};
  for (const f of rest) counts[f.kind] = (counts[f.kind] ?? 0) + 1;
  frames[0] = { kind: 'manifest', id: null, text: JSON.stringify({ v: 1, counts, frames: rest.map((f) => ({ kind: f.kind, id: f.id, sha256: sha(f.text) })) }) };
}

describe('왕복', () => {
  it('여섯 가지를 담고 그대로 푼다 — 설정의 API 키 칸·셸 전용 상태 칸은 담지 않는다', () => {
    const buf = encode();
    expect(buf.subarray(0, 8).toString('ascii')).toBe('WRBACKUP');
    expect(buf.includes(Buffer.from('x-test'))).toBe(false);
    const d = b.decodeBackup(buf, PW);
    expect(d.ok).toBe(true);
    expect(d.entries.map((e) => `${e.kind}:${e.id}`)).toEqual(['saved:item-1', 'patients:p-1', 'patients:p-2', 'index:null', 'autosave:null', 'settings:null', 'presets:null']);
    expect(d.entries.find((e) => e.kind === 'settings').value).toEqual({ theme: 'dark' });
    expect(d.entries.find((e) => e.kind === 'patients' && e.id === 'p-2').value).toEqual(patient('p-2'));
    expect(d.manifest.counts).toEqual({ saved: 1, patients: 2, index: 1, autosave: 1, settings: 1, presets: 1 });
    for (const e of d.entries) expect(e.sha256).toBe(sha(e.text));
  });

  it('기본 키 유도 매개변수(N=2^15, r=8, p=3)로도 왕복한다 — 매번 salt·nonce가 다르다', () => {
    const a = b.encodeBackup({ entries: full(), password: PW });
    const c = b.encodeBackup({ entries: full(), password: PW });
    expect(a.readUInt8(11)).toBe(15);
    expect([a.readUInt8(12), a.readUInt8(13)]).toEqual([8, 3]);
    expect(a.subarray(16, 44).equals(c.subarray(16, 44))).toBe(false);
    expect(b.decodeBackup(a, PW).ok).toBe(true);
  });

  it('빈 백업(항목 없음)도 왕복한다 · 비밀번호는 글자 수(코드 포인트)로 10자 이상', () => {
    expect(b.decodeBackup(encode([]), PW)).toMatchObject({ ok: true, entries: [] });
    expect(() => b.encodeBackup({ entries: [], password: '123456789', kdf: FAST })).toThrow(expect.objectContaining({ reason: 'weak_password' }));
    const ko = '가나다라마바사아자차';
    expect(b.decodeBackup(b.encodeBackup({ entries: [], password: ko, kdf: FAST }), ko).ok).toBe(true);
  });
});

describe('인증 전에는 해석하지 않는다 · 인증 실패 사유는 하나', () => {
  it('비밀번호 틀림 · 본문 변조 · 머리글(AAD) 변조 · 태그 변조 → 모두 auth', () => {
    const buf = encode();
    expect(b.decodeBackup(buf, 'wrong-password-0')).toEqual({ ok: false, reason: 'auth' });
    for (const at of [60, 20, 40, buf.length - 1]) {
      const t = Buffer.from(buf);
      t[at] ^= 1;
      expect(b.decodeBackup(t, PW)).toEqual({ ok: false, reason: 'auth' });
    }
  });

  it('매직이 다름 · 너무 짧음 · 버퍼 아님 → not_backup / 모르는 형식 버전 · KDF 종류 · 예비 칸 → unsupported_version', () => {
    const buf = encode();
    const m = Buffer.from(buf); m[0] = 0x58;
    expect(b.decodeBackup(m, PW).reason).toBe('not_backup');
    expect(b.decodeBackup(buf.subarray(0, 59), PW).reason).toBe('not_backup');
    expect(b.decodeBackup('not a buffer', PW).reason).toBe('not_backup');
    expect(b.decodeBackup(seal(Buffer.alloc(0), { version: 2 }), PW).reason).toBe('unsupported_version');
    const k = Buffer.from(buf); k[10] = 2;
    expect(b.decodeBackup(k, PW).reason).toBe('unsupported_version');
    const r = Buffer.from(buf); r[15] = 1;
    expect(b.decodeBackup(r, PW).reason).toBe('unsupported_version');
  });

  it.each([
    ['N이 너무 큼', { logN: 18, r: 1, p: 1 }],
    ['N이 너무 작음', { logN: 13, r: 8, p: 1 }],
    ['r = 0', { logN: 14, r: 0, p: 1 }],
    ['p가 너무 큼', { logN: 14, r: 1, p: 5 }],
    ['필요 메모리가 32 MiB를 넘음', { logN: 17, r: 8, p: 1 }],
    ['scrypt 제약 N < 2^(16·r) 위반', { logN: 16, r: 1, p: 1 }],
  ])('키 유도 매개변수 범위 밖(%s) → 키를 유도하지 않고 kdf_params', (_l, kdf) => {
    const buf = encode([]);
    const t = Buffer.from(buf);
    t[11] = kdf.logN; t[12] = kdf.r; t[13] = kdf.p;
    expect(b.decodeBackup(t, PW).reason).toBe('kdf_params');
    expect(() => encode([], { kdf })).toThrow(expect.objectContaining({ reason: 'kdf_params' }));
  });
});

describe('크기 상한(파일 100 MB · 압축을 푼 본문 100 MB)', () => {
  it('파일이 상한을 넘으면 머리글도 보지 않고 too_large', () => {
    expect(b.decodeBackup(Buffer.alloc(b.LIMITS.fileBytes + 1), PW)).toEqual({ ok: false, reason: 'too_large', detail: 'file' });
  });

  it('압축을 풀면 상한을 넘는 본문(압축 폭탄) → too_large', () => {
    const bomb = seal(Buffer.alloc(b.LIMITS.contentBytes + 1));
    expect(bomb.length).toBeLessThan(1024 * 1024);
    expect(b.decodeBackup(bomb, PW)).toEqual({ ok: false, reason: 'too_large', detail: 'content' });
  });

  it('압축이 깨짐 → invalid', () => {
    expect(b.decodeBackup(seal(Buffer.from('not deflate'), { compress: false }), PW)).toMatchObject({ ok: false, reason: 'invalid', detail: 'inflate' });
  });
});

describe('프레임 검증기(가져오기와 내보내기가 같이 쓴다)', () => {
  it.each([
    ['모르는 종류 코드', () => seal(Buffer.concat([b.encodeFrames(b.buildFrames([]).slice(0, 1)), Buffer.from([9, 0, 0, 0, 0, 0, 2]), Buffer.from('{}')])), /unknown_kind:9/],
    ['잘린 프레임', () => { const p = b.encodeFrames(b.buildFrames(full())); return seal(p.subarray(0, p.length - 3)); }, /truncated/],
    ['UTF-8이 아닌 글자', () => seal(Buffer.concat([b.encodeFrames(b.buildFrames([])), Buffer.from([6, 0, 0, 0, 0, 0, 2, 0xff, 0xfe])])), /utf8/],
    ['목록표가 첫 프레임이 아님', () => sealFrames((f) => { f.push(f.shift()); }), /manifest_first/],
    ['목록표 sha256이 다름', () => sealFrames((f) => { f[2] = { ...f[2], text: JSON.stringify(patient('p-1')).replace('합성', '바뀜') }; }), /manifest_mismatch/],
    ['목록표 개수가 다름', () => sealFrames((f) => { const m = JSON.parse(f[0].text); m.counts.patients = 3; f[0] = { ...f[0], text: JSON.stringify(m) }; }), /counts:patients/],
    ['목록표의 프레임 수가 다름', () => sealFrames((f) => { f.pop(); }), /manifest_count/],
    ['규칙에 안 맞는 id', () => sealFrames((f) => { f.push({ kind: 'saved', id: '../x', text: JSON.stringify({ id: '../x' }) }); remanifest(f); }), /bad_id:saved/],
    ['Windows 예약 이름', () => sealFrames((f) => { f.push({ kind: 'patients', id: 'Lpt1', text: JSON.stringify({ id: 'Lpt1' }) }); remanifest(f); }), /reserved_id:patients/],
    ['대소문자만 다른 중복', () => sealFrames((f) => { f.push({ kind: 'patients', id: 'P-1', text: JSON.stringify({ id: 'P-1' }) }); remanifest(f); }), /duplicate:patients/],
    ['한 벌짜리 종류가 둘', () => sealFrames((f) => { f.push({ kind: 'autosave', id: null, text: '{}' }); remanifest(f); }), /duplicate:autosave/],
    ['한 벌짜리 종류에 id', () => sealFrames((f) => { f.push({ kind: 'presets', id: 'x', text: '[]' }); f.splice(f.findIndex((x) => x.kind === 'presets'), 1); remanifest(f); }), /bad_id:presets/],
    ['해석되지 않는 JSON', () => sealFrames((f) => { f[1] = { ...f[1], text: '{ broken' }; remanifest(f); }), /json:saved/],
    ['객체·배열이 아닌 값', () => sealFrames((f) => { f[5] = { ...f[5], text: '"text"' }; remanifest(f); }), /shape:autosave/],
    ['저장 항목의 id ≠ 값의 id', () => sealFrames((f) => { f[2] = { ...f[2], text: JSON.stringify(patient('p-9')) }; remanifest(f); }), /id_mismatch:patients/],
    ['목록이 배열이 아님', () => sealFrames((f) => { f[4] = { ...f[4], text: '{}' }; remanifest(f); }), /shape:index/],
    ['목록이 가리키는데 없는 환자', () => sealFrames((f) => { f[4] = { ...f[4], text: JSON.stringify([{ id: 'p-1' }, { id: 'p-9' }]) }; remanifest(f); }), /listed_missing/],
    ['목록의 id가 겹침', () => sealFrames((f) => { f[4] = { ...f[4], text: JSON.stringify([{ id: 'p-1' }, { id: 'p-1' }]) }; remanifest(f); }), /index_duplicate/],
    ['목록의 id가 규칙에 안 맞음', () => sealFrames((f) => { f[4] = { ...f[4], text: JSON.stringify([{ id: 'nul' }]) }; remanifest(f); }), /index_bad_id/],
    ['설정에 API 키 칸', () => sealFrames((f) => { f[6] = { ...f[6], text: JSON.stringify({ theme: 'dark', claudeApiKey: 'x-test' }) }; remanifest(f); }), /settings_key_fields/],
    ['설정에 셸 전용 상태 칸', () => sealFrames((f) => { f[6] = { ...f[6], text: JSON.stringify({ __shellAiKeyState: {} }) }; remanifest(f); }), /settings_key_fields/],
  ])('%s → 전체를 거부한다', (_label, make, detail) => {
    const d = b.decodeBackup(make(), PW);
    expect(d.ok).toBe(false);
    expect(d.reason).toBe('invalid');
    expect(d.detail).toMatch(detail);
  });

  it('검증을 통과하지 못하는 내용은 만들지 않는다(내보낼 수 있었던 파일은 가져올 수 있다)', () => {
    const bad = [
      [{ kind: 'index', value: [{ id: 'p-9' }] }, 'listed_missing'],
      [{ kind: 'patients', id: 'CON', value: { id: 'CON' } }, 'reserved_id:patients'],
      [{ kind: 'patients', id: 'Ab', value: { id: 'Ab' } }, null],
      [{ kind: 'secrets', value: {} }, 'kind:secrets'],
      [{ kind: 'autosave', value: 'text' }, 'shape:autosave'],
    ];
    expect(() => encode([bad[2][0], { kind: 'patients', id: 'aB', value: { id: 'aB' } }])).toThrow(expect.objectContaining({ reason: 'invalid', detail: 'duplicate:patients' }));
    for (const [entry, detail] of bad) {
      if (!detail) continue;
      expect(() => encode([entry])).toThrow(expect.objectContaining({ name: 'BackupFormatError', detail }));
    }
  });
});
