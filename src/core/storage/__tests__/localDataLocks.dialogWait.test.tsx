// @vitest-environment jsdom
//
// 브라우저 기본 창은 이 탭의 진행 중인 저장소 잠금 요청이 끝난 뒤에 띄운다(게이트 D — 창이 떠 있는 동안 탭이 멈춰, 그때 쥔 잠금이
// 창이 닫힐 때까지 풀리지 않는 것을 막는다). 요청이 없으면 지금처럼 같은 틱에, 상한이 지나면 그대로 띄운다. 셸의 IPC 창은 그대로.
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { installFakeLocks, uninstallFakeLocks, type FakeLockManager } from '../../../testing/fakeLocks';
import { setBeforeBrowserDialog, showAlert, showConfirm } from '../../../platform/dialogs';
import {
  DIALOG_LOCK_WAIT_MAX_MS, localDataLockRequestsInFlight, resetLocalDataLocksForTests, waitForLocalDataLocksIdle,
} from '../localDataLocks';
import { STORAGE_KEYS } from '../keys';
import { removeBrokenManagedItem, resetLocalDataGateForTests, runLocalDataWrite, setManagedItem } from '../localDataGate';
import { initLocalDataBoot, sweepInvalidLocalRecords } from '../localDataClear';
import { resetLocalDataEpochForTests } from '../localDataEpoch';
import { useAppSettings } from '../../hooks/useAppSettings';

let locks: FakeLockManager;
let confirmSpy: Mock<[message?: string], boolean>;
let alertSpy: Mock<[message?: string], void>;
const flushMicrotasks = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };

beforeEach(() => {
  localStorage.clear();
  resetLocalDataEpochForTests();
  resetLocalDataGateForTests();
  resetLocalDataLocksForTests();
  locks = installFakeLocks();
  setBeforeBrowserDialog((startedAt) => waitForLocalDataLocksIdle(startedAt));
  confirmSpy = vi.fn<[message?: string], boolean>(() => true);
  alertSpy = vi.fn<[message?: string], void>();
  window.confirm = confirmSpy as unknown as typeof window.confirm;
  window.alert = alertSpy as unknown as typeof window.alert;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setBeforeBrowserDialog(null);
  uninstallFakeLocks();
  resetLocalDataLocksForTests();
  resetLocalDataGateForTests();
  localStorage.clear();
  delete (window as unknown as { electron?: unknown }).electron;
});

describe('잠금 요청을 센다', () => {
  it('공유·배타 요청 모두 요청 Promise가 끝날 때까지(잠금이 풀린 뒤) 센다', async () => {
    const release = await locks.hold('exclusive');
    expect(localDataLockRequestsInFlight()).toBe(0); // 시험의 hold는 도우미를 거치지 않는다
    const write = runLocalDataWrite(() => setManagedItem(STORAGE_KEYS.settings, '{}'));
    const broken = removeBrokenManagedItem(STORAGE_KEYS.autoSave, 'x');
    const sweep = sweepInvalidLocalRecords();
    expect(localDataLockRequestsInFlight()).toBe(3);
    release();
    await Promise.all([write, broken, sweep]);
    await flushMicrotasks();
    expect(localDataLockRequestsInFlight()).toBe(0);
  });

  it('요청이 실패해도(거부) 센 것을 내린다', async () => {
    const failing = runLocalDataWrite(() => { throw new Error('x'); });
    await expect(failing).rejects.toThrow('x');
    await flushMicrotasks();
    expect(localDataLockRequestsInFlight()).toBe(0);
  });

  it('진행 중인 요청이 없으면 기다림은 null(곧바로)', () => {
    expect(waitForLocalDataLocksIdle()).toBeNull();
    expect(DIALOG_LOCK_WAIT_MAX_MS).toBe(1000);
  });
});

