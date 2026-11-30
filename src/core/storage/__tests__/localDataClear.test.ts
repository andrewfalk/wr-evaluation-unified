// @vitest-environment jsdom
//
// 이 브라우저의 데이터 삭제 · 부팅 마무리 · 정리(게이트 D P2-98d, 계획 규칙 5·6). 같은 브라우저의 여러 탭 = 모듈 인스턴스 여럿
// (vi.resetModules 뒤 다시 import — localStorage와 가짜 잠금은 함께 쓴다). 순서는 가짜 잠금(hold)과 단계 이음매로 고정한다.
// "탭이 죽음" = 삭제 절차의 단계 직후 이음매가 던진다(그 자리에서 멈춤).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

await vi.hoisted(async () => (await import('../../../testing/fakeBroadcastChannel.js')).installFakeBroadcastChannel());

import { installFakeLocks, uninstallFakeLocks, type FakeLockManager } from '../../../testing/fakeLocks';
import { STORAGE_KEYS } from '../keys';

type Epoch = typeof import('../localDataEpoch');
type Gate = typeof import('../localDataGate');
type Clear = typeof import('../localDataClear');
type Storage = typeof import('../../utils/storage');
interface Instance { epoch: Epoch; gate: Gate; clear: Clear; storage: Storage }

const K = STORAGE_KEYS;
const MANAGED = [K.autoSave, K.savedItems, K.legacySavedItems, K.settings, K.customPresets, K.authSession];
const DEVICE = K.deviceId;
const P1 = { id: 'p1', data: { shared: { name: '환자1' }, modules: {}, activeModules: [] } };
const P2 = { id: 'p2', data: { shared: { name: '환자2' }, modules: {}, activeModules: [] } };

class Death extends Error {}
let locks: FakeLockManager;

/** 새 탭 — 모듈을 새로 읽는다(부팅 세대·쓰기 차단·이음매가 인스턴스마다 따로). */
async function newInstance(): Promise<Instance> {
  vi.resetModules();
  const epoch = await import('../localDataEpoch');
  const gate = await import('../localDataGate');
  const clear = await import('../localDataClear');
  const storage = await import('../../utils/storage');
  return { epoch, gate, clear, storage };
}

/** 새 탭을 main.jsx처럼 띄운다(부팅 마무리까지). */
async function boot(): Promise<Instance> {
  const tab = await newInstance();
  await tab.clear.initLocalDataBoot();
  return tab;
}

const auto = (s: Storage) => (s.loadAutoSave as unknown as () => Promise<unknown>)();
const saved = (s: Storage) => (s.loadSavedItems as unknown as () => Promise<{ name: string }[]>)();
const saveAuto = (s: Storage, patients: unknown[]) => (s.saveAutoSave as unknown as (p: unknown[]) => Promise<void>)(patients);
const saveNamed = (s: Storage, name: string, patients: unknown[], items: unknown[]) =>
  (s.savePatientsData as unknown as (n: string, p: unknown[], i: unknown[]) => Promise<unknown[]>)(name, patients, items);

/** 삭제 전의 브라우저 — 이 기능의 번들이 쓴 환자 기록(genesis 태그)·옛 번들 기록·설정·프리셋·세션·기기 값. */
async function seedBeforeClear() {
  const tab = await boot();
  await saveNamed(tab.storage, '저장본', [P1], []);
  await saveAuto(tab.storage, [P1]);
  localStorage.setItem(K.legacySavedItems, JSON.stringify([{ id: 'old', name: '옛 앱', patients: [P1] }]));
  localStorage.setItem(K.settings, JSON.stringify({ hospitalName: '병원' }));
  localStorage.setItem(K.customPresets, JSON.stringify([{ id: 'c1', jobName: '용접공' }]));
  localStorage.setItem(K.authSession, JSON.stringify({ mode: 'local' }));
  localStorage.setItem(DEVICE, 'device-1');
  return tab;
}

