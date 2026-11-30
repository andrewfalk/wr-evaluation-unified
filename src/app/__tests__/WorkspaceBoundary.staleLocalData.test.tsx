// @vitest-environment jsdom
//
// 낡은 탭의 반응(게이트 D P2-98c, 계획 규칙 7) — 실제 AuthProvider + WorkspaceBoundary(낡은 탭 훅)에 최소 App을 끼운다.
// 같은 브라우저의 다른 탭 = 세대 키를 바꾸고(그 탭의 삭제가 확정된 상태) 방송·storage 이벤트를 보내는 것으로 흉내 낸다.
// 새로고침은 setReloadImplementation으로 바꿔 끼운다(jsdom에는 location.reload가 없다). StrictMode.
import { StrictMode, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';

await vi.hoisted(async () => (await import('../../testing/fakeBroadcastChannel.js')).installFakeBroadcastChannel());

import { AuthProvider, useAuth } from '../../core/auth/AuthContext.jsx';
import { WorkspaceBoundary } from '../WorkspaceBoundary';
import { isUnloadGuardSuppressed, resetReloadForTests, setReloadImplementation } from '../../platform/reload';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { initLocalDataEpoch, resetLocalDataEpochForTests } from '../../core/storage/localDataEpoch';
import { LOCAL_DATA_STALE_MESSAGE, blockLocalDataWrites, resetLocalDataGateForTests } from '../../core/storage/localDataGate';
import { saveAutoSave } from '../../core/utils/storage';
import { createFetchRouter } from '../../testing/fetchRouter';

const SRV = 'https://srv.test';

interface AuthApi {
  isAuthenticated: boolean;
  session: { user?: { id?: string } } | null;
  login: (response: object, apiBaseUrl: string) => unknown;
  logout: () => Promise<boolean>;
  discardWorkspace: () => void;
  resetToLocalSession: () => void;
  getWorkspaceOwner: () => string | null;
}

const harness: Partial<AuthApi> = {};
const save = saveAutoSave as unknown as (patients: unknown[]) => Promise<void>;

function TestApp() {
  const auth = useAuth() as unknown as AuthApi;
  useEffect(() => { Object.assign(harness, auth); });
  return <p>{auth.isAuthenticated ? `로그인됨:${auth.session?.user?.id}` : '로컬 화면'}</p>;
}

type Signal = 'channel' | 'storage' | 'visible' | 'pageshow' | 'none';

let reload: ReturnType<typeof vi.fn>;
let writes: string[];
const originalSetItem = Storage.prototype.setItem;

function otherTabClears({ id = 'e-new', signal = 'channel' as Signal } = {}) {
  // 다른 탭의 삭제가 세대 키를 쓴 상태 — 이 탭(jsdom 한 창)에는 storage 이벤트가 저절로 오지 않으므로 신호를 따로 보낸다.
  originalSetItem.call(localStorage, STORAGE_KEYS.localDataEpoch, JSON.stringify({ id, clearedAt: Date.now() }));
  if (signal === 'channel') new BroadcastChannel('wr-local-data').postMessage({ type: 'LOCAL_DATA_CLEARED' });
  if (signal === 'storage') window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.localDataEpoch }));
  if (signal === 'visible') document.dispatchEvent(new Event('visibilitychange'));
  if (signal === 'pageshow') window.dispatchEvent(new Event('pageshow'));
}

const tick = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

function mount() {
  render(<StrictMode><AuthProvider><WorkspaceBoundary App={TestApp} /></AuthProvider></StrictMode>);
}

async function loginAsOwner() {
  originalSetItem.call(localStorage, STORAGE_KEYS.settings, JSON.stringify({ integrationMode: 'intranet', apiBaseUrl: SRV }));
  const router = createFetchRouter({ 'POST /api/auth/logout': () => ({ body: { ok: true } }) });
  globalThis.fetch = router.fetch as typeof fetch;
  initLocalDataEpoch();
  mount();
  await waitFor(() => expect(harness.login).toBeTypeOf('function'));
  act(() => {
    harness.login?.({ user: { id: 'u-a', organizationId: 'org-1' }, accessToken: 'tok-a', accessExpiresAt: '2099-01-01T00:00:00.000Z' }, SRV);
  });
  await screen.findByText('로그인됨:u-a');
  expect(harness.getWorkspaceOwner?.()).not.toBeNull();
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  for (const key of Object.keys(harness)) delete harness[key as keyof AuthApi];
  resetLocalDataEpochForTests();
  resetLocalDataGateForTests();
  resetReloadForTests();
  reload = vi.fn();
  setReloadImplementation(reload);
  writes = [];
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(this: Storage, key: string, value: string) {
    writes.push(key);
    return originalSetItem.call(this, key, value);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetReloadForTests();
  resetLocalDataEpochForTests();
  resetLocalDataGateForTests();
  localStorage.clear();
  sessionStorage.clear();
});

