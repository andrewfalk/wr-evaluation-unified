// @vitest-environment jsdom
//
// 독립형 저장소 상태의 게이트(REFACTORING_ROADMAP Phase 3 P3-24a — 구간 B 계획 9절): 실제 AuthProvider + WorkspaceBoundary에
// 최소 App을 끼운다. 잠겼으면 작업 화면 대신 잠김 화면 · [다시 시도]는 다시 검사 · 브리지가 없거나 옛 셸이면 그대로(웹 안전 근거).
// 설정 저장이 셸에서 거부되면 화면의 설정을 저장된 값으로 되돌리고 알린다(5절). StrictMode.
import { StrictMode, useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AuthProvider } from '../../core/auth/AuthContext.jsx';
import { WorkspaceBoundary } from '../WorkspaceBoundary';
import type { WorkspaceAppProps } from '../WorkspaceBoundary';
import { makeBridgeStub } from '../../testing/bridgeStub';
import { lockReasonText } from '../StandaloneLockScreen';
import { standaloneStorageNotices } from '../StandaloneStorageContext';

type Win = { electron?: unknown };
const win = window as unknown as Win;
afterEach(() => { cleanup(); delete win.electron; localStorage.clear(); });

const status = (mode: string, extra: object = {}) => ({ mode, lockedReason: null, unresolved: [], writable: { gate: 'open', reloadPending: false }, ...extra });

const harness: { props?: WorkspaceAppProps } = {};
function TestApp(props: WorkspaceAppProps) {
  useEffect(() => { harness.props = props; });
  return <p>작업 화면 · 글자 크기 {String(props.settings.fontSize)}</p>;
}
const mount = () => render(<StrictMode><AuthProvider><WorkspaceBoundary App={TestApp} /></AuthProvider></StrictMode>);

