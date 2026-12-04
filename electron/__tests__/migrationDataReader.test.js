// 인트라넷 이관 리더(Phase 3 구간 B 계획 10절, P3-26a): 독립형 저장소와 같은 시작 판정으로 평문·암호화 두 형식을 엄격하게 읽고,
// 하나라도 온전하지 않으면 일부만 내주지 않고 막힘 사유를 돌려준다. 읽기만 한다. 픽스처는 지어낸 값이다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { readMigrationSnapshot } = require('../migrationDataReader.js');
const runtime = require('../main/fs/storeRuntime.js');
const { createFakeSafeStorage } = require('../../scripts/lib/fakeElectron.cjs');
const { writeLegacyFixture, tree } = require('../../scripts/lib/storeFixture.cjs');
const { fakeLocalStateKey } = require('../../scripts/lib/fakeDpapiKey.cjs');
const { defaultMeta, defaultPointer } = require('../main/fs/storeState.js');

let tmp;
let userData;
let dataDir;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-migreader-'));
  userData = path.join(tmp, 'userData');
  dataDir = path.join(userData, 'wr-eval-data');
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(path.join(userData, 'Local State'), JSON.stringify({ os_crypt: { encrypted_key: fakeLocalStateKey() } }));
  runtime.resetStoreRuntimeForTests();
});
afterEach(() => { runtime.resetStoreRuntimeForTests(); fs.rmSync(tmp, { recursive: true, force: true }); });

const app = { isPackaged: true, getPath: (n) => (n === 'userData' ? userData : path.join(tmp, 'appData')) };
class Win { constructor() { this.closed = false; } loadURL() { return Promise.resolve(); } isDestroyed() { return this.closed; } close() { this.closed = true; } }
let t = Date.UTC(2026, 11, 5, 9, 0, 0);
const keyA = createFakeSafeStorage({ keyId: () => 'A' });
/** 독립형 셸의 시작(저장소 준비 — 이전 포함)을 그대로 부른다 */
const prepareStandalone = async (safeStorage = keyA) => {
  t += 60_000;
  await runtime.prepareStandaloneStore({
    app, safeStorage, BrowserWindow: Win, bootClock: { uptimeMs: () => 10 * 3600_000, hrMs: () => 10 * 3600_000 },
    now: () => t, sleep: async () => {}, pid: 4242, isPidAlive: () => false,
  });
  runtime.resetStoreRuntimeForTests();
};
const read = (o = {}) => readMigrationSnapshot({ dataDir, safeStorage: keyA, pid: 777, isPidAlive: () => false, ...o });
const w = (rel, v) => { const p = path.join(dataDir, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof v === 'string' ? v : JSON.stringify(v), 'utf8'); };
const EMPTY = { savedItems: [], indexedPatients: [], autoSave: null, customPresets: [] };
const blockedWith = (reason) => ({ ...EMPTY, blocked: true, reason });

