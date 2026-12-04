// 잠긴 저장소의 푸는 동작(REFACTORING_ROADMAP Phase 3 P3-24c-3 — 구간 B 계획 5절 표: 세대 고르기 · 떼어 두고 새로 시작).
// prepareStandaloneStore를 가짜 app·safeStorage·BrowserWindow로 직접 부른다(Electron 없이). 픽스처는 지어낸 값이다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const runtime = require('../main/fs/storeRuntime.js');
const { createFakeSafeStorage } = require('../../scripts/lib/fakeElectron.cjs');
const { writeLegacyFixture } = require('../../scripts/lib/storeFixture.cjs');
const { fakeLocalStateKey } = require('../../scripts/lib/fakeDpapiKey.cjs');

let tmp;
let userData;
let data;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-locked-'));
  userData = path.join(tmp, 'userData');
  data = path.join(userData, 'wr-eval-data');
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(path.join(userData, 'Local State'), JSON.stringify({ os_crypt: { encrypted_key: fakeLocalStateKey() } }));
  runtime.resetStoreRuntimeForTests();
});
afterEach(() => { runtime.resetStoreRuntimeForTests(); fs.rmSync(tmp, { recursive: true, force: true }); });

const app = { isPackaged: true, getPath: (n) => (n === 'userData' ? userData : path.join(tmp, 'appData')) };
class Win { constructor() { this.closed = false; } loadURL() { return Promise.resolve(); } isDestroyed() { return this.closed; } close() { this.closed = true; } }
let t = Date.UTC(2026, 11, 4, 9, 0, 0);
const safeStorage = createFakeSafeStorage();
const prepare = (o = {}) => {
  t += 60_000;
  return runtime.prepareStandaloneStore({
    ...o, app, safeStorage, BrowserWindow: Win, bootClock: { uptimeMs: () => 10 * 3600_000, hrMs: () => 10 * 3600_000 },
    now: () => t, sleep: async () => {}, pid: 4242, isPidAlive: () => false,
  });
};
const item = (id) => ({ id, name: `합성 ${id}`, savedAt: '2026-12-01T00:00:00.000Z', patients: [] });

describe('잠김 화면 정보(푸는 동작 · 세대 후보)', () => {
  it('상태 파일을 읽지 못함: 다시 시도 · 떼어 두고 새로 시작 — 보관 원본이 있으면 알린다', async () => {
    writeLegacyFixture(data, { patients: 1, items: 1 });
    await prepare();
    fs.writeFileSync(path.join(data, 'store-pointer.json'), '{ broken');
    await prepare();
    expect(runtime.storeStatus()).toMatchObject({ mode: 'locked', lockedReason: 'state_unreadable', lockActions: ['retry', 'detach'], lockCandidates: [], lockHasArchive: true });
  });

  it('열린 저장소에는 잠김 정보가 없다', async () => {
    await prepare();
    expect(runtime.storeStatus()).not.toHaveProperty('lockActions');
  });
});

