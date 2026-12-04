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
const prepare = () => {
  t += 60_000;
  return runtime.prepareStandaloneStore({
    app, safeStorage, BrowserWindow: Win, bootClock: { uptimeMs: () => 10 * 3600_000, hrMs: () => 10 * 3600_000 },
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