describe('로컬 탭(주인 없음·인트라넷 세션 아님)', () => {
  it.each<Signal>(['channel', 'storage', 'visible', 'pageshow'])('다른 탭이 삭제하면(%s) 스스로 새로고침한다 — 미저장 초안 경고는 건너뛴다', async (signal) => {
    initLocalDataEpoch();
    mount();
    await screen.findByText('로컬 화면');
    await tick();
    expect(reload).not.toHaveBeenCalled();
    expect(isUnloadGuardSuppressed()).toBe(false);
    otherTabClears({ signal });
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(isUnloadGuardSuppressed()).toBe(true);
  });

  it('신호가 여러 번 와도 새로고침은 한 번만 부른다', async () => {
    initLocalDataEpoch();
    mount();
    await screen.findByText('로컬 화면');
    otherTabClears({ signal: 'channel' });
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.localDataEpoch }));
    window.dispatchEvent(new Event('pageshow'));
    await tick();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('다른 키의 storage 이벤트로는 판정이 바뀌지 않는다(세대가 같으면 새로고침하지 않는다)', async () => {
    initLocalDataEpoch();
    mount();
    await screen.findByText('로컬 화면');
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.autoSave }));
    new BroadcastChannel('wr-local-data').postMessage({ type: 'LOCAL_DATA_CLEARED' }); // 세대는 그대로 — 메시지는 믿지 않는다
    await tick();
    expect(reload).not.toHaveBeenCalled();
  });

  it('부팅 세대를 잡은 뒤 구독 전에 삭제와 신호가 모두 지나갔으면, 마운트 직후(첫 화면 전) 새로고침하고 그 전에 관리 키를 쓰지 않는다', async () => {
    initLocalDataEpoch(); // main.jsx — 첫 렌더 전
    otherTabClears({ signal: 'channel' }); // 아무도 듣지 않는 사이 지나간 신호
    await new Promise((r) => setTimeout(r, 20));
    writes.length = 0;
    mount();
    expect(reload).toHaveBeenCalledTimes(1); // render()는 layout effect까지 동기로 끝낸다
    const managed = new Set<string>([STORAGE_KEYS.autoSave, STORAGE_KEYS.savedItems, STORAGE_KEYS.settings, STORAGE_KEYS.customPresets]);
    expect(writes.filter((k) => managed.has(k))).toEqual([]);
  });

  it('통로가 쓰기를 거부하면(신호를 놓친 경우) 그것으로 알고 새로고침한다', async () => {
    initLocalDataEpoch();
    mount();
    await screen.findByText('로컬 화면');
    otherTabClears({ signal: 'none' });
    await expect(save([{ id: 'p' }])).rejects.toThrow(LOCAL_DATA_STALE_MESSAGE);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it('이 탭이 삭제 절차 중이면(쓰기 차단) 반응하지 않는다 — 삭제 절차가 안내 뒤 새로고침한다', async () => {
    initLocalDataEpoch();
    mount();
    await screen.findByText('로컬 화면');
    blockLocalDataWrites();
    otherTabClears();
    await expect(save([{ id: 'p' }])).rejects.toThrow(LOCAL_DATA_STALE_MESSAGE);
    await tick();
    expect(reload).not.toHaveBeenCalled();
  });

  it('짧은 시간에 3번을 넘으면 자동 새로고침을 멈추고 새로고침 버튼이 있는 안내를 띄운다', async () => {
    sessionStorage.setItem(STORAGE_KEYS.localDataReloadCount, JSON.stringify({ count: 3, since: Date.now() }));
    initLocalDataEpoch();
    mount();
    await screen.findByText('로컬 화면');
    otherTabClears();
    const dialog = await screen.findByRole('alertdialog', { name: '새로고침 필요' });
    expect(reload).not.toHaveBeenCalled();
    expect(dialog.textContent).toContain(LOCAL_DATA_STALE_MESSAGE);
    act(() => { screen.getByRole('button', { name: '새로고침' }).click(); });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(isUnloadGuardSuppressed()).toBe(true);
  });

  it('횟수는 이 탭(sessionStorage)에 남는다 — 새로고침할 때마다 하나씩, 시간이 지나면 다시 1부터', async () => {
    initLocalDataEpoch();
    mount();
    await screen.findByText('로컬 화면');
    otherTabClears();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(JSON.parse(sessionStorage.getItem(STORAGE_KEYS.localDataReloadCount) as string)).toMatchObject({ count: 1 });
  });
});

describe('주인이 있는 탭(인트라넷 세션)', () => {
  it('다른 탭이 삭제해도 새로고침하지 않고 로컬 쓰기만 거부된다 → 로그아웃으로 로컬 문맥이 되는 순간 새로고침한다', async () => {
    await loginAsOwner();
    otherTabClears();
    await tick();
    expect(reload).not.toHaveBeenCalled();
    await expect(save([{ id: 'p' }])).rejects.toThrow(LOCAL_DATA_STALE_MESSAGE);
    await tick();
    expect(reload).not.toHaveBeenCalled();
    expect(localStorage.getItem(STORAGE_KEYS.autoSave)).toBeNull();
    await act(async () => { await harness.logout?.(); });
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it('강제 로그아웃(세션만 로컬, 주인 유지)은 새로고침하지 않고, 그 뒤 작업 공간을 폐기하면 새로고침한다', async () => {
    await loginAsOwner();
    otherTabClears();
    await tick();
    act(() => { harness.resetToLocalSession?.(); }); // 강제 로그아웃·다른 탭의 로그아웃 방송과 같은 경로(T3)
    await screen.findByText('로컬 화면');
    await tick();
    expect(harness.getWorkspaceOwner?.()).not.toBeNull();
    expect(reload).not.toHaveBeenCalled();
    act(() => { harness.discardWorkspace?.(); });
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });
});