describe('떼어 두고 새로 시작(5절)', () => {
  it('보관 원본 없이: secure\\ · 상태 파일을 secure-locked-<표시>\\로 옮기고 새 저장소로 연다(지우지 않는다)', async () => {
    await prepare();
    runtime.getStoreFacade().saveItem(item('item-1'));
    fs.writeFileSync(path.join(data, 'store-pointer.json'), '{ broken');
    await prepare();
    const r = await runtime.detachNow();
    expect(r).toMatchObject({ ok: true, action: 'detach', restored: 0 });
    expect(fs.readdirSync(path.join(data, r.movedTo)).sort()).toEqual(['secure', 'store-meta.json', 'store-pointer.json']);
    expect(fs.existsSync(path.join(data, r.movedTo, 'secure', 'gen-1', 'saved', 'item-1.enc'))).toBe(true);
    expect(runtime.storeStatus().mode).toBe('encrypted');
    expect(runtime.getStoreFacade().loadItems()).toEqual([]);
  });

  it('보관 원본으로 다시: 원본을 옛 경로로 복사해 이전을 다시 한다(보관 폴더도 함께 떼어 둔다)', async () => {
    writeLegacyFixture(data, { patients: 2, items: 2 });
    await prepare();
    expect(fs.existsSync(path.join(data, 'saved', 'item-1.json'))).toBe(false); // 보관됐다
    fs.writeFileSync(path.join(data, 'store-pointer.json'), '{ broken');
    await prepare();
    const r = await runtime.detachNow({ remigrate: true });
    expect(r.ok).toBe(true);
    expect(r.restored).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(data, r.movedTo, 'plain-archive', 'manifest.json'))).toBe(true);
    expect(runtime.storeStatus().mode).toBe('encrypted');
    expect(runtime.getStoreFacade().loadItems().map((i) => i.id).sort()).toEqual(['item-1', 'item-2']);
    expect(runtime.getStoreFacade().loadAllPatients().map((p) => p.id).sort()).toEqual(['p-1', 'p-2']);
  });

  it('옛 경로에 남은 평문(이전 뒤 새로 생긴 것)은 다시 이전하지 않고 함께 떼어 둔다 — 빈 시작 · 보관 원본으로 다시 둘 다', async () => {
    for (const remigrate of [false, true]) {
      fs.rmSync(data, { recursive: true, force: true });
      writeLegacyFixture(data, { patients: 1, items: 1 });
      await prepare();
      fs.writeFileSync(path.join(data, 'saved', 'item-z.json'), JSON.stringify(item('item-z')));
      fs.mkdirSync(path.join(data, 'pending-delete', 'b1'), { recursive: true });
      fs.writeFileSync(path.join(data, 'store-pointer.json'), '{ broken');
      await prepare();
      const r = await runtime.detachNow({ remigrate });
      expect(r.ok).toBe(true);
      expect(fs.existsSync(path.join(data, r.movedTo, 'plain-inputs', 'saved', 'item-z.json'))).toBe(true);
      expect(fs.existsSync(path.join(data, r.movedTo, 'plain-inputs', 'pending-delete', 'b1'))).toBe(true);
      expect(runtime.getStoreFacade().loadItems().map((i) => i.id)).toEqual(remigrate ? ['item-1'] : []);
      expect(runtime.storeStatus().unresolved).toEqual([]);
    }
  });

  it('다른 프로세스가 쓰는 중 · 지나가는 잠김 · 열린 저장소에서는 하지 않는다', async () => {
    await prepare();
    expect(await runtime.detachNow()).toEqual({ ok: false, reason: 'not_locked' });
    fs.writeFileSync(path.join(data, 'store.lock'), '999999:d:x');
    runtime.resetStoreRuntimeForTests();
    await runtime.prepareStandaloneStore({ app: { ...app, isPackaged: false }, safeStorage, BrowserWindow: Win, bootClock: { uptimeMs: () => 1, hrMs: () => 1 }, now: () => t, sleep: async () => {}, pid: 4242, isPidAlive: () => true });
    expect(runtime.storeStatus()).toMatchObject({ lockedReason: 'store_busy', lockActions: ['retry'] });
    expect(await runtime.detachNow()).toEqual({ ok: false, reason: 'not_allowed' });
  });
});

describe('세대 고르기(store_ambiguous)', () => {
  it('ACTIVE가 있는데 가리키지 않는 세대가 있으면 ACTIVE 세대들이 후보로 보이고, 고르면 그 세대로 연다(고르지 않은 쪽은 직전 상태)', async () => {
    await prepare();
    const f = runtime.getStoreFacade();
    f.saveItem(item('item-1'));
    const n = f.gens.prepare([{ kind: 'saved', id: 'item-g2', text: JSON.stringify(item('item-g2')) }]);
    f.gens.apply(n);
    // 포인터가 옛 값으로 돌아간 흔적: gen-2에 ACTIVE가 있는데 포인터는 gen-1만 가리킨다
    const p = JSON.parse(fs.readFileSync(path.join(data, 'store-pointer.json'), 'utf8'));
    fs.writeFileSync(path.join(data, 'store-pointer.json'), JSON.stringify({ ...p, gen: 1, prevGen: null, pendingSettingsResync: false }));
    await prepare();
    const s = runtime.storeStatus();
    expect(s).toMatchObject({ mode: 'locked', lockedReason: 'store_ambiguous', lockActions: ['retry', 'choose_generation', 'detach'] });
    expect(s.lockCandidates).toEqual([{ gen: 1, items: 1, lastWriteAt: expect.any(Number) }, { gen: n, items: 1, lastWriteAt: expect.any(Number) }]);
    expect(await runtime.chooseGenerationNow(99)).toEqual({ ok: false, reason: 'not_candidate' });
    const r = await runtime.chooseGenerationNow(n);
    expect(r).toMatchObject({ ok: true, action: 'choose_generation', gen: n, prevGen: 1 });
    expect(runtime.storeStatus()).toMatchObject({ mode: 'encrypted', pendingSettingsResync: true });
    expect(runtime.getStoreFacade().pointer.gen).toBe(n);
  });
});

