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

  it('셸이 잠김을 밀어 주면 그때 잠김 화면으로 바꾼다', async () => {
    const stub = makeBridgeStub('standalone', { surface: 'current', overrides: { storeGetStatus: () => Promise.resolve(status('encrypted')) } });
    win.electron = stub;
    mount();
    await screen.findByText(/작업 화면/);
    act(() => { stub.__emit('onStoreStatusChanged', status('locked', { lockedReason: 'switch_incomplete' })); });
    expect(screen.getByText(lockReasonText('switch_incomplete'))).toBeTruthy();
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
