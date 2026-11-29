// @vitest-environment jsdom
// 통로의 세대 검사(게이트 D P2-98c, 계획 규칙 3·4) — 낡은 탭의 관리 키 쓰기·삭제 거부, 공유 잠금, 확인창 뒤 재확인.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeLocks, uninstallFakeLocks } from '../../../testing/fakeLocks';
import { STORAGE_KEYS } from '../keys';
import { initLocalDataEpoch, resetLocalDataEpochForTests } from '../localDataEpoch';
import {
  LOCAL_DATA_STALE_MESSAGE, LocalDataStaleError, confirmLocalDataCurrent, isLocalDataStale, isLocalDataStaleError,
  onLocalDataStale, removeBrokenManagedItem, removeManagedItem, removeManagedItemQuietly, resetLocalDataGateForTests, runLocalDataWrite,
  setManagedItem, skipIfLocalDataStale,
} from '../localDataGate';

const AUTO = STORAGE_KEYS.autoSave;
const otherTabClears = (id = 'e-new') => localStorage.setItem(STORAGE_KEYS.localDataEpoch, JSON.stringify({ id, clearedAt: Date.now() }));
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  localStorage.clear();
  resetLocalDataEpochForTests();
  resetLocalDataGateForTests();
  initLocalDataEpoch();
});
afterEach(() => {
  uninstallFakeLocks();
  resetLocalDataEpochForTests();
  resetLocalDataGateForTests();
  vi.restoreAllMocks();
});