describe('열쇠 사본과 원래 열쇠로 되돌리기(P3-24d)', () => {
  const { fakeDpapiBlob } = require('../../scripts/lib/fakeDpapiKey.cjs');
  /** 구조가 온전한 서로 다른 지어낸 열쇠 칸 값(실제 열쇠 아님) */
  const keyValue = (ch) => { const b = fakeDpapiBlob(); b[b.length - 1] = ch.charCodeAt(0); return Buffer.concat([Buffer.from('DPAPI', 'latin1'), b]).toString('base64'); };
  const KA = keyValue('a');
  const KB = keyValue('b');
  const setLocalState = (key, extra = {}) => fs.writeFileSync(path.join(userData, 'Local State'), JSON.stringify({ ...extra, os_crypt: { encrypted_key: key } }));
  const lsKey = () => JSON.parse(fs.readFileSync(path.join(userData, 'Local State'), 'utf8')).os_crypt.encrypted_key;
  let keyId = 'A';
  const relaunches = [];
  const keyed = createFakeSafeStorage({ keyId: () => keyId });
  const prep = (o = {}) => {
    t += 60_000;
    return runtime.prepareStandaloneStore({
      ...o, app, safeStorage: keyed, BrowserWindow: Win, bootClock: { uptimeMs: () => 10 * 3600_000, hrMs: () => 10 * 3600_000 },
      now: () => t, sleep: async () => {}, pid: 4242, isPidAlive: () => false, relaunch: () => relaunches.push(t),
    });
  };
  const backupFile = () => path.join(data, 'secure', 'keybackup');
  beforeEach(() => { keyId = 'A'; relaunches.length = 0; });

  it('키 확인이 통과한 시작마다 Local State 열쇠 칸의 사본을 둔다(바뀌었을 때만)', async () => {
    setLocalState(KA);
    await prep();
    expect(runtime.storeStatus().mode).toBe('encrypted');
    expect(JSON.parse(fs.readFileSync(backupFile(), 'utf8'))).toMatchObject({ v: 1, key: KA });
    const m1 = fs.statSync(backupFile()).mtimeMs;
    await prep();
    expect(fs.statSync(backupFile()).mtimeMs).toBe(m1);
  });

  it('열쇠가 바뀌어 잠기면 되돌리기를 보이고, 되돌리면 Local State를 남겨 두고 열쇠 칸을 사본으로 되써 넣은 뒤 다시 시작한다 → 열리면 성공', async () => {
    setLocalState(KA, { other: 1 });
    await prep();
    runtime.getStoreFacade().saveItem(item('item-1'));
    setLocalState(KB, { other: 2 });
    keyId = 'B'; // 바탕 프로그램이 다른 열쇠를 쓴다
    await prep();
    expect(runtime.storeStatus()).toMatchObject({ mode: 'locked', lockedReason: 'key_changed', lockActions: ['retry', 'restore_key', 'detach'], lockKeyRestoreFailed: false });
    expect(runtime.restoreKeyNow()).toEqual({ ok: true, action: 'restore_key' });
    expect(relaunches).toHaveLength(1);
    expect(lsKey()).toBe(KA);
    expect(JSON.parse(fs.readFileSync(path.join(userData, 'Local State'), 'utf8')).other).toBe(2); // 다른 칸은 그대로
    const saved = fs.readdirSync(path.join(data, 'secure')).filter((n) => n.startsWith('localstate-before-restore-'));
    expect(saved).toHaveLength(1);
    expect(JSON.parse(fs.readFileSync(path.join(data, 'secure', saved[0]), 'utf8')).os_crypt.encrypted_key).toBe(KB);
    keyId = 'A'; // 다시 시작한 바탕 프로그램이 되돌린 열쇠를 읽었다
    await prep();
    expect(runtime.storeStatus().mode).toBe('encrypted');
    expect(runtime.getStoreFacade().loadItems().map((i) => i.id)).toEqual(['item-1']);
    expect(fs.existsSync(path.join(data, 'secure', 'keyrestore-pending.json'))).toBe(false);
    expect(relaunches).toHaveLength(1);
  });

  it('되돌린 뒤에도 열리지 않으면 남겨 둔 Local State로 되돌리고 다시 시작한다 — 같은 사본으로는 다시 제안하지 않는다', async () => {
    setLocalState(KA);
    await prep();
    setLocalState(KB);
    keyId = 'B';
    await prep();
    runtime.restoreKeyNow();
    keyId = 'C'; // 사본의 열쇠도 이 PC에서 풀리지 않아 바탕 프로그램이 또 새 열쇠를 만들었다
    await prep();
    expect(relaunches).toHaveLength(2);
    expect(lsKey()).toBe(KB); // 남겨 둔 Local State로 되돌림
    expect(runtime.storeStatus()).toMatchObject({ mode: 'locked', lockedReason: 'key_changed', lockActions: ['retry', 'detach'], lockKeyRestoreFailed: true });
    expect(runtime.restoreKeyNow()).toEqual({ ok: false, reason: 'not_allowed' });
  });

  /** 바뀐 열쇠(KB)로 잠긴 상태까지 */
  async function lockedWithBackup() {
    setLocalState(KA);
    await prep();
    setLocalState(KB);
    keyId = 'B';
    await prep();
    expect(runtime.storeStatus().lockActions).toContain('restore_key');
  }
  const failedFile = () => path.join(data, 'secure', 'keyrestore-failed.json');
  const pendingFile = () => path.join(data, 'secure', 'keyrestore-pending.json');

  it('열쇠 칸을 바꾸지 못하면 표식을 지우고 거부한다 — 실패로 기록하지 않아 다시 할 수 있다(P3-24d 검토)', async () => {
    await lockedWithBackup();
    let fail = true;
    const ffs = { ...fs, renameSync: (a, b) => { if (fail && path.basename(String(b)) === 'Local State') throw Object.assign(new Error('busy'), { code: 'EACCES' }); return fs.renameSync(a, b); } };
    await prep({ fs: ffs });
    expect(runtime.restoreKeyNow()).toMatchObject({ ok: false, reason: 'local_state_write_failed' });
    expect(relaunches).toEqual([]);
    expect(fs.existsSync(pendingFile())).toBe(false);
    expect(lsKey()).toBe(KB);
    fail = false;
    await prep();
    expect(fs.existsSync(failedFile())).toBe(false);
    expect(runtime.storeStatus().lockActions).toContain('restore_key');
  });

  it('표식이 남았는데 열쇠 칸이 사본 값이 아니면(적용되지 않음) 실패로 기록하지 않고 표식만 치운다', async () => {
    await lockedWithBackup();
    runtime.restoreKeyNow();
    setLocalState(KB); // 되써 넣은 값이 남지 않았다
    await prep();
    expect(fs.existsSync(pendingFile())).toBe(false);
    expect(fs.existsSync(failedFile())).toBe(false);
    expect(relaunches).toHaveLength(1);
    expect(runtime.storeStatus()).toMatchObject({ lockKeyRestoreFailed: false });
    expect(runtime.storeStatus().lockActions).toContain('restore_key');
  });

  it('남겨 둔 Local State를 읽지 못하면 되돌림을 끝내지 않고 표식을 남긴다 — 다음 시작에서 다시 되돌린다', async () => {
    await lockedWithBackup();
    runtime.restoreKeyNow();
    const [saved] = fs.readdirSync(path.join(data, 'secure')).filter((n) => n.startsWith('localstate-before-restore-'));
    const savedPath = path.join(data, 'secure', saved);
    const keep = fs.readFileSync(savedPath);
    fs.rmSync(savedPath);
    fs.mkdirSync(savedPath); // 읽지 못한다(EISDIR)
    keyId = 'C';
    await prep();
    expect(fs.existsSync(pendingFile())).toBe(true);
    expect(fs.existsSync(failedFile())).toBe(false);
    expect(lsKey()).toBe(KA); // 아직 되돌리지 못했다
    expect(relaunches).toHaveLength(1);
    expect(runtime.storeStatus().lockActions).not.toContain('restore_key'); // 끝맺음이 남은 동안 새로 제안하지 않는다
    fs.rmSync(savedPath, { recursive: true });
    fs.writeFileSync(savedPath, keep);
    await prep();
    expect(lsKey()).toBe(KB);
    expect(fs.existsSync(pendingFile())).toBe(false);
    expect(fs.existsSync(failedFile())).toBe(true);
    expect(relaunches).toHaveLength(2);
  });

  it('사본이 없거나 지금 열쇠와 같으면 되돌리기를 보이지 않는다 · 잠기지 않았으면 하지 않는다', async () => {
    setLocalState(KA);
    await prep();
    expect(runtime.restoreKeyNow()).toEqual({ ok: false, reason: 'not_locked' });
    keyId = 'B'; // 열쇠 칸은 그대로인데 바탕 프로그램의 열쇠가 다르다(사본 = 지금 값)
    await prep();
    expect(runtime.storeStatus()).toMatchObject({ lockedReason: 'key_changed', lockActions: ['retry', 'detach'] });
    fs.rmSync(backupFile());
    setLocalState(KB);
    await prep();
    expect(runtime.storeStatus().lockActions).toEqual(['retry', 'detach']);
  });
});