async function dieAfter(tab: Instance, at: string) {
  tab.clear.setClearStepHookForTests((name) => { if (name === at) throw new Death(at); });
  return tab.clear.clearLocalBrowserData();
}

const managedLeft = () => MANAGED.filter((k) => localStorage.getItem(k) !== null);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  locks = installFakeLocks();
});
afterEach(() => {
  uninstallFakeLocks();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('삭제 — 끝까지', () => {
  it('관리 키를 모두 지우고(기기 값은 남긴다) 세대 키를 남기며 표식을 지운다 · 다른 탭의 다음 부팅에서 아무것도 복원되지 않는다', async () => {
    const tab = await seedBeforeClear();
    await expect(tab.clear.clearLocalBrowserData()).resolves.toEqual({ status: 'cleared' });
    expect(managedLeft()).toEqual([]);
    expect(localStorage.getItem(DEVICE)).toBe('device-1');
    expect(localStorage.getItem(K.localDataPending)).toBeNull();
    expect(JSON.parse(localStorage.getItem(K.localDataEpoch) as string)).toMatchObject({ id: expect.any(String), clearedAt: expect.any(Number) });
    const next = await boot();
    await expect(auto(next.storage)).resolves.toBeNull();
    await expect(saved(next.storage)).resolves.toEqual([]);
    expect(locks.grants.filter((g) => g.mode === 'exclusive').length).toBeGreaterThanOrEqual(1);
  });

  it('삭제한 탭은 이후 관리 키를 쓰지 않는다(쓰기 차단) · 낡은 탭 반응도 하지 않는다', async () => {
    const tab = await seedBeforeClear();
    await tab.clear.clearLocalBrowserData();
    expect(tab.gate.isLocalDataWriteBlocked()).toBe(true);
    await expect(saveAuto(tab.storage, [P1])).rejects.toBeInstanceOf(tab.gate.LocalDataStaleError);
    expect(localStorage.getItem(K.autoSave)).toBeNull();
  });

  it('삭제 뒤 새로 띄운 탭의 기록은 남고 다음 부팅에서 복원된다', async () => {
    const tab = await seedBeforeClear();
    await tab.clear.clearLocalBrowserData();
    const next = await boot();
    await saveAuto(next.storage, [P2]);
    const third = await boot();
    await expect(auto(third.storage)).resolves.toMatchObject({ patients: [expect.objectContaining({ id: 'p2' })] });
  });
});

describe('삭제 — 각 단계 직후에 멈추고 새 탭을 띄운다', () => {
  it.each(['finished-previous', 'marker'])('%s 직후(세대 키 전): 아무것도 지워지지 않고 표식만 치워진다', async (at) => {
    const tab = await seedBeforeClear();
    const before = MANAGED.map((k) => localStorage.getItem(k));
    await dieAfter(tab, at);
    const next = await boot();
    expect(MANAGED.map((k) => localStorage.getItem(k))).toEqual(before);
    expect(localStorage.getItem(K.localDataPending)).toBeNull();
    expect(localStorage.getItem(K.localDataEpoch)).toBeNull();
    await expect(auto(next.storage)).resolves.not.toBeNull();
  });

  it.each(['epoch', 'removed'])('%s 직후(확정 뒤): 아무것도 복원되지 않고 설정·프리셋·세션·옛 앱 목록이 마저 지워지며 표식이 지워진다', async (at) => {
    const tab = await seedBeforeClear();
    await dieAfter(tab, at);
    const next = await boot();
    expect(managedLeft()).toEqual([]);
    expect(localStorage.getItem(K.localDataPending)).toBeNull();
    expect(localStorage.getItem(DEVICE)).toBe('device-1');
    await expect(auto(next.storage)).resolves.toBeNull();
    await expect(saved(next.storage)).resolves.toEqual([]);
    expect(next.gate.isLocalDataStale()).toBe(false); // 새 탭은 새 세대로 시작한다
  });

  it('marker-removed 직후: 끝까지 간 것과 같다', async () => {
    const tab = await seedBeforeClear();
    await dieAfter(tab, 'marker-removed');
    await boot();
    expect(managedLeft()).toEqual([]);
    expect(localStorage.getItem(K.localDataPending)).toBeNull();
  });

  it('확정 전에 실패하면 쓰기 차단을 내리고 failed — 탭은 그대로 쓸 수 있다', async () => {
    const tab = await seedBeforeClear();
    const result = await dieAfter(tab, 'marker');
    expect(result.status).toBe('failed');
    tab.clear.setClearStepHookForTests(null);
    expect(tab.gate.isLocalDataWriteBlocked()).toBe(false);
  });

  it('마무리가 끝나기 전에는 부팅이 끝나지 않는다(그동안 설정 등은 남아 있다 — 첫 렌더 전에 읽지 않는다)', async () => {
    const tab = await seedBeforeClear();
    await dieAfter(tab, 'epoch');
    const release = await locks.hold('exclusive');
    const next = await newInstance();
    let finished = false;
    const done = next.clear.initLocalDataBoot();
    expect(done).toBeInstanceOf(Promise);
    void done?.then(() => { finished = true; });
    await new Promise((r) => setTimeout(r, 10));
    expect(finished).toBe(false);
    expect(localStorage.getItem(K.settings)).not.toBeNull();
    release();
    await done;
    expect(finished).toBe(true);
    expect(managedLeft()).toEqual([]);
  });

  it('표식이 없으면 부팅은 곧바로(동기) 끝난다', async () => {
    await seedBeforeClear();
    const next = await newInstance();
    expect(next.clear.initLocalDataBoot()).toBeUndefined();
  });
});

describe('마무리 경합', () => {
  it('두 탭이 함께 표식을 읽어도 한쪽만 마무리한다', async () => {
    const tab = await seedBeforeClear();
    await dieAfter(tab, 'epoch');
    const release = await locks.hold('exclusive');
    const x = await newInstance();
    const y = await newInstance();
    const removes = vi.spyOn(Storage.prototype, 'removeItem');
    const bx = x.clear.initLocalDataBoot();
    const by = y.clear.initLocalDataBoot();
    expect(bx).toBeInstanceOf(Promise);
    expect(by).toBeInstanceOf(Promise);
    release();
    await Promise.all([bx, by]);
    expect(removes.mock.calls.filter((c) => c[0] === K.localDataPending)).toHaveLength(1);
    expect(removes.mock.calls.filter((c) => c[0] === K.settings)).toHaveLength(1);
  });

  // X가 표식을 읽은 뒤 잠금을 요청하기 전에 Y가 마무리하고 새 데이터를 저장한 경우 — X의 첫 표식 읽기만 옛 값을 보게 한다.
  function staleFirstMarkerRead(marker: string) {
    const original = Storage.prototype.getItem;
    let served = false;
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function getItem(this: globalThis.Storage, key: string) {
      if (key === K.localDataPending && !served) { served = true; return marker; }
      return original.call(this, key);
    });
  }

  it('표식을 읽은 뒤 잠금을 기다리는 사이 다른 탭이 마무리하고 새 설정·프리셋·환자를 저장하면 그것이 남는다', async () => {
    const tab = await seedBeforeClear();
    await dieAfter(tab, 'epoch');
    const marker = localStorage.getItem(K.localDataPending) as string;
    const y = await boot(); // Y가 마무리
    await saveAuto(y.storage, [P2]);
    localStorage.setItem(K.settings, JSON.stringify({ hospitalName: '새 병원' }));
    localStorage.setItem(K.customPresets, JSON.stringify([{ id: 'c2' }]));
    const x = await newInstance();
    staleFirstMarkerRead(marker);
    const bx = x.clear.initLocalDataBoot();
    expect(bx).toBeInstanceOf(Promise); // X는 표식을 보았다
    await bx;
    vi.restoreAllMocks();
    expect(localStorage.getItem(K.settings)).toContain('새 병원');
    expect(localStorage.getItem(K.customPresets)).toContain('c2');
    await expect(auto(x.storage)).resolves.toMatchObject({ patients: [expect.objectContaining({ id: 'p2' })] });
  });

  it('그사이 다음 삭제가 있었으면 세대 키는 그 삭제의 값 그대로이고, X의 부팅 세대도 그 값이다', async () => {
    const tab = await seedBeforeClear();
    await dieAfter(tab, 'epoch');
    const marker = localStorage.getItem(K.localDataPending) as string;
    const y = await boot();
    await y.clear.clearLocalBrowserData(); // 다음 삭제
    const epochAfterY = localStorage.getItem(K.localDataEpoch);
    const x = await newInstance();
    staleFirstMarkerRead(marker);
    await x.clear.initLocalDataBoot();
    vi.restoreAllMocks();
    expect(localStorage.getItem(K.localDataEpoch)).toBe(epochAfterY);
    expect(x.epoch.getBootEpochRaw()).toBe(epochAfterY);
    expect(x.gate.isLocalDataStale()).toBe(false);
  });
});

describe('부팅 순서 경합', () => {
  it('삭제가 표식·세대 키를 쓴 직후(관리 키는 아직 남음) 뜨는 탭은 마무리를 기다리고, 삭제가 끝난 뒤에는 기록이 없다', async () => {
    await seedBeforeClear();
    const release = await locks.hold('exclusive'); // 삭제하는 탭이 배타 잠금 안에 있다
    localStorage.setItem(K.localDataPending, 'e1');
    localStorage.setItem(K.localDataEpoch, JSON.stringify({ id: 'e1', clearedAt: Date.now() }));
    const next = await newInstance();
    const done = next.clear.initLocalDataBoot();
    expect(done).toBeInstanceOf(Promise);
    await new Promise((r) => setTimeout(r, 10));
    expect(localStorage.getItem(K.legacySavedItems)).not.toBeNull(); // 아직 읽지 않았다
    for (const k of MANAGED) localStorage.removeItem(k); // 삭제하는 탭이 마저 지우고
    localStorage.removeItem(K.localDataPending); // 표식을 지운다
    release();
    await done;
    await expect(saved(next.storage)).resolves.toEqual([]);
    expect(localStorage.getItem(K.legacySavedItems)).toBeNull();
    expect(localStorage.getItem(K.settings)).toBeNull();
    expect(next.epoch.bootEpochTag()).toBe('e1');
  });

  it('부팅이 마무리 잠금을 기다리는 사이 다음 삭제가 끝나면, 잠금 안에서 부팅 세대를 다시 잡아 그 세대로 시작한다', async () => {
    const tab = await seedBeforeClear();
    await dieAfter(tab, 'epoch');
    const release = await locks.hold('exclusive');
    const next = await newInstance();
    const done = next.clear.initLocalDataBoot();
    expect(done).toBeInstanceOf(Promise);
    const e2 = JSON.stringify({ id: 'e2', clearedAt: Date.now() }); // 잠금을 쥔 탭이 다음 삭제를 끝냈다
    localStorage.setItem(K.localDataEpoch, e2);
    localStorage.removeItem(K.localDataPending);
    release();
    await done;
    expect(next.epoch.getBootEpochRaw()).toBe(e2);
    expect(next.gate.isLocalDataStale()).toBe(false);
  });

  it('표식을 쓰기 직전에 세대를 잡은 탭은 낡은 탭으로 판정된다', async () => {
    const z = await seedBeforeClear();
    const tab = await boot();
    await tab.clear.clearLocalBrowserData();
    expect(z.gate.isLocalDataStale()).toBe(true);
    await expect(saveAuto(z.storage, [P1])).rejects.toBeInstanceOf(z.gate.LocalDataStaleError);
  });
});

describe('태그 없는 기록은 savedAt과 상관없이 지워진다(시계 보정 흉내 포함)', () => {
  it('세대 키까지 쓰고 멈춘 상태에서 남은 태그 없는 기록의 savedAt이 clearedAt보다 한참 뒤여도 마무리가 지운다 · 지금 세대 태그는 남긴다', async () => {
    const tab = await seedBeforeClear();
    await dieAfter(tab, 'epoch');
    const { id } = JSON.parse(localStorage.getItem(K.localDataEpoch) as string) as { id: string };
    const far = new Date(Date.now() + 365 * 86_400_000).toISOString();
    localStorage.setItem(K.autoSave, JSON.stringify({ savedAt: far, patients: [P1] }));
    localStorage.setItem(K.savedItems, JSON.stringify([
      { id: 'u', name: '태그 없음', savedAt: far, patients: [P1] },
      { id: 't', name: '지금 세대', savedAt: far, patients: [P2], epoch: id },
    ]));
    const next = await boot();
    expect(localStorage.getItem(K.autoSave)).toBeNull();
    expect((await saved(next.storage)).map((x) => x.name)).toEqual(['지금 세대']);
  });
});

describe('연속 중단', () => {
  it.each(['marker', 'epoch'])('A가 세대 키까지 쓰고 멈춤 → B가 삭제를 시작해 %s 직후 멈춤 → 다음 부팅에서 A가 지우려던 것이 남아 있지 않다', async (bStop) => {
    const b = await seedBeforeClear(); // B는 A의 삭제 전부터 열려 있던 탭
    const a = await boot();
    await dieAfter(a, 'epoch');
    await dieAfter(b, bStop);
    await boot();
    expect(managedLeft()).toEqual([]);
    expect(localStorage.getItem(K.localDataPending)).toBeNull();
  });
});

describe('잠금이 없는 환경', () => {
  it('삭제 함수는 거부하고(unavailable) 아무것도 지우지 않으며, 마무리·정리도 아무것도 하지 않는다', async () => {
    uninstallFakeLocks();
    const tab = await seedBeforeClear();
    expect(tab.clear.canClearLocalBrowserData()).toBe(false);
    await expect(tab.clear.clearLocalBrowserData()).resolves.toEqual({ status: 'unavailable' });
    expect(tab.gate.isLocalDataWriteBlocked()).toBe(false);
    expect(managedLeft()).toHaveLength(MANAGED.length);
    localStorage.setItem(K.localDataPending, 'x');
    const next = await newInstance();
    expect(next.clear.initLocalDataBoot()).toBeUndefined();
    await next.clear.sweepInvalidLocalRecords();
    expect(localStorage.getItem(K.localDataPending)).toBe('x');
  });
});

describe('저장 공간 부족', () => {
  function quotaFor(key: string, { untilPatientKeysRemoved }: { untilPatientKeysRemoved: boolean }) {
    const original = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(this: globalThis.Storage, k: string, v: string) {
      const patientsLeft = [K.autoSave, K.savedItems, K.legacySavedItems].some((p) => this.getItem(p) !== null);
      if (k === key && (!untilPatientKeysRemoved || patientsLeft)) {
        throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
      }
      return original.call(this, k, v);
    });
  }

  it.each([K.localDataPending, K.localDataEpoch])('%s를 쓰다 부족하면 환자 키를 먼저 지우고 다시 써서 끝낸다', async (key) => {
    const tab = await seedBeforeClear();
    quotaFor(key, { untilPatientKeysRemoved: true });
    await expect(tab.clear.clearLocalBrowserData()).resolves.toEqual({ status: 'cleared' });
    vi.restoreAllMocks();
    expect(managedLeft()).toEqual([]);
    expect(localStorage.getItem(K.localDataEpoch)).not.toBeNull();
  });

  it.each([K.localDataPending, K.localDataEpoch])('%s를 끝내 쓰지 못하면 나머지 관리 키도 지우고 markerFailed', async (key) => {
    const tab = await seedBeforeClear();
    quotaFor(key, { untilPatientKeysRemoved: false });
    await expect(tab.clear.clearLocalBrowserData()).resolves.toEqual({ status: 'markerFailed' });
    vi.restoreAllMocks();
    expect(managedLeft()).toEqual([]);
    expect(localStorage.getItem(K.localDataEpoch)).toBeNull();
    expect(tab.gate.isLocalDataWriteBlocked()).toBe(true); // 화면이 알리고 새로고침한다
  });
});