/** 쓰기를 부르면 던지는 fs — 리더가 아무것도 쓰지·옮기지·지우지 않는지 */
function readOnlyFs() {
  const deny = new Set(['writeFileSync', 'renameSync', 'unlinkSync', 'mkdirSync', 'rmSync', 'rmdirSync', 'copyFileSync', 'appendFileSync', 'writeSync', 'ftruncateSync', 'truncateSync', 'fsyncSync', 'utimesSync', 'cpSync']);
  return new Proxy(fs, {
    get(target, prop) {
      if (deny.has(prop)) return () => { throw new Error(`read-only: ${String(prop)}`); };
      if (prop === 'openSync') return (p, flags = 'r', ...rest) => { if (flags !== 'r') throw new Error('read-only: openSync'); return target.openSync(p, flags, ...rest); };
      const v = target[prop];
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

describe('평문(암호화 이력이 전혀 없을 때만)', () => {
  it('데이터 폴더가 없으면 빈 값 · 막지 않는다', () => {
    expect(read()).toEqual({ ...EMPTY, summary: { savedItemCount: 0, indexedPatientCount: 0, hasAutosave: false }, storeFormat: 'plain' });
  });

  it('옛 경로를 엄격하게 읽는다: 저장 목록 · 목록이 가리키는 환자만 · 자동저장 · 프리셋 — 설정은 싣지 않는다', () => {
    const { patients } = writeLegacyFixture(dataDir, { patients: 2, items: 2 });
    w('patients/ghost.json', { id: 'ghost', data: {} }); // 목록에 없는 옛 파일은 되살리지 않는다
    w('settings.json', { theme: 'dark', geminiApiKey: 'x-test' });
    const r = read({ fs: readOnlyFs() });
    expect(r.blocked).toBeUndefined();
    expect(r.storeFormat).toBe('plain');
    expect(r.indexedPatients.map((p) => p.id)).toEqual(patients.map((p) => p.id));
    expect(r.savedItems.map((s) => s.id).sort()).toEqual(['item-1', 'item-2']);
    expect(r.autoSave.patients).toHaveLength(2);
    expect(r.customPresets).toEqual([{ id: 'preset-1', name: '합성 프리셋' }]);
    expect(r.summary).toEqual({ savedItemCount: 2, indexedPatientCount: 2, hasAutosave: true });
    expect(JSON.stringify(r)).not.toContain('x-test');
  });

  it('프리셋 파일이 배열이 아니면 빈 목록(지금과 같다)', () => {
    w('custom-presets.json', { not: 'array' });
    expect(read().customPresets).toEqual([]);
  });

  it.each([
    ['해석되지 않는 저장 항목', () => w('saved/item-1.json', '{ broken'), { kind: 'saved', id: 'item-1', reason: 'source_unreadable' }],
    ['해석되지 않는 목록', () => w('index.json', '{ broken'), { kind: 'index', id: null, reason: 'source_unreadable' }],
    ['해석되지 않는 자동저장', () => w('autosave.json', '{ broken'), { kind: 'autosave', id: null, reason: 'source_unreadable' }],
    ['해석되지 않는 프리셋', () => w('custom-presets.json', '{ broken'), { kind: 'presets', id: null, reason: 'source_unreadable' }],
    ['목록이 가리키는 환자가 해석되지 않으면', () => w('patients/p-1.json', '{ broken'), { kind: 'patients', id: 'p-1', reason: 'source_unreadable' }],
    ['저장 항목의 규칙에 안 맞는 이름(이름을 보인다)', () => w('saved/a b.json', { id: 'a b' }), { kind: 'saved', reason: 'bad_name', detail: 'a b.json' }],
    ['저장 항목의 남은 임시 파일', () => w('saved/item-1.json.1-2-3.tmp', '{}'), { kind: 'saved', reason: 'orphan_tmp', detail: 'item-1.json.1-2-3.tmp' }],
    ['목록의 남은 임시 파일', () => w('index.json.1-2-3.tmp', '[]'), { kind: 'store', reason: 'orphan_tmp', detail: 'index.json.1-2-3.tmp' }],
    ['목록이 가리키는 환자의 남은 임시 파일', () => w('patients/p-1.json.1-2-3.tmp', '{}'), { kind: 'patients', reason: 'orphan_tmp', detail: 'p-1.json.1-2-3.tmp' }],
  ])('%s → 전체를 막는다(일부만 내주지 않는다)', (_label, damage, item) => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    damage();
    const r = read();
    expect(r).toMatchObject(blockedWith('store_unresolved'));
    expect(r.items).toEqual(expect.arrayContaining([expect.objectContaining(item)]));
    expect(r.storeFormat).toBeUndefined();
  });

  it('올리지 않는 파일은 깨져 있어도 막지 않는다(U1): 목록 밖 환자 · 설정 · 그 임시 파일 · 환자 폴더의 이름 규칙 밖 파일', () => {
    const { patients } = writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    w('patients/ghost.json', '{ broken');
    w('patients/ghost.json.1-2-3.tmp', '{ broken');
    w('patients/a b.json', '{ broken');
    w('settings.json', '{ broken');
    w('settings.json.1-2-3.tmp', '{}');
    w('notes.tmp', 'x');
    const r = read({ fs: readOnlyFs() });
    expect(r.blocked).toBeUndefined();
    expect(r.storeFormat).toBe('plain');
    expect(r.indexedPatients.map((p) => p.id)).toEqual(patients.map((p) => p.id));
    expect(r.summary).toMatchObject({ savedItemCount: 1, indexedPatientCount: 1 });
  });

  it('목록이 가리키는데 없는 환자 · 규칙에 안 맞는 id → 막는다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 0 });
    w('index.json', [{ id: 'p-1' }, { id: 'p-missing' }]);
    expect(read()).toMatchObject({ ...blockedWith('store_unresolved'), items: [{ kind: 'patients', id: 'p-missing', reason: 'listed_missing' }] });
    w('index.json', [{ id: '../autosave' }]);
    expect(read()).toMatchObject({ ...blockedWith('store_unresolved'), items: [{ kind: 'index', reason: 'bad_id' }] });
  });

  it('이전 중(포인터 migrating · 정본 전환 전의 만들다 만 첫 세대) → store_migrating', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    w('store-pointer.json', defaultPointer({ phase: 'migrating', gen: 1, runId: 'r1' }));
    fs.mkdirSync(path.join(dataDir, 'secure', 'gen-1', 'saved'), { recursive: true });
    expect(read()).toMatchObject(blockedWith('store_migrating'));
  });

  it('입출력 오류(EACCES)는 던지지 않고 막는다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    const target = path.join(dataDir, 'saved', 'item-1.json');
    const denyFs = new Proxy(fs, { get(f, prop) {
      if (prop === 'readFileSync') return (p, ...a) => { if (path.resolve(String(p)) === target) throw Object.assign(new Error('denied'), { code: 'EACCES' }); return f.readFileSync(p, ...a); };
      const v = f[prop]; return typeof v === 'function' ? v.bind(f) : v;
    } });
    expect(read({ fs: denyFs })).toMatchObject({ ...blockedWith('store_unresolved'), items: [{ kind: 'saved', id: 'item-1', reason: 'source_unreadable', detail: 'EACCES' }] });
  });

  it('평문 유지 모드의 저장소(암호화를 쓸 수 없는 PC): 미해결이 없으면 읽고, 있으면 막는다', async () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    await prepareStandalone(createFakeSafeStorage({ available: () => false }));
    expect(JSON.parse(fs.readFileSync(path.join(dataDir, 'store-pointer.json'), 'utf8')).mode).toBe('plain');
    const ok = read({ safeStorage: createFakeSafeStorage({ available: () => false }) });
    expect(ok).toMatchObject({ storeFormat: 'plain', summary: { savedItemCount: 1, indexedPatientCount: 1 } });
    // 독립형이 남긴 미해결 기록이 있으면(파일이 지금 읽혀도) 독립형에서 풀 때까지 막는다
    const metaPath = path.join(dataDir, 'store-meta.json');
    const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : defaultMeta();
    fs.writeFileSync(metaPath, JSON.stringify({ ...meta, unresolved: [{ kind: 'saved', id: 'item-1', reason: 'source_unreadable' }] }));
    expect(read()).toMatchObject(blockedWith('store_unresolved'));
  });

  it('#600 검토: 독립형이 남긴 미해결 기록도 올릴 것에 닿는 것만 막는다 — 설정 · 목록 밖 환자의 기록은 막지 않는다', async () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    await prepareStandalone(createFakeSafeStorage({ available: () => false }));
    const metaPath = path.join(dataDir, 'store-meta.json');
    const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : defaultMeta();
    const withUnresolved = (unresolved) => fs.writeFileSync(metaPath, JSON.stringify({ ...meta, unresolved }));
    const noCrypto = { safeStorage: createFakeSafeStorage({ available: () => false }) };
    withUnresolved([
      { kind: 'settings', id: null, reason: 'source_unreadable' },
      { kind: 'patients', id: 'ghost', reason: 'source_unreadable' },
      { kind: 'patients', id: null, reason: 'bad_name', detail: 'a b.json' },
      { kind: 'store', id: null, reason: 'orphan_tmp', detail: 'settings.json.1-2-3.tmp' },
    ]);
    expect(read(noCrypto)).toMatchObject({ storeFormat: 'plain', summary: { savedItemCount: 1, indexedPatientCount: 1 } });
    withUnresolved([{ kind: 'patients', id: 'p-1', reason: 'source_unreadable' }]);
    expect(read(noCrypto)).toMatchObject({ ...blockedWith('store_unresolved'), items: [{ kind: 'patients', id: 'p-1' }] });
    withUnresolved([{ kind: 'patients', id: null, reason: 'orphan_tmp', detail: 'p-1.json.1-2-3.tmp' }]);
    expect(read(noCrypto)).toMatchObject(blockedWith('store_unresolved'));
    withUnresolved([{ kind: 'autosave', id: null, reason: 'source_unreadable' }]);
    expect(read(noCrypto)).toMatchObject(blockedWith('store_unresolved'));
  });
});