describe('멈춤 ② 확인(T4 — 떼어 두기)', () => {
  /** 이전한 저장소의 포인터를 깨뜨려 잠근다(보관 원본 있음) */
  async function lockedMigrated(o = {}) {
    writeLegacyFixture(data, { patients: 1, items: 2 });
    await prepare();
    fs.writeFileSync(path.join(data, 'store-pointer.json'), '{ broken');
    await prepare(o);
  }
  /** 떼어 둔 폴더로 옮기는 이름 바꾸기 하나를 실패시키는 fs */
  const failingMove = (name) => {
    const st = { on: true };
    const ffs = { ...fs, renameSync: (a, b) => { if (st.on && String(b).includes('secure-locked-') && path.basename(String(b)) === name) throw Object.assign(new Error('io'), { code: 'EIO' }); return fs.renameSync(a, b); } };
    return { ffs, st };
  };

  it('옮기는 순서: 포인터를 옮기다 끊겨도 보관 원본은 그대로 — 다시 떼어 두면 원본으로 다시 이전할 수 있다', async () => {
    const { ffs, st } = failingMove('store-pointer.json');
    await lockedMigrated({ fs: ffs });
    await expect(runtime.detachNow({ remigrate: true })).rejects.toThrow();
    st.on = false;
    await prepare();
    expect(runtime.storeStatus()).toMatchObject({ mode: 'locked', lockHasArchive: true });
    expect((await runtime.detachNow({ remigrate: true })).ok).toBe(true);
    expect(runtime.getStoreFacade().loadItems().map((i) => i.id).sort()).toEqual(['item-1', 'item-2']);
  });

  it('옮기는 순서: 메타를 옮기다 끊기면 포인터가 남아 잠긴다(옛 메타가 새 저장소로 이어지지 않는다)', async () => {
    const { ffs, st } = failingMove('store-meta.json');
    await lockedMigrated({ fs: ffs });
    await expect(runtime.detachNow({ remigrate: false })).rejects.toThrow();
    st.on = false;
    await prepare();
    expect(runtime.storeStatus().mode).toBe('locked');
  });

  it('보관 목록을 읽지 못하면 평문 입력을 옮기기 전에 거부한다', async () => {
    await lockedMigrated();
    fs.writeFileSync(path.join(data, 'saved', 'item-z.json'), JSON.stringify(item('item-z')));
    fs.writeFileSync(path.join(data, 'plain-archive', 'manifest.json'), '{ broken');
    expect(await runtime.detachNow({ remigrate: true })).toEqual({ ok: false, reason: 'archive_unreadable' });
    expect(fs.existsSync(path.join(data, 'saved', 'item-z.json'))).toBe(true);
    expect(fs.existsSync(path.join(data, 'secure'))).toBe(true);
    expect(fs.readdirSync(data).filter((n) => n.startsWith('secure-locked-'))).toEqual([]);
  });

  it('되살릴 원본이 없으면(모두 지움) 원본으로 다시 시작을 제안하지 않는다', async () => {
    writeLegacyFixture(data, { patients: 1, items: 1 });
    await prepare();
    const mp = path.join(data, 'plain-archive', 'manifest.json');
    const m = JSON.parse(fs.readFileSync(mp, 'utf8'));
    for (const [k, e] of Object.entries(m.items)) { e.deletedAt = t; fs.rmSync(path.join(data, ...k.split('/')), { force: true }); }
    fs.writeFileSync(mp, JSON.stringify(m));
    fs.writeFileSync(path.join(data, 'store-pointer.json'), '{ broken');
    await prepare();
    expect(runtime.storeStatus()).toMatchObject({ mode: 'locked', lockHasArchive: false });
  });

  it('S5 · S6: 같은 옛 경로의 원본은 한 번만 되살리고(덮지 않음), 지운 · 바뀐 것으로 판명된 원본은 되살리지 않는다', async () => {
    writeLegacyFixture(data, { patients: 1, items: 2 });
    await prepare();
    const mp = path.join(data, 'plain-archive', 'manifest.json');
    const m = JSON.parse(fs.readFileSync(mp, 'utf8'));
    const keys = Object.keys(m.items);
    const k1 = keys.find((k) => k.endsWith('saved/item-1.json'));
    const k2 = keys.find((k) => k.endsWith('saved/item-2.json'));
    // 같은 옛 경로(saved/item-1.json)를 가리키는 다른 보관 파일 — 내용이 다르다
    const dupKey = `plain-archive/run-dup/${k1.split('/').slice(2).join('/')}`;
    fs.mkdirSync(path.dirname(path.join(data, ...dupKey.split('/'))), { recursive: true });
    fs.writeFileSync(path.join(data, ...dupKey.split('/')), JSON.stringify(item('item-1')));
    m.items[dupKey] = { ...m.items[k1], runId: 'run-dup' };
    m.items[k2] = { ...m.items[k2], stray: true }; // 바뀐 것으로 판명
    const kp = keys.find((k) => k.includes('patients/'));
    m.items[kp] = { ...m.items[kp], deletedAt: t }; // 지움(파일은 남겨 둠)
    fs.writeFileSync(mp, JSON.stringify(m));
    fs.writeFileSync(path.join(data, 'store-pointer.json'), '{ broken');
    await prepare();
    const r = await runtime.detachNow({ remigrate: true });
    expect(r.ok).toBe(true);
    const items = runtime.getStoreFacade().loadItems();
    expect(items.map((i) => i.id)).toEqual(['item-1']); // item-2(바뀐 것)는 되살리지 않음
    expect(items[0].name).toBe('합성 저장 1'); // 먼저 되살린 원본 — 같은 경로의 다른 파일로 덮지 않음
    expect(runtime.getStoreFacade().loadAllPatients()).toEqual([]); // 지운 환자 원본은 되살리지 않음
  });
});

describe('구간 B 최종 확인 U6 — 떼어 두기의 되살리기', () => {
  it('보관 파일이 없는 항목은 옮기기 전에 걸러 건너뛴다(던지지 않는다)', async () => {
    writeLegacyFixture(data, { patients: 2, items: 2 });
    await prepare();
    const m = JSON.parse(fs.readFileSync(path.join(data, 'plain-archive', 'manifest.json'), 'utf8'));
    const gone = Object.keys(m.items).find((k) => m.items[k].kind === 'saved');
    fs.rmSync(path.join(data, ...gone.split('/')));
    fs.writeFileSync(path.join(data, 'store-pointer.json'), '{ broken');
    await prepare();
    const r = await runtime.detachNow({ remigrate: true });
    expect(r.ok).toBe(true);
    expect(r.restored).toBe(Object.values(m.items).filter((e) => !e.deletedAt).length - 1);
    expect(runtime.storeStatus().mode).toBe('encrypted');
    expect(runtime.getStoreFacade().loadAllPatients().map((p) => p.id).sort()).toEqual(['p-1', 'p-2']);
  });
});