describe('정리(sweepInvalidLocalRecords)', () => {
  it('무효 기록만 지우고, 잠금을 기다리는 사이 새 세대의 유효한 자동저장으로 바뀌면 남긴다', async () => {
    const tab = await seedBeforeClear();
    await tab.clear.clearLocalBrowserData();
    const fresh = await boot();
    localStorage.setItem(K.savedItems, JSON.stringify([
      { id: 'old', name: '옛 세대', patients: [P1], epoch: 'genesis' },
      { id: 'new', name: '새 세대', patients: [P2], epoch: fresh.epoch.bootEpochTag() },
    ]));
    localStorage.setItem(K.autoSave, JSON.stringify({ savedAt: 'x', patients: [P1], epoch: 'genesis' }));
    const release = await locks.hold('exclusive');
    const sweep = fresh.clear.sweepInvalidLocalRecords();
    await new Promise((r) => setTimeout(r, 0));
    expect(locks.waitingCount()).toBe(1); // 정리가 잠금을 기다린다
    // 그사이(정리 요청 전에 줄 선 쓰기가 끝난 흉내) 새 세대의 유효한 자동저장으로 바뀐다
    localStorage.setItem(K.autoSave, JSON.stringify({ savedAt: 'y', patients: [P2], epoch: fresh.epoch.bootEpochTag() }));
    release();
    await sweep;
    expect(JSON.parse(localStorage.getItem(K.autoSave) as string)).toMatchObject({ savedAt: 'y' });
    expect((await saved(fresh.storage)).map((x) => x.name)).toEqual(['새 세대']);
    expect((JSON.parse(localStorage.getItem(K.savedItems) as string) as unknown[])).toHaveLength(1);
  });
});