describe('브라우저 기본 창 앞의 기다림', () => {
  it('요청이 없으면 같은 틱에 창을 부른다(confirm·alert)', () => {
    void showConfirm('묻기');
    void showAlert('알림');
    expect(confirmSpy).toHaveBeenCalledWith('묻기');
    expect(alertSpy).toHaveBeenCalledWith('알림');
  });

  it('요청이 진행 중이면 창 호출이 그 요청이 끝난 뒤로 미뤄진다', async () => {
    const release = await locks.hold('exclusive');
    const write = runLocalDataWrite(() => setManagedItem(STORAGE_KEYS.settings, '{}'));
    const answer = showConfirm('묻기');
    await flushMicrotasks();
    expect(confirmSpy).not.toHaveBeenCalled();
    release();
    await write;
    await expect(answer).resolves.toBe(true);
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(locks.grants.map((g) => g.mode)).toEqual(['exclusive', 'shared']); // 창이 열릴 때는 이 탭의 잠금이 모두 풀렸다
  });

  it('요청이 끝나는 순간 이어서 새 요청이 시작되면 그것도 끝난 뒤에 연다 — 창을 여는 시점에 진행 중인 요청은 0', async () => {
    const atOpen: number[] = [];
    confirmSpy.mockImplementation(() => { atOpen.push(localDataLockRequestsInFlight()); return true; });
    const release = await locks.hold('exclusive');
    const write = runLocalDataWrite(() => setManagedItem(STORAGE_KEYS.settings, '{}'));
    const chained = write.then(() => sweepInvalidLocalRecords()); // 끝나는 순간 이어지는 배타 요청
    const answer = showConfirm('묻기');
    release();
    await chained;
    await expect(answer).resolves.toBe(true);
    expect(atOpen).toEqual([0]);
  });

  it('배타 요청(정리)이 진행 중이어도 그 뒤로 미뤄진다', async () => {
    const release = await locks.hold('shared');
    const sweep = sweepInvalidLocalRecords();
    const shown = showAlert('알림');
    await flushMicrotasks();
    expect(alertSpy).not.toHaveBeenCalled();
    release();
    await sweep;
    await shown;
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('상한이 지나면(다른 탭이 잠금을 쥔 채 멈춤) 그대로 창을 띄운다', async () => {
    vi.useFakeTimers();
    const release = await locks.hold('exclusive');
    void runLocalDataWrite(() => setManagedItem(STORAGE_KEYS.settings, '{}'));
    const answer = showConfirm('묻기');
    await vi.advanceTimersByTimeAsync(DIALOG_LOCK_WAIT_MAX_MS - 1);
    expect(confirmSpy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(answer).resolves.toBe(true);
    release();
  });

  it('셸의 IPC 창은 기다리지 않는다', async () => {
    const shellConfirm = vi.fn(async () => true);
    (window as unknown as { electron?: unknown }).electron = { showConfirm: shellConfirm, showAlert: vi.fn(async () => {}) };
    const release = await locks.hold('exclusive');
    void runLocalDataWrite(() => setManagedItem(STORAGE_KEYS.settings, '{}'));
    void showConfirm('묻기');
    expect(shellConfirm).toHaveBeenCalledTimes(1);
    release();
  });

  it('부팅 초기화(initLocalDataBoot)가 기다림을 등록한다', async () => {
    setBeforeBrowserDialog(null);
    initLocalDataBoot();
    const release = await locks.hold('exclusive');
    const write = runLocalDataWrite(() => setManagedItem(STORAGE_KEYS.settings, '{}'));
    const shown = showAlert('알림');
    await flushMicrotasks();
    expect(alertSpy).not.toHaveBeenCalled();
    release();
    await write;
    await shown;
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });
});

describe('로컬 모드 전환의 직접 confirm(useAppSettings)', () => {
  type Api = { switchToLocalMode: () => void; settings: Record<string, unknown>; handleSaveSettings: (next: Record<string, unknown>) => void };
  const mountSettings = () => renderHook(() => (useAppSettings as unknown as (args: object) => Api)({
    session: { mode: 'local' }, setSession: vi.fn(), resetToLocalSession: vi.fn(), invalidateAuthContext: vi.fn(), discardWorkspace: vi.fn(),
  }));

  it('요청이 없으면 같은 틱에 묻고, 진행 중이면 끝난 뒤에 묻는다', async () => {
    const { result } = mountSettings();
    await act(async () => { await flushMicrotasks(); });
    await act(async () => { await Promise.resolve(); });
    confirmSpy.mockClear();
    act(() => { result.current.switchToLocalMode(); });
    expect(confirmSpy).toHaveBeenCalledTimes(1);

    confirmSpy.mockClear();
    const release = await locks.hold('exclusive');
    const write = runLocalDataWrite(() => setManagedItem(STORAGE_KEYS.settings, '{}'));
    act(() => { result.current.switchToLocalMode(); });
    await flushMicrotasks();
    expect(confirmSpy).not.toHaveBeenCalled();
    release();
    await act(async () => { await write; await flushMicrotasks(); });
    expect(confirmSpy).toHaveBeenCalledTimes(1);
  });

  it('묻기가 미뤄진 사이 바뀐 설정은 전환 뒤에도 남는다(묻는 시점의 최신 설정으로 전환)', async () => {
    const { result } = mountSettings();
    await act(async () => { await flushMicrotasks(); });
    const release = await locks.hold('exclusive');
    const write = runLocalDataWrite(() => setManagedItem(STORAGE_KEYS.settings, '{}'));
    act(() => { result.current.switchToLocalMode(); });
    act(() => { result.current.handleSaveSettings({ ...result.current.settings, hospitalName: '바뀐 병원' }); });
    release();
    await act(async () => { await write; await flushMicrotasks(); });
    await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); await flushMicrotasks(); });
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(result.current.settings).toMatchObject({ hospitalName: '바뀐 병원', integrationMode: 'local' });
  });

  it('설정이 바뀐 뒤 리렌더·effect가 돌기 전에 잠금 대기가 풀려도 바뀐 설정을 덮지 않는다', async () => {
    const { result } = mountSettings();
    await act(async () => { await flushMicrotasks(); });
    const release = await locks.hold('exclusive');
    const write = runLocalDataWrite(() => setManagedItem(STORAGE_KEYS.settings, '{}'));
    act(() => { result.current.switchToLocalMode(); });
    const { handleSaveSettings, settings } = result.current;
    // 한 act 안 — 리렌더와 effect는 이 act가 끝날 때 흘러간다
    await act(async () => {
      handleSaveSettings({ ...settings, hospitalName: '바뀐 병원' });
      release();
      await write;
      await flushMicrotasks();
      expect(confirmSpy).toHaveBeenCalledTimes(1);
    });
    expect(result.current.settings).toMatchObject({ hospitalName: '바뀐 병원', integrationMode: 'local' });
  });
});