describe('암호화(정본 전환 committed · done)', () => {
  it('이전된 저장소를 키 확인 → 전체 검증 → 정합 검사 → 목록 대조 뒤 읽는다 — 설정은 싣지 않는다', async () => {
    const { patients } = writeLegacyFixture(dataDir, { patients: 2, items: 2 });
    w('settings.json', { theme: 'dark', geminiApiKey: 'x-test' });
    await prepareStandalone();
    expect(fs.existsSync(path.join(dataDir, 'index.json'))).toBe(false); // 옛 경로는 보관 폴더로 옮겨졌다
    const before = tree(dataDir);
    const r = read({ fs: readOnlyFs() });
    expect(r.blocked).toBeUndefined();
    expect(r.storeFormat).toBe('encrypted');
    expect(r.indexedPatients).toEqual(patients);
    expect(r.savedItems.map((s) => s.id).sort()).toEqual(['item-1', 'item-2']);
    expect(r.summary).toEqual({ savedItemCount: 2, indexedPatientCount: 2, hasAutosave: true });
    expect(JSON.stringify(r)).not.toContain('x-test');
    expect(tree(dataDir)).toEqual(before);
  });

  it('정본 전환 직후(committed — 옛 경로 평문이 아직 있고 대조 해시와 같다)도 받는다', async () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    const savedPath = path.join(dataDir, 'saved', 'item-1.json');
    const original = fs.readFileSync(savedPath);
    await prepareStandalone();
    expect(fs.existsSync(savedPath)).toBe(false); // 보관 폴더로 옮겨졌다 — 아래에서 정본 전환 직후의 모양으로 되돌린다
    fs.writeFileSync(savedPath, original);
    const pointerPath = path.join(dataDir, 'store-pointer.json');
    const p = JSON.parse(fs.readFileSync(pointerPath, 'utf8'));
    fs.writeFileSync(pointerPath, JSON.stringify({ ...p, phase: 'committed' }));
    expect(read()).toMatchObject({ storeFormat: 'encrypted', summary: { savedItemCount: 1, indexedPatientCount: 1 } });
    // 같은 자리의 평문이 대조한 뒤 바뀌었으면 이 세대에 없는 내용일 수 있다 — 막는다
    fs.writeFileSync(savedPath, JSON.stringify({ id: 'item-1', name: '바뀜' }));
    expect(read()).toMatchObject({ ...blockedWith('store_unresolved'), items: [{ kind: 'saved', id: 'item-1', reason: 'stray_plain' }] });
  });

  it('암호화 이력이 있으면 평문 분기를 타지 않는다: 옛 경로에 새로 생긴 평문 → 막는다(stray_plain)', async () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    await prepareStandalone();
    w('saved/item-9.json', { id: 'item-9' });
    expect(read()).toMatchObject({ ...blockedWith('store_unresolved'), items: [{ kind: 'saved', id: 'item-9', reason: 'stray_plain' }] });
    w('saved/item-9.json', '{ broken'); // 옛 경로의 평문을 읽지 못해도(새 내용인지 알 수 없다) 막는다
    expect(read()).toMatchObject({ ...blockedWith('store_unresolved'), items: [{ kind: 'saved', id: 'item-9', reason: 'source_unreadable' }] });
  });

  it('열쇠가 바뀜 → store_locked(key_changed) · 암호화를 쓸 수 없음 → store_locked(crypto_unavailable)', async () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    await prepareStandalone();
    expect(read({ safeStorage: createFakeSafeStorage({ keyId: () => 'B' }) })).toMatchObject({ ...blockedWith('store_locked'), lockedReason: 'key_changed' });
    expect(read({ safeStorage: createFakeSafeStorage({ keyId: () => 'A', available: () => false }) })).toMatchObject({ ...blockedWith('store_locked'), lockedReason: 'crypto_unavailable' });
  });

  it('포인터를 읽지 못함 → store_locked(state_unreadable)', async () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    await prepareStandalone();
    fs.writeFileSync(path.join(dataDir, 'store-pointer.json'), '{ broken');
    expect(read()).toMatchObject({ ...blockedWith('store_locked'), lockedReason: 'state_unreadable' });
  });

  it('이전 중(포인터 migrating) → store_migrating', async () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    await prepareStandalone();
    const pointerPath = path.join(dataDir, 'store-pointer.json');
    const p = JSON.parse(fs.readFileSync(pointerPath, 'utf8'));
    fs.writeFileSync(pointerPath, JSON.stringify({ ...p, phase: 'migrating' }));
    expect(read()).toMatchObject(blockedWith('store_migrating'));
  });

  it('암호화본 하나가 풀리지 않음(목록 밖 환자 포함) → 막는다', async () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    await prepareStandalone();
    const genDir = path.join(dataDir, 'secure', 'gen-1');
    const victim = fs.readdirSync(path.join(genDir, 'saved'))[0];
    fs.writeFileSync(path.join(genDir, 'saved', victim), 'not an envelope');
    expect(read()).toMatchObject({ ...blockedWith('store_unresolved'), items: [expect.objectContaining({ kind: 'saved', reason: 'enc_unreadable' })] });
  });

  it('세대의 남은 임시 파일 · 미해결 기록 → 막는다', async () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    await prepareStandalone();
    const tmpFile = path.join(dataDir, 'secure', 'gen-1', 'patients', 'p-009.enc.1-2-3.tmp');
    fs.writeFileSync(tmpFile, 'partial');
    expect(read()).toMatchObject({ ...blockedWith('store_unresolved'), items: [expect.objectContaining({ kind: 'patients', reason: 'orphan_tmp' })] });
    await prepareStandalone(); // 독립형이 임시 파일을 미해결로 올린다
    expect(read()).toMatchObject(blockedWith('store_unresolved'));
  });

  it('미해결은 포인터가 가리키는 세대 것만 본다 — 다른 세대 것이면 막지 않고, 이 세대 것이면 막는다(P3-27b)', async () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    await prepareStandalone();
    const metaPath = path.join(dataDir, 'store-meta.json');
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const other = { kind: 'saved', id: 'elsewhere', reason: 'enc_unreadable' };
    fs.writeFileSync(metaPath, JSON.stringify({ ...meta, unresolved: [other], unresolvedGen: 7 }));
    expect(read()).toMatchObject({ storeFormat: 'encrypted' });
    fs.writeFileSync(metaPath, JSON.stringify({ ...meta, unresolved: [other], unresolvedGen: 1 }));
    expect(read()).toMatchObject({ ...blockedWith('store_unresolved'), items: [{ kind: 'saved', id: 'elsewhere' }] });
    fs.writeFileSync(metaPath, JSON.stringify({ ...meta, unresolved: [], unresolvedGen: 7, unresolvedStash: { 'gen-1': [other] } }));
    expect(read()).toMatchObject(blockedWith('store_unresolved'));
  });

  it('독립형이 저장소를 쥐고 있음(살아 있는 다른 프로세스의 잠금) → store_locked(store_busy) · 끝난 프로세스의 잠금은 읽는다', async () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    await prepareStandalone();
    fs.writeFileSync(path.join(dataDir, 'store.lock'), '5151:p:abc');
    expect(read({ isPidAlive: (p) => p === 5151 })).toMatchObject({ ...blockedWith('store_locked'), lockedReason: 'store_busy' });
    expect(read({ isPidAlive: () => false })).toMatchObject({ storeFormat: 'encrypted' });
  });

  it('상태 파일의 임시 파일: 최종 파일이 온전하면 막지 않고, 최종 파일이 없으면 막는다', async () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    await prepareStandalone();
    fs.writeFileSync(path.join(dataDir, 'store-meta.json.1-2-3.tmp'), '{}');
    expect(read()).toMatchObject({ storeFormat: 'encrypted' });
    fs.renameSync(path.join(dataDir, 'store-meta.json'), path.join(tmp, 'meta-aside.json'));
    expect(read()).toMatchObject({ ...blockedWith('store_unresolved'), items: [expect.objectContaining({ reason: 'orphan_tmp' })] });
  });
});