describe('세 탭', () => {
  it('A 삭제 뒤 B(낡음)의 자동저장은 거부 · B가 낡은 태그로 직접 쓴 기록은 C가 복원하지 않고 정리가 지운다 · C의 새 데이터는 남는다 · 옛 번들 흉내는 언제 쓰든 무효', async () => {
    const b = await seedBeforeClear();
    const a = await boot();
    await a.clear.clearLocalBrowserData();
    await expect(saveAuto(b.storage, [P1])).rejects.toBeInstanceOf(b.gate.LocalDataStaleError);
    expect(localStorage.getItem(K.autoSave)).toBeNull();

    // 검사가 빗나간 경우의 흉내 — B의 태그(genesis)로 직접 쓴다
    localStorage.setItem(K.autoSave, JSON.stringify({ savedAt: new Date().toISOString(), patients: [P1], epoch: 'genesis' }));
    const c = await boot();
    await expect(auto(c.storage)).resolves.toBeNull();
    await c.clear.sweepInvalidLocalRecords();
    expect(localStorage.getItem(K.autoSave)).toBeNull();

    await saveNamed(c.storage, 'C의 저장본', [P2], []);
    await expect(saveNamed(b.storage, 'B', [P1], [])).rejects.toBeInstanceOf(b.gate.LocalDataStaleError);
    await c.clear.sweepInvalidLocalRecords();
    expect((await saved(c.storage)).map((x) => x.name)).toEqual(['C의 저장본']);

    // 옛 번들 흉내(태그 없이 직접 쓰기) — 삭제 직후든 하루 뒤든 무효
    for (const savedAt of [new Date().toISOString(), new Date(Date.now() + 86_400_000).toISOString()]) {
      localStorage.setItem(K.autoSave, JSON.stringify({ savedAt, patients: [P1] }));
      const d = await boot();
      await expect(auto(d.storage)).resolves.toBeNull();
    }
  });
});

