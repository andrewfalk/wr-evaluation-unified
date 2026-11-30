// @vitest-environment jsdom
//
// 낡은 탭의 작업 공간 저장·복원(게이트 D P2-98c, 계획 규칙 4·8) — 실제 workspaceRepository·storage.js·통로에 확인창만 흉내 낸다.
// "다른 탭의 삭제" = 세대 키를 바꾼다(그 탭의 삭제가 확정된 상태). 확인창이 떠 있는 사이에 바꿔 확인창 뒤 재확인을 본다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode, useState } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';

vi.mock('../../../platform/dialogs', () => ({
  showAlert: vi.fn(async () => {}),
  showConfirm: vi.fn(async () => true),
}));

// 인트라넷 문맥에서 서버가 아직 지원하지 않는 경우(로컬 폴백) — 원격 목록 조회만 404로.
vi.mock('../../services/intranetWorkspaceRepository', async (importOriginal) => {
  const actual = await importOriginal<object>();
  return { ...actual, loadRemoteWorkspaces: vi.fn(() => Promise.reject(Object.assign(new Error('없음'), { status: 404 }))) };
});

import { showAlert, showConfirm } from '../../../platform/dialogs';
import { useWorkspacePersistence } from '../useWorkspacePersistence.js';
import { STORAGE_KEYS } from '../../storage/keys';
import { initLocalDataEpoch, resetLocalDataEpochForTests } from '../../storage/localDataEpoch';
import { LOCAL_DATA_STALE_MESSAGE, resetLocalDataGateForTests } from '../../storage/localDataGate';
import goldenPatients from '../../fixtures/goldenPatients.json';
import { installFakeLocks, uninstallFakeLocks } from '../../../testing/fakeLocks';
import { loadSavedWorkspaces } from '../../services/workspaceRepository';
import { resetReloadForTests, setReloadImplementation } from '../../../platform/reload';

type Item = { id: string; name: string; patients: unknown[] };
interface Api {
  patients: unknown[];
  setPatientsCalls: number;
  persistence: {
    setSaveName: (name: string) => void;
    handleSave: () => Promise<void>;
    handleOverwriteSave: (item: Item) => Promise<void>;
    handleLoad: (item: Item, mode?: string) => Promise<void>;
    handleDelete: (id: string) => Promise<void>;
    setSavedItems: (items: Item[]) => void;
  };
}

const usePersistence = useWorkspacePersistence as unknown as (args: object) => Api['persistence'];
const alertMock = showAlert as unknown as ReturnType<typeof vi.fn>;
const confirmMock = showConfirm as unknown as ReturnType<typeof vi.fn>;
const AUTO = STORAGE_KEYS.autoSave;
const SAVED = STORAGE_KEYS.savedItems;
const P1 = goldenPatients[1];
const P2 = goldenPatients[2];

function otherTabClears(id = 'e-new') {
  localStorage.setItem(STORAGE_KEYS.localDataEpoch, JSON.stringify({ id, clearedAt: Date.now() }));
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const INTRANET = {
  session: { mode: 'intranet', apiBaseUrl: 'https://srv.test', user: { id: 'u-a' } },
  settings: { integrationMode: 'intranet', apiBaseUrl: 'https://srv.test', autoSaveInterval: 0 },
  serverConfig: { localFallbackAllowed: true },
};

interface Props { session: object; settings: object; serverConfig: object }

function render({ autoSaveInterval = 0, initialPatients = [] as unknown[], context = null as Props | null } = {}) {
  let calls = 0;
  const initialProps: Props = context ?? { session: { mode: 'local' }, settings: { autoSaveInterval }, serverConfig: {} };
  const view = renderHook(({ session, settings, serverConfig }: Props) => {
    const [patients, setPatientsState] = useState<unknown[]>(initialPatients);
    const setPatients = (tx: unknown) => { calls += 1; setPatientsState(tx as never); };
    const persistence = usePersistence({
      patients, setPatients,
      session, settings, serverConfig,
      setActiveId: vi.fn(), setCurrentStepIndex: vi.fn(), setIntakeShared: vi.fn(), setShowHome: vi.fn(),
      setShowSaveModal: vi.fn(), setShowLoadModal: vi.fn(),
      disabled: false,
      dirtyAssessmentPatientId: null, onBlockedByUnsavedDraft: vi.fn(),
    });
    return { patients, persistence };
  }, { wrapper: StrictMode, initialProps });
  return { view, setPatientsCalls: () => calls };
}

// 확인창 뒤 재확인의 기다림(개정 2, 0.2초)이 지나도록 기다린다.
const passRecheckDelay = () => act(async () => { await new Promise((r) => { setTimeout(r, 300); }); });

// 실제 Chromium에서 본 것의 흉내 — 확인창에 멈춰 있던 탭은 돌아온 직후 세대 키를 몇 번 옛 값(null)으로 읽는다.
function staleEpochReads(count: number) {
  const original = Storage.prototype.getItem;
  let left = count;
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function getItem(this: globalThis.Storage, key: string) {
    if (key === STORAGE_KEYS.localDataEpoch && left > 0) { left -= 1; return null; }
    return original.call(this, key);
  });
}