describe('WorkspaceBoundary — 독립형 저장소 상태', () => {
  it('잠겼으면 작업 화면 대신 잠김 화면(사유별 안내) — 다시 시도하면 다시 검사하고 열리면 작업 화면', async () => {
    const rescan = vi.fn(() => Promise.resolve(status('encrypted')));
    win.electron = makeBridgeStub('standalone', {
      surface: 'current',
      overrides: { storeGetStatus: () => Promise.resolve(status('locked', { lockedReason: 'key_not_ready' })), storeRescan: rescan },
    });
    mount();
    expect(await screen.findByRole('alertdialog', { name: '저장소 잠김' })).toBeTruthy();
    expect(screen.getByText(lockReasonText('key_not_ready'))).toBeTruthy();
    expect(screen.queryByText(/작업 화면/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    await waitFor(() => expect(screen.getByText(/작업 화면/)).toBeTruthy());
    expect(rescan).toHaveBeenCalledTimes(1);
  });

  it('잠김 화면은 셸이 알려 준 푸는 동작만 보이고, 고르면 셸에 맡긴다(P3-24c-3) — 되지 않으면 안내, 취소는 알리지 않는다', async () => {
    const resolve = vi.fn((req: { action: string }) => Promise.resolve(req.action === 'detach' ? { ok: false, reason: 'user_canceled' } : { ok: false, reason: 'store_busy' }));
    win.electron = makeBridgeStub('standalone', {
      surface: 'current',
      overrides: {
        storeGetStatus: () => Promise.resolve(status('locked', {
          lockedReason: 'store_ambiguous', lockActions: ['retry', 'choose_generation', 'detach'],
          lockCandidates: [{ gen: 1, items: 3, lastWriteAt: null }, { gen: 2, items: 1, lastWriteAt: null }],
        })),
        storeResolve: resolve,
      },
    });
    mount();
    await screen.findByRole('alertdialog', { name: '저장소 잠김' });
    fireEvent.click(screen.getByRole('button', { name: '데이터 2번으로 열기 (항목 1개 · 마지막 저장 알 수 없음)' }));
    await waitFor(() => expect(resolve).toHaveBeenCalledWith({ action: 'choose_generation', gen: 2 }));
    expect(await screen.findByRole('status')).toHaveProperty('textContent', '다른 창이 저장소를 쓰고 있어 하지 못했습니다. 잠시 뒤 다시 해 주세요.');
    fireEvent.click(screen.getByRole('button', { name: '떼어 두고 새로 시작' }));
    await waitFor(() => expect(resolve).toHaveBeenCalledWith({ action: 'detach' }));
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });

  it('잠김 화면: 개발 실행 보호처럼 푸는 동작이 없으면 버튼이 없고, 옛 셸(정보 없음)이면 다시 시도만', async () => {
    win.electron = makeBridgeStub('standalone', { surface: 'current', overrides: { storeGetStatus: () => Promise.resolve(status('locked', { lockedReason: 'dev_default_userdata', lockActions: [] })) } });
    mount();
    await screen.findByRole('alertdialog', { name: '저장소 잠김' });
    expect(screen.queryAllByRole('button')).toEqual([]);
    cleanup();
    win.electron = makeBridgeStub('standalone', { surface: 'current', overrides: { storeGetStatus: () => Promise.resolve(status('locked', { lockedReason: 'store_busy' })) } });
    mount();
    await screen.findByRole('alertdialog', { name: '저장소 잠김' });
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['다시 시도']);
  });

  it('셸이 잠김을 밀어 주면 그때 잠김 화면으로 바꾼다', async () => {
    const stub = makeBridgeStub('standalone', { surface: 'current', overrides: { storeGetStatus: () => Promise.resolve(status('encrypted')) } });
    win.electron = stub;
    mount();
    await screen.findByText(/작업 화면/);
    act(() => { stub.__emit('onStoreStatusChanged', status('locked', { lockedReason: 'switch_incomplete' })); });
    expect(screen.getByText(lockReasonText('switch_incomplete'))).toBeTruthy();
  });

  it('세대가 바뀐 뒤 쓰기가 열리기 전에는 작업 화면을 띄우지 않는다 — [다시 불러오기]는 같은 맞추기를 다시, 열리면 작업 화면(P3-27b)', async () => {
    const storeSettingsResynced = vi.fn(() => Promise.resolve({ ok: false, reason: 'locked' }));
    const stub = makeBridgeStub('standalone', { surface: 'current', overrides: {
      storeGetStatus: () => Promise.resolve(status('encrypted', { pendingSettingsResync: true })), storeSettingsResynced,
    } });
    win.electron = stub;
    mount();
    expect(await screen.findByText(/설정을 맞추는 중/)).toBeTruthy();
    expect(screen.queryByText(/작업 화면/)).toBeNull();
    await waitFor(() => expect(storeSettingsResynced).toHaveBeenCalledTimes(1));
    // 맞췄지만 셸이 다시 불러오기를 아직 못 봄(쓰기 닫힘) — 여전히 작업 화면 없음
    act(() => { stub.__emit('onStoreStatusChanged', status('encrypted', { pendingSettingsResync: false, writable: { gate: 'closed', reloadPending: false } })); });
    expect(screen.getByText(/설정을 맞추는 중/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    await waitFor(() => expect(storeSettingsResynced).toHaveBeenCalledTimes(2));
    act(() => { stub.__emit('onStoreStatusChanged', status('encrypted')); });
    expect(await screen.findByText(/작업 화면/)).toBeTruthy();
  });

  it('옛 셸(상태 키 없음)·웹(브리지 없음)이면 그대로 작업 화면', async () => {
    win.electron = makeBridgeStub('standalone');
    mount();
    expect(await screen.findByText(/작업 화면/)).toBeTruthy();
    cleanup();
    delete win.electron;
    mount();
    expect(await screen.findByText(/작업 화면/)).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('독립형 설정 저장이 거부되면(STORE_BLOCKED) 화면의 설정을 저장된 값으로 되돌리고 알린다', async () => {
    const alerts: string[] = [];
    win.electron = makeBridgeStub('standalone', {
      surface: 'current',
      overrides: {
        storeGetStatus: () => Promise.resolve(status('encrypted')),
        fsSaveSettings: () => Promise.reject(new Error("Error invoking remote method 'fs-save-settings': Error: STORE_BLOCKED:unresolved")),
        showAlert: (msg: string) => { alerts.push(msg); return Promise.resolve(); },
      },
    });
    mount();
    await screen.findByText(/작업 화면/);
    const before = harness.props!.settings;
    act(() => { harness.props!.handleSaveSettings({ ...before, fontSize: 'xlarge' }); });
    await waitFor(() => expect(alerts).toHaveLength(1));
    expect(alerts[0]).toMatch(/설정을 이전 값으로 되돌렸습니다/);
    await waitFor(() => expect(harness.props!.settings.fontSize).toBe(before.fontSize));
  });
});

describe('WorkspaceBoundary — 검토 회귀(P3-24a)', () => {
  it('연달아 저장한 설정이 차례로 거부되면 마지막으로 저장된 값으로 되돌린다(저장된 적 없는 중간 값으로 가지 않는다)', async () => {
    const alerts: string[] = [];
    win.electron = makeBridgeStub('standalone', {
      surface: 'current',
      overrides: {
        storeGetStatus: () => Promise.resolve(status('encrypted')),
        fsSaveSettings: () => Promise.reject(new Error('STORE_BLOCKED:locked')),
        showAlert: (msg: string) => { alerts.push(msg); return Promise.resolve(); },
      },
    });
    mount();
    await screen.findByText(/작업 화면/);
    const s0 = harness.props!.settings;
    act(() => {
      harness.props!.handleSaveSettings({ ...s0, fontSize: 'large' }); // S1
      harness.props!.handleSaveSettings({ ...s0, fontSize: 'xlarge' }); // S2
    });
    await waitFor(() => expect(alerts).toHaveLength(2));
    await waitFor(() => expect(harness.props!.settings.fontSize).toBe(s0.fontSize));
  });

  it('독립형 설정 저장은 요청 순서대로 하나씩 — 앞 저장이 끝나기 전 뒤 저장이 실패해도 화면은 실제로 저장된 앞 값이다', async () => {
    const alerts: string[] = [];
    const saved: unknown[] = [];
    let finishFirst: () => void = () => {};
    let calls = 0;
    win.electron = makeBridgeStub('standalone', {
      surface: 'current',
      overrides: {
        storeGetStatus: () => Promise.resolve(status('encrypted')),
        fsSaveSettings: (s: unknown) => {
          calls += 1;
          if (calls === 1) return new Promise<void>((r) => { finishFirst = () => { saved.push(s); r(); }; });
          return Promise.reject(new Error('STORE_BLOCKED:write_gate'));
        },
        showAlert: (msg: string) => { alerts.push(msg); return Promise.resolve(); },
      },
    });
    mount();
    await screen.findByText(/작업 화면/);
    const s0 = harness.props!.settings;
    act(() => {
      harness.props!.handleSaveSettings({ ...s0, fontSize: 'large' }); // S1 — 저장이 늦게 끝난다
      harness.props!.handleSaveSettings({ ...s0, fontSize: 'xlarge' }); // S2 — 실패한다
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(calls).toBe(1); // S2는 S1이 끝나기 전에 시작하지 않는다
    await act(async () => { finishFirst(); await new Promise((r) => setTimeout(r, 20)); });
    await waitFor(() => expect(alerts).toHaveLength(1));
    expect(calls).toBe(2);
    expect(harness.props!.settings.fontSize).toBe('large');
  });

  it('같은 설정 객체를 두 번 저장해 첫 저장이 실패하고 두 번째가 성공하면 화면은 그 설정이다(앞 실패가 뒤 요청을 되돌리지 않는다)', async () => {
    const alerts: string[] = [];
    let calls = 0;
    win.electron = makeBridgeStub('standalone', {
      surface: 'current',
      overrides: {
        storeGetStatus: () => Promise.resolve(status('encrypted')),
        fsSaveSettings: () => { calls += 1; return calls === 1 ? Promise.reject(new Error('STORE_BLOCKED:write_gate')) : Promise.resolve(); },
        showAlert: (msg: string) => { alerts.push(msg); return Promise.resolve(); },
      },
    });
    mount();
    await screen.findByText(/작업 화면/);
    const s1 = { ...harness.props!.settings, fontSize: 'large' };
    act(() => {
      harness.props!.handleSaveSettings(s1);
      harness.props!.handleSaveSettings(s1);
    });
    await waitFor(() => expect(calls).toBe(2));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(alerts).toHaveLength(1);
    // 되돌리지 않았다 — "되돌렸습니다"라고 알리지 않는다(P3-24b)
    expect(alerts[0]).toMatch(/앞서 바꾼 설정 하나를 저장하지 못했습니다/);
    expect(alerts[0]).not.toMatch(/되돌렸습니다/);
    expect(harness.props!.settings.fontSize).toBe('large');
  });

  it('저장소가 잠겨 설정 읽기가 거부되면 이 화면의 설정으로 두고 오류를 밖으로 던지지 않는다(설정 읽기 게이트)', async () => {
    win.electron = makeBridgeStub('standalone', {
      surface: 'current',
      overrides: {
        storeGetStatus: () => Promise.resolve(status('encrypted')),
        fsLoadSettings: () => Promise.reject(new Error("Error invoking remote method 'fs-load-settings': Error: STORE_BLOCKED:locked")),
      },
    });
    mount();
    expect(await screen.findByText(/작업 화면/)).toBeTruthy();
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); }); // 처리되지 않은 거부가 있으면 시험이 실패한다
  });

  it('첫 상태를 받기 전에는 작업 화면을 띄우지 않는다 — 늦게 온 잠김이면 작업 화면이 한 번도 뜨지 않는다', async () => {
    let answer: (v: unknown) => void = () => {};
    win.electron = makeBridgeStub('standalone', { surface: 'current', overrides: { storeGetStatus: () => new Promise((r) => { answer = r; }) } });
    harness.props = undefined;
    mount();
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(screen.queryByText(/작업 화면/)).toBeNull();
    await act(async () => { answer(status('locked', { lockedReason: 'store_busy' })); await Promise.resolve(); });
    expect(await screen.findByText(lockReasonText('store_busy'))).toBeTruthy();
    expect(harness.props).toBeUndefined(); // App이 마운트된 적이 없다
  });

  it('상태를 묻지 못하면 지금처럼 작업 화면을 연다', async () => {
    win.electron = makeBridgeStub('standalone', { surface: 'current', overrides: { storeGetStatus: () => Promise.reject(new Error('EIO')) } });
    mount();
    expect(await screen.findByText(/작업 화면/)).toBeTruthy();
  });
});

describe('머리글 아래 상시 띠의 문구', () => {
  it('평문 유지 PC · 미해결이 있을 때만 — 옛 방식·잠김·모름이면 없음', () => {
    expect(standaloneStorageNotices(null)).toEqual([]);
    expect(standaloneStorageNotices(status('legacy') as never)).toEqual([]);
    expect(standaloneStorageNotices(status('locked', { unresolved: [{ kind: 'saved', id: 'a', reason: 'x' }] }) as never)).toEqual([]);
    expect(standaloneStorageNotices(status('encrypted') as never)).toEqual([]);
    expect(standaloneStorageNotices(status('plain') as never)).toHaveLength(1);
    expect(standaloneStorageNotices(status('encrypted', { unresolved: [{ kind: 'saved', id: 'a', reason: 'x' }, { kind: 'index', id: null, reason: 'y' }] }) as never))
      .toEqual(['확인이 필요한 저장 항목이 2개 있습니다. 그 항목은 확인 전까지 저장하지 않습니다.']);
  });
});