describe('삭제 절차의 잠금 대기 상한(개정 3)', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('다른 탭이 잠금을 쥔 채 놓지 않으면 상한 뒤 timedOut — 아무것도 지우지 않고 쓰기 차단을 내려 이후 저장이 된다', async () => {
    const tab = await seedBeforeClear();
    expect(tab.clear.CLEAR_LOCK_TIMEOUT_MS).toBe(3000);
    tab.clear.setClearLockTimeoutForTests(50);
    const before = MANAGED.map((k) => localStorage.getItem(k));
    await locks.hold('shared'); // 놓지 않는다(다른 탭이 확인창에 멈춘 흉내)
    await expect(tab.clear.clearLocalBrowserData()).resolves.toEqual({ status: 'timedOut' });
    expect(MANAGED.map((k) => localStorage.getItem(k))).toEqual(before);
    expect(localStorage.getItem(K.localDataEpoch)).toBeNull();
    expect(localStorage.getItem(K.localDataPending)).toBeNull();
    expect(tab.gate.isLocalDataWriteBlocked()).toBe(false);
    expect(locks.waitingCount()).toBe(0); // 요청을 거뒀다
    tab.clear.setClearLockTimeoutForTests(null);
  });

  it('경계 — 거두기 직전에 잠금이 주어져 구간이 돌았으면 삭제는 일어난 것이다(cleared)', async () => {
    const tab = await seedBeforeClear();
    vi.useFakeTimers();
    tab.clear.setClearLockTimeoutForTests(100);
    const release = await locks.hold('exclusive');
    const result = tab.clear.clearLocalBrowserData();
    await vi.advanceTimersByTimeAsync(99);
    release(); // 상한 1ms 전에 풀린다 — 잠금이 주어진다
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(5); // 상한이 지나도(주어진 뒤의 중단은 아무 일도 하지 않는다)
    await expect(result).resolves.toEqual({ status: 'cleared' });
    expect(managedLeft()).toEqual([]);
    expect(localStorage.getItem(K.localDataEpoch)).not.toBeNull();
    tab.clear.setClearLockTimeoutForTests(null);
  });

  it('경계 — 거둔 직후에 잠금이 풀려도 구간은 돌지 않는다(timedOut · 삭제된 것 없음)', async () => {
    const tab = await seedBeforeClear();
    vi.useFakeTimers();
    tab.clear.setClearLockTimeoutForTests(100);
    const before = MANAGED.map((k) => localStorage.getItem(k));
    const release = await locks.hold('exclusive');
    const result = tab.clear.clearLocalBrowserData();
    await vi.advanceTimersByTimeAsync(100); // 거둔다
    release();
    await vi.advanceTimersByTimeAsync(10);
    await expect(result).resolves.toEqual({ status: 'timedOut' });
    expect(MANAGED.map((k) => localStorage.getItem(k))).toEqual(before);
    expect(localStorage.getItem(K.localDataEpoch)).toBeNull();
    tab.clear.setClearLockTimeoutForTests(null);
  });

  it('부팅 마무리·정리는 상한 없이 기다린다', async () => {
    const tab = await seedBeforeClear();
    tab.clear.setClearLockTimeoutForTests(10);
    const release = await locks.hold('exclusive');
    let swept = false;
    const sweep = tab.clear.sweepInvalidLocalRecords().then(() => { swept = true; });
    await new Promise((r) => setTimeout(r, 50));
    expect(swept).toBe(false);
    expect(locks.waitingCount()).toBe(1);
    release();
    await sweep;
    expect(swept).toBe(true);
    tab.clear.setClearLockTimeoutForTests(null);
  });
});