async function flush(rounds = 10) {
  for (let i = 0; i < rounds; i += 1) await act(async () => { await Promise.resolve(); });
}

const alertTexts = () => alertMock.mock.calls.map((c) => String(c[0]));

beforeEach(() => {
  vi.clearAllMocks();
  confirmMock.mockImplementation(async () => true);
  localStorage.clear();
  resetLocalDataEpochForTests();
  resetLocalDataGateForTests();
  initLocalDataEpoch();
});
afterEach(() => {
  cleanup();
  uninstallFakeLocks();
  resetLocalDataEpochForTests();
  resetLocalDataGateForTests();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('확인창 뒤 재확인(규칙 4)', () => {
  it.each([true, false])('자동저장 복원: 확인창에 머무는 사이 다른 탭이 삭제하면 수락(%s)·거절 모두 화면에 올리지도 저장본을 지우지도 않는다', async (accept) => {
    localStorage.setItem(AUTO, JSON.stringify({ savedAt: '2026-11-01T00:00:00.000Z', patients: [P1], epoch: 'genesis' }));
    const answer = deferred<boolean>();
    confirmMock.mockImplementation(() => answer.promise);
    const { setPatientsCalls } = render();
    await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(1));
    otherTabClears();
    // 다른 탭이 삭제 뒤에 쓴 새 자동저장 — 거절이 이것을 지우면 안 된다(검토 4번)
    const fresh = JSON.stringify({ savedAt: '2026-11-30T00:00:00.000Z', patients: [P2], epoch: 'e-new' });
    localStorage.setItem(AUTO, fresh);
    const before = setPatientsCalls();
    await act(async () => { answer.resolve(accept); });
    await flush();
    await passRecheckDelay();
    expect(setPatientsCalls()).toBe(before);
    expect(localStorage.getItem(AUTO)).toBe(fresh);
  });

  it('재확인이 잠금을 기다리는 사이 복원이 끝나면(인트라넷으로 전환) 올리지도 지우지도 않는다', async () => {
    const stored = JSON.stringify({ savedAt: '2026-11-01T00:00:00.000Z', patients: [P1], epoch: 'genesis' });
    localStorage.setItem(AUTO, stored);
    const answer = deferred<boolean>();
    confirmMock.mockImplementation(() => answer.promise);
    const { view, setPatientsCalls } = render();
    await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(1));
    const locks = installFakeLocks();
    const release = await locks.hold('exclusive'); // 재확인(공유 잠금)이 기다리게
    await act(async () => { answer.resolve(true); });
    await flush();
    expect(locks.waitingCount()).toBe(1);
    view.rerender(INTRANET); // 자동저장 문맥을 벗어난다 — 진행 중이던 복원을 끝낸다
    const before = setPatientsCalls();
    release();
    await flush();
    await passRecheckDelay();
    expect(setPatientsCalls()).toBe(before);
    expect(localStorage.getItem(AUTO)).toBe(stored);
  });

  it('재확인의 기다림 사이 다른 탭의 삭제가 보이면 복원을 올리지 않는다(개정 2)', async () => {
    const stored = JSON.stringify({ savedAt: '2026-11-01T00:00:00.000Z', patients: [P1], epoch: 'genesis' });
    localStorage.setItem(AUTO, stored);
    const answer = deferred<boolean>();
    confirmMock.mockImplementation(() => answer.promise);
    const { setPatientsCalls } = render();
    await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(1));
    otherTabClears(); // 다른 탭의 삭제 — 이 탭은 확인창 직후 잠시 옛 값을 읽는다
    staleEpochReads(1);
    const before = setPatientsCalls();
    await act(async () => { answer.resolve(true); });
    await flush();
    await passRecheckDelay();
    expect(setPatientsCalls()).toBe(before);
    expect(localStorage.getItem(AUTO)).toBe(stored);
  });

  it.each(['복원', '불러오기'])('%s: 기다린 뒤에도 옛 값이 읽혀 화면에 올렸으면, 올린 직후 다시 보고 곧바로 새로고침한다(개정 2)', async (kind) => {
    const reload = vi.fn();
    setReloadImplementation(reload);
    try {
      if (kind === '복원') {
        localStorage.setItem(AUTO, JSON.stringify({ savedAt: '2026-11-01T00:00:00.000Z', patients: [P1], epoch: 'genesis' }));
        const answer = deferred<boolean>();
        confirmMock.mockImplementation(() => answer.promise);
        render();
        await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(1));
        otherTabClears();
        staleEpochReads(2); // 재확인의 두 번 읽기 모두 옛 값
        await act(async () => { answer.resolve(true); });
        await flush();
        await passRecheckDelay();
      } else {
        const { view } = render();
        await flush();
        otherTabClears();
        staleEpochReads(2);
        await act(async () => { await view.result.current.persistence.handleLoad({ id: 's1', name: '저장본', patients: [P1] }, 'overwrite'); });
      }
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      resetReloadForTests();
    }
  });

  it('같은 세대면 복원 수락이 예전처럼 목록을 올리고 저장본을 지운다', async () => {
    localStorage.setItem(AUTO, JSON.stringify({ savedAt: '2026-11-01T00:00:00.000Z', patients: [P1], epoch: 'genesis' }));
    const { view } = render();
    await waitFor(() => expect(view.result.current.patients).toHaveLength(1));
    await waitFor(() => expect(localStorage.getItem(AUTO)).toBeNull());
  });

  it('불러오기(덮어쓰기): 확인창에 머무는 사이 다른 탭이 삭제하면 로컬 저장본을 화면에 올리지 않는다', async () => {
    const answer = deferred<boolean>();
    confirmMock.mockImplementation(() => answer.promise);
    const { view, setPatientsCalls } = render();
    await flush();
    const item: Item = { id: 's1', name: '저장본', patients: [P1] };
    const done = view.result.current.persistence.handleLoad(item, 'overwrite');
    await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(1));
    otherTabClears();
    const before = setPatientsCalls();
    await act(async () => { answer.resolve(true); await done; });
    expect(setPatientsCalls()).toBe(before);
  });

  it('불러오기(덮어쓰기): 인트라넷 문맥의 로컬 폴백 목록도 확인창 뒤에 다시 본다 · 서버 목록 항목은 예전처럼 올린다', async () => {
    localStorage.setItem(SAVED, JSON.stringify([{ id: 's1', name: '로컬', count: 1, savedAt: 'x', patients: [P1], epoch: 'genesis' }]));
    const [localItem] = await (loadSavedWorkspaces as unknown as (o: object) => Promise<Item[]>)(INTRANET);
    const answer = deferred<boolean>();
    confirmMock.mockImplementation(() => answer.promise);
    const { view, setPatientsCalls } = render({ context: INTRANET });
    await flush();
    const done = view.result.current.persistence.handleLoad(localItem, 'overwrite');
    await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(1));
    otherTabClears();
    const before = setPatientsCalls();
    await act(async () => { answer.resolve(true); await done; });
    expect(setPatientsCalls()).toBe(before);

    confirmMock.mockImplementation(async () => true);
    const serverItem: Item = { id: 'srv-1', name: '서버', patients: [P1] }; // 서버 목록에서 온 항목(표식 없음)
    await act(async () => { await view.result.current.persistence.handleLoad(serverItem, 'overwrite'); });
    expect(setPatientsCalls()).toBe(before + 1);
  });

  it('불러오기(추가): 인트라넷 문맥의 로컬 폴백 항목은 낡은 탭이면 올리지 않는다 · 같은 세대면 예전처럼 올린다', async () => {
    localStorage.setItem(SAVED, JSON.stringify([{ id: 's1', name: '로컬', count: 1, savedAt: 'x', patients: [P1], epoch: 'genesis' }]));
    const [localItem] = await (loadSavedWorkspaces as unknown as (o: object) => Promise<Item[]>)(INTRANET);
    const { view, setPatientsCalls } = render({ context: INTRANET });
    await flush();
    await act(async () => { await view.result.current.persistence.handleLoad(localItem, 'append'); });
    const afterFirst = setPatientsCalls();
    expect(view.result.current.patients).toHaveLength(1);
    otherTabClears();
    await act(async () => { await view.result.current.persistence.handleLoad(localItem, 'append'); });
    expect(setPatientsCalls()).toBe(afterFirst);
    expect(view.result.current.patients).toHaveLength(1);
  });

  it('덮어쓰기가 확인 뒤 기다리는 사이 추가 불러오기를 하면 나중 결과(추가)가 남는다', async () => {
    const { view } = render();
    await flush();
    const overwrite = view.result.current.persistence.handleLoad({ id: 'a', name: 'A', patients: [P1] }, 'overwrite');
    await act(async () => { await Promise.resolve(); await Promise.resolve(); }); // 확인창 통과 — 재확인의 기다림 중
    await act(async () => { await view.result.current.persistence.handleLoad({ id: 'b', name: 'B', patients: [P2] }, 'append'); });
    await act(async () => { await overwrite; });
    const names = (view.result.current.patients as { data: { shared: { name: string } } }[]).map((p) => p.data.shared.name);
    expect(names).toEqual([P2.data.shared.name]);
  });

  it('자동저장 복원이 확인 뒤 기다리는 사이 추가 불러오기를 하면 나중 결과(추가)가 남고 저장본은 지우지 않는다', async () => {
    const stored = JSON.stringify({ savedAt: '2026-11-01T00:00:00.000Z', patients: [P1], epoch: 'genesis' });
    localStorage.setItem(AUTO, stored);
    const answer = deferred<boolean>();
    confirmMock.mockImplementation(() => answer.promise);
    const { view } = render();
    await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(1));
    confirmMock.mockImplementation(async () => true);
    await act(async () => { answer.resolve(true); await Promise.resolve(); await Promise.resolve(); }); // 복원 수락 — 재확인의 기다림 중
    await act(async () => { await view.result.current.persistence.handleLoad({ id: 'b', name: 'B', patients: [P2] }, 'append'); });
    await passRecheckDelay();
    const names = (view.result.current.patients as { data: { shared: { name: string } } }[]).map((p) => p.data.shared.name);
    expect(names).toEqual([P2.data.shared.name]);
    expect(localStorage.getItem(AUTO)).toBe(stored);
  });

  it('덮어쓰기가 확인 뒤 기다리는 사이 미저장 초안이 생기면 올리지 않고 초안 경고를 띄운다', async () => {
    const onBlocked = vi.fn();
    let calls = 0;
    const view = renderHook(({ dirty }: { dirty: string | null }) => {
      const [patients, setPatientsState] = useState<unknown[]>([P2]);
      const setPatients = (tx: unknown) => { calls += 1; setPatientsState(tx as never); };
      const persistence = usePersistence({
        patients, setPatients,
        session: { mode: 'local' }, settings: { autoSaveInterval: 0 }, serverConfig: {},
        setActiveId: vi.fn(), setCurrentStepIndex: vi.fn(), setIntakeShared: vi.fn(), setShowHome: vi.fn(),
        setShowSaveModal: vi.fn(), setShowLoadModal: vi.fn(),
        disabled: false,
        dirtyAssessmentPatientId: dirty, onBlockedByUnsavedDraft: onBlocked,
      });
      return { patients, persistence };
    }, { wrapper: StrictMode, initialProps: { dirty: null as string | null } });
    await flush();
    const before = calls;
    const load = view.result.current.persistence.handleLoad({ id: 'a', name: 'A', patients: [P1] }, 'overwrite');
    await act(async () => { await Promise.resolve(); await Promise.resolve(); }); // 확인창 통과 — 재확인의 기다림 중
    view.rerender({ dirty: 'p2' }); // 그사이 종합소견 편집 시작
    await act(async () => { await load; });
    expect(calls).toBe(before);
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });

  it('불러오기(덮어쓰기): 같은 세대면 예전처럼 올린다', async () => {
    const { view } = render();
    await flush();
    await act(async () => { await view.result.current.persistence.handleLoad({ id: 's1', name: '저장본', patients: [P1] }, 'overwrite'); });
    expect(view.result.current.patients).toHaveLength(1);
  });
});