describe('세대 검사(규칙 3)', () => {
  it('부팅 세대와 같으면 쓰고, 다른 탭이 세대를 바꾸면 쓰기·삭제를 거부하고 저장소를 건드리지 않는다', () => {
    setManagedItem(AUTO, 'a');
    expect(isLocalDataStale()).toBe(false);
    otherTabClears();
    expect(isLocalDataStale()).toBe(true);
    expect(() => setManagedItem(AUTO, 'b')).toThrow(LocalDataStaleError);
    expect(() => removeManagedItem(AUTO)).toThrow(LOCAL_DATA_STALE_MESSAGE);
    expect(localStorage.getItem(AUTO)).toBe('a');
  });

  it('세대 키가 지워져도(브라우저에서 사이트 데이터 삭제) 부팅 때 있었으면 낡은 탭이다', () => {
    otherTabClears('e1');
    resetLocalDataEpochForTests();
    initLocalDataEpoch();
    expect(isLocalDataStale()).toBe(false);
    localStorage.removeItem(STORAGE_KEYS.localDataEpoch);
    expect(isLocalDataStale()).toBe(true);
  });

  it('거부하면 듣는 쪽에 알린다(거부를 던진 뒤 — 마이크로태스크)', async () => {
    const listener = vi.fn();
    const off = onLocalDataStale(listener);
    otherTabClears();
    expect(() => setManagedItem(AUTO, 'b')).toThrow();
    expect(listener).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    expect(() => removeManagedItem(AUTO)).toThrow();
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('isLocalDataStaleError · skipIfLocalDataStale — 거부만 삼키고 다른 오류는 다시 던진다', () => {
    expect(isLocalDataStaleError(new LocalDataStaleError())).toBe(true);
    expect(isLocalDataStaleError(new Error('x'))).toBe(false);
    expect(() => skipIfLocalDataStale(new LocalDataStaleError())).not.toThrow();
    const other = new Error('quota');
    expect(() => skipIfLocalDataStale(other)).toThrow(other);
  });
});

describe('공유 잠금(규칙 3)', () => {
  it('잠금이 없으면 곧바로(같은 태스크에서) 돌린다', async () => {
    let ran = false;
    const done = runLocalDataWrite(() => { ran = true; setManagedItem(AUTO, 'x'); });
    expect(ran).toBe(true);
    await done;
    expect(localStorage.getItem(AUTO)).toBe('x');
  });

  it('잠금이 있으면 공유 잠금을 얻은 뒤 돌리고, 배타 잠금이 풀릴 때까지 기다린다', async () => {
    const locks = installFakeLocks();
    const release = await locks.hold('exclusive');
    let ran = false;
    const done = runLocalDataWrite(() => { ran = true; return 7; });
    await flush();
    expect(ran).toBe(false);
    expect(locks.waitingCount()).toBe(1);
    release();
    await expect(done).resolves.toBe(7);
    expect(locks.grants.map((g) => g.mode)).toEqual(['exclusive', 'shared']);
  });

  it('잠금을 기다리는 사이 다른 탭이 세대를 바꾸면 거부한다(태스크 경계)', async () => {
    const locks = installFakeLocks();
    const release = await locks.hold('exclusive');
    const done = runLocalDataWrite(() => setManagedItem(AUTO, 'late'));
    otherTabClears(); // 배타 잠금 안에서 삭제가 세대를 바꿨다
    release();
    await expect(done).rejects.toBeInstanceOf(LocalDataStaleError);
    expect(localStorage.getItem(AUTO)).toBeNull();
  });

  it('removeManagedItemQuietly: 낡은 탭이면 조용히 건너뛴다', async () => {
    localStorage.setItem(AUTO, 'keep');
    otherTabClears();
    await expect(removeManagedItemQuietly(AUTO)).resolves.toBeUndefined();
    expect(localStorage.getItem(AUTO)).toBe('keep');
  });
});

describe('깨진 값 정리(removeBrokenManagedItem)', () => {
  it('읽은 원문이 그대로면 지운다 — 잠금이 없으면 곧바로(같은 태스크)', async () => {
    localStorage.setItem(AUTO, '{bad');
    const done = removeBrokenManagedItem(AUTO, '{bad');
    expect(localStorage.getItem(AUTO)).toBeNull();
    await done;
  });

  it('배타 잠금을 기다리는 사이 같은 세대의 정상 값이 쓰이면 지우지 않는다', async () => {
    const locks = installFakeLocks();
    localStorage.setItem(AUTO, '{bad');
    const release = await locks.hold('shared');
    const done = removeBrokenManagedItem(AUTO, '{bad');
    await flush();
    expect(locks.waitingCount()).toBe(1);
    localStorage.setItem(AUTO, 'good'); // 다른 탭의 정상 자동저장(같은 세대)
    release();
    await done;
    expect(localStorage.getItem(AUTO)).toBe('good');
    expect(locks.grants.map((g) => g.mode)).toEqual(['shared', 'exclusive']);
  });

  it('잠금이 있어도 원문이 그대로면 배타 잠금 안에서 지우고, 낡은 탭이면 조용히 건너뛴다', async () => {
    installFakeLocks();
    localStorage.setItem(AUTO, '{bad');
    await removeBrokenManagedItem(AUTO, '{bad');
    expect(localStorage.getItem(AUTO)).toBeNull();
    localStorage.setItem(AUTO, '{bad');
    otherTabClears();
    await expect(removeBrokenManagedItem(AUTO, '{bad')).resolves.toBeUndefined();
    expect(localStorage.getItem(AUTO)).toBe('{bad');
  });
});

describe('확인창 뒤 재확인(규칙 4)', () => {
  it('같은 세대면 true, 다른 탭이 세대를 바꿨으면 false(+ 알림)', async () => {
    const listener = vi.fn();
    onLocalDataStale(listener);
    await expect(confirmLocalDataCurrent()).resolves.toBe(true);
    otherTabClears();
    await expect(confirmLocalDataCurrent()).resolves.toBe(false);
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('잠금이 있으면 공유 잠금을 거쳐 본다(배타 잠금 안의 삭제가 끝난 뒤의 값)', async () => {
    const locks = installFakeLocks();
    const release = await locks.hold('exclusive');
    const result = confirmLocalDataCurrent();
    otherTabClears();
    release();
    await expect(result).resolves.toBe(false);
  });
});
