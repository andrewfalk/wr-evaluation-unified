// @vitest-environment jsdom
//
// 독립형 저장소 상태 훅(REFACTORING_ROADMAP Phase 3 P3-24a — 구간 B 계획 9절). 브리지가 없으면 아무것도 하지 않고(웹 안전 근거),
// 있으면 처음 한 번 묻고 셸이 밀어 주는 값으로 바꾼다. 스텁은 새 셸 표면(surface: 'current').
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { makeBridgeStub } from '../../../testing/bridgeStub';
import { useStandaloneStorageStatus } from '../useStandaloneStorageStatus';

type Win = { electron?: unknown };
const win = window as unknown as Win;
afterEach(() => { cleanup(); delete win.electron; });

const status = (mode: string, extra: object = {}) => ({ mode, lockedReason: null, unresolved: [], writable: { gate: 'open', reloadPending: false }, ...extra });

describe('useStandaloneStorageStatus', () => {
  it('브리지가 없으면(웹) null — 아무것도 묻지 않는다', () => {
    const { result } = renderHook(() => useStandaloneStorageStatus());
    expect(result.current).toBeNull();
  });

  it('옛 셸(저장소 상태 키 없음)이면 null', () => {
    win.electron = makeBridgeStub('standalone');
    const { result } = renderHook(() => useStandaloneStorageStatus());
    expect(result.current).toBeNull();
  });

  it('처음 물은 상태를 보이고, 셸이 밀어 준 값으로 바꾼다 · 언마운트하면 구독을 푼다', async () => {
    const stub = makeBridgeStub('standalone', { surface: 'current', overrides: { storeGetStatus: () => Promise.resolve(status('legacy')) } });
    win.electron = stub;
    const { result, unmount } = renderHook(() => useStandaloneStorageStatus());
    await waitFor(() => expect(result.current?.status?.mode).toBe('legacy'));
    act(() => { stub.__emit('onStoreStatusChanged', status('locked', { lockedReason: 'store_busy' })); });
    expect(result.current?.status).toMatchObject({ mode: 'locked', lockedReason: 'store_busy' });
    unmount();
    expect(stub.__listenerCount('onStoreStatusChanged')).toBe(0);
  });

  it('밀어 준 값이 처음 물은 값보다 먼저 오면 물은 값으로 덮지 않는다', async () => {
    let answer: (v: unknown) => void = () => {};
    const stub = makeBridgeStub('standalone', { surface: 'current', overrides: { storeGetStatus: () => new Promise((r) => { answer = r; }) } });
    win.electron = stub;
    const { result } = renderHook(() => useStandaloneStorageStatus());
    act(() => { stub.__emit('onStoreStatusChanged', status('plain')); });
    await act(async () => { answer(status('legacy')); await Promise.resolve(); });
    expect(result.current?.status?.mode).toBe('plain');
  });

  it('다시 검사를 기다리는 사이 셸이 밀어 준 값이 있으면 늦게 온 다시 검사 답으로 덮지 않는다', async () => {
    let answer: (v: unknown) => void = () => {};
    const stub = makeBridgeStub('standalone', {
      surface: 'current',
      overrides: { storeGetStatus: () => Promise.resolve(status('locked', { lockedReason: 'store_busy' })), storeRescan: () => new Promise((r) => { answer = r; }) },
    });
    win.electron = stub;
    const { result } = renderHook(() => useStandaloneStorageStatus());
    await waitFor(() => expect(result.current?.status?.mode).toBe('locked'));
    let pending: Promise<void> = Promise.resolve();
    act(() => { pending = result.current!.retry(); });
    act(() => { stub.__emit('onStoreStatusChanged', status('locked', { lockedReason: 'key_changed' })); });
    await act(async () => { answer(status('encrypted')); await pending; });
    expect(result.current?.status).toMatchObject({ mode: 'locked', lockedReason: 'key_changed' });
  });

  it('세대가 바뀌어 설정 맞추기가 남았으면 한 번만: 셸의 설정을 읽고 → 알린다(P3-27b) · 남지 않았으면 하지 않는다', async () => {
    const fsLoadSettings = vi.fn(() => Promise.resolve({ theme: 'restored' }));
    const storeSettingsResynced = vi.fn(() => Promise.resolve({ ok: false, reason: 'locked' })); // 거부
    const stub = makeBridgeStub('standalone', { surface: 'current', overrides: {
      storeGetStatus: () => Promise.resolve(status('encrypted', { pendingSettingsResync: true })), fsLoadSettings, storeSettingsResynced,
    } });
    win.electron = stub;
    const { result } = renderHook(() => useStandaloneStorageStatus());
    await waitFor(() => expect(storeSettingsResynced).toHaveBeenCalledOnce());
    expect(fsLoadSettings).toHaveBeenCalledOnce();
    act(() => { stub.__emit('onStoreStatusChanged', status('encrypted', { pendingSettingsResync: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(storeSettingsResynced).toHaveBeenCalledOnce();
    expect(result.current?.status?.pendingSettingsResync).toBe(true);
    localStorage.clear();

    const quietLoad = vi.fn(() => Promise.resolve({}));
    const quietNotify = vi.fn(() => Promise.resolve({ ok: true }));
    win.electron = makeBridgeStub('standalone', { surface: 'current', overrides: {
      storeGetStatus: () => Promise.resolve(status('encrypted', { pendingSettingsResync: false })), fsLoadSettings: quietLoad, storeSettingsResynced: quietNotify,
    } });
    const other = renderHook(() => useStandaloneStorageStatus());
    await waitFor(() => expect(other.result.current?.status?.mode).toBe('encrypted'));
    expect(quietNotify).not.toHaveBeenCalled();
  });

  it('맞춘 뒤 다시 불러오기가 끊겨 쓰기만 닫힌 채 남은 문서에서도 한 번 다시 한다(셸이 다시 불러온다)', async () => {
    const storeSettingsResynced = vi.fn(() => Promise.resolve({ ok: true }));
    win.electron = makeBridgeStub('standalone', { surface: 'current', overrides: {
      storeGetStatus: () => Promise.resolve(status('encrypted', { pendingSettingsResync: false, writable: { gate: 'closed', reloadPending: false } })),
      fsLoadSettings: () => Promise.resolve({}), storeSettingsResynced,
    } });
    renderHook(() => useStandaloneStorageStatus());
    await waitFor(() => expect(storeSettingsResynced).toHaveBeenCalledOnce());
  });

  it('다시 시도는 다시 검사(store-rescan)한 결과로 바꾼다', async () => {
    const rescan = vi.fn(() => Promise.resolve(status('encrypted')));
    win.electron = makeBridgeStub('standalone', { surface: 'current', overrides: { storeGetStatus: () => Promise.resolve(status('locked', { lockedReason: 'store_busy' })), storeRescan: rescan } });
    const { result } = renderHook(() => useStandaloneStorageStatus());
    await waitFor(() => expect(result.current?.status?.mode).toBe('locked'));
    await act(async () => { await result.current?.retry(); });
    expect(rescan).toHaveBeenCalledTimes(1);
    expect(result.current?.status?.mode).toBe('encrypted');
  });
});