describe('거부됐을 때 호출부(규칙 8)', () => {
  it('이름 붙여 저장·덮어쓰기: 낡은 탭이면 정해진 문구로 알리고 "저장됨"을 띄우지 않는다', async () => {
    const { view } = render({ initialPatients: [P1] });
    await flush();
    otherTabClears();
    act(() => { view.result.current.persistence.setSaveName('이름'); });
    await act(async () => { await view.result.current.persistence.handleSave(); });
    await act(async () => { await view.result.current.persistence.handleOverwriteSave({ id: 'x', name: '이름', patients: [] }); });
    expect(alertTexts()).toEqual([LOCAL_DATA_STALE_MESSAGE, LOCAL_DATA_STALE_MESSAGE]);
    expect(localStorage.getItem(SAVED)).toBeNull();
  });

  it('저장본 삭제: 낡은 탭이면 정해진 문구로 알리고 목록을 다시 쓰지 않는다', async () => {
    const stored = JSON.stringify([{ id: 'a', name: 'A', count: 1, savedAt: 'x', patients: [P1], epoch: 'genesis' }]);
    localStorage.setItem(SAVED, stored);
    const { view } = render();
    await flush();
    act(() => { view.result.current.persistence.setSavedItems([{ id: 'a', name: 'A', patients: [P1] }]); });
    otherTabClears();
    await act(async () => { await view.result.current.persistence.handleDelete('a'); });
    expect(alertTexts()).toEqual([LOCAL_DATA_STALE_MESSAGE]);
    expect(localStorage.getItem(SAVED)).toBe(stored);
  });

  it('자동저장 타이머: 낡은 탭이면 조용히 건너뛴다(쓰지 않고 경고 로그도 없다)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    otherTabClears();
    render({ autoSaveInterval: 0.01, initialPatients: [P1] });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(localStorage.getItem(AUTO)).toBeNull();
    expect(warn.mock.calls.filter((c) => c[0] === '[autosave-save]')).toEqual([]);
    expect(alertMock).not.toHaveBeenCalled();
  });

  it('자동저장 타이머: 같은 세대면 예전처럼 쓴다', async () => {
    render({ autoSaveInterval: 0.01, initialPatients: [P1] });
    await waitFor(() => expect(localStorage.getItem(AUTO)).not.toBeNull());
  });
});

describe('이름 붙여 저장·덮어쓰기·저장본 삭제는 하나씩(겹친 저장이 앞선 저장본을 덮지 않는다)', () => {
  const storedNames = () => (JSON.parse(localStorage.getItem(SAVED) ?? '[]') as { name: string }[]).map((x) => x.name);

  async function startSaveWaitingForLock(name: string) {
    const locks = installFakeLocks();
    const release = await locks.hold('exclusive');
    const view = render({ initialPatients: [P1] });
    await flush();
    act(() => { view.view.result.current.persistence.setSaveName(name); });
    const first = view.view.result.current.persistence.handleSave();
    await waitFor(() => expect(locks.waitingCount()).toBe(1)); // 첫 저장의 쓰기가 잠금을 기다린다
    return { ...view, locks, release, first };
  }

  it('첫 저장이 잠금을 기다리는 동안 다른 이름으로 두 번째 저장을 시작해도 아무 일도 없고 첫 저장본이 남는다', async () => {
    const { view, release, first, locks } = await startSaveWaitingForLock('A');
    act(() => { view.result.current.persistence.setSaveName('B'); });
    await act(async () => { await view.result.current.persistence.handleSave(); });
    expect(locks.waitingCount()).toBe(1);
    release();
    await act(async () => { await first; });
    expect(storedNames()).toEqual(['A']);
    expect(alertTexts()).toEqual(['저장됨']);
  });

  it('덮어쓰기·저장본 삭제도 앞선 저장이 끝나기 전에는 시작하지 않는다(확인창도 띄우지 않는다)', async () => {
    const { view, release, first } = await startSaveWaitingForLock('A');
    await act(async () => {
      await view.result.current.persistence.handleOverwriteSave({ id: 'x', name: 'X', patients: [] });
      await view.result.current.persistence.handleDelete('x');
    });
    expect(confirmMock).not.toHaveBeenCalled();
    release();
    await act(async () => { await first; });
    expect(storedNames()).toEqual(['A']);
  });

  it('앞선 작업이 거부·오류로 끝나면 가드가 풀려 다음 저장이 된다', async () => {
    const { view } = render({ initialPatients: [P1] });
    await flush();
    otherTabClears();
    act(() => { view.result.current.persistence.setSaveName('A'); });
    await act(async () => { await view.result.current.persistence.handleSave(); }); // 거부(낡은 탭)
    localStorage.removeItem(STORAGE_KEYS.localDataEpoch); // 다시 부팅 세대와 같게
    await act(async () => { await view.result.current.persistence.handleSave(); });
    expect(storedNames()).toEqual(['A']);
    expect(alertTexts()).toEqual([LOCAL_DATA_STALE_MESSAGE, '저장됨']);
  });

  it('작업 자체가 던져도(알림 실패 등) 가드가 풀린다', async () => {
    const { view } = render({ initialPatients: [P1] });
    await flush();
    otherTabClears();
    alertMock.mockRejectedValueOnce(new Error('알림 실패'));
    act(() => { view.result.current.persistence.setSaveName('A'); });
    await act(async () => { await expect(view.result.current.persistence.handleSave()).rejects.toThrow('알림 실패'); });
    localStorage.removeItem(STORAGE_KEYS.localDataEpoch);
    await act(async () => { await view.result.current.persistence.handleSave(); });
    expect(storedNames()).toEqual(['A']);
  });
});
