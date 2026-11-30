// @vitest-environment jsdom
//
// 낡은 탭에서 통로가 거부했을 때 호출부가 하는 일(게이트 D P2-98c, 계획 규칙 8의 표) — 작업 공간 저장·복원(규칙 4 포함)은
// useWorkspacePersistence.staleLocalData.test.tsx, 낡은 탭의 새로고침은 WorkspaceBoundary.staleLocalData.test.tsx.
// "다른 탭의 삭제" = 세대 키를 바꾼다(그 탭의 삭제가 확정된 상태).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';

vi.mock('../../../platform/dialogs', () => ({
  showAlert: vi.fn(async () => {}),
  showConfirm: vi.fn(async () => true),
}));

vi.mock('../intranetWorkspaceRepository', async (importOriginal) => {
  const actual = await importOriginal<object>();
  const notImplemented = () => Promise.reject(Object.assign(new Error('서버가 아직 지원하지 않습니다'), { status: 404 }));
  return { ...actual, saveRemoteWorkspace: vi.fn(notImplemented), deleteRemoteWorkspace: vi.fn(notImplemented) };
});

import { showAlert } from '../../../platform/dialogs';
import { STORAGE_KEYS } from '../../storage/keys';
import { initLocalDataEpoch, resetLocalDataEpochForTests } from '../../storage/localDataEpoch';
import { LOCAL_DATA_STALE_MESSAGE, isLocalDataStaleError, resetLocalDataGateForTests } from '../../storage/localDataGate';
import { clearAutoSave, loadAutoSave, loadSavedItems } from '../../utils/storage';
import { deleteWorkspaceSnapshot, saveWorkspaceSnapshot } from '../workspaceRepository';
import { deleteCustomPreset, importPresetsFromJSON, saveCustomPreset } from '../presetRepository';
import { useLocalWorkBeforeLogin } from '../../../app/useLocalWorkBeforeLogin';
import { useAppSettings } from '../../hooks/useAppSettings';
import { usePresetManagement } from '../../hooks/usePresetManagement';
import { PresetsSection } from '../../components/PresetsSection';
import goldenPatients from '../../fixtures/goldenPatients.json';
import { installFakeLocks, uninstallFakeLocks } from '../../../testing/fakeLocks';

type AnyAsync = (...args: unknown[]) => Promise<unknown>;
const AUTO = STORAGE_KEYS.autoSave;
const SAVED = STORAGE_KEYS.savedItems;
const PRESETS = STORAGE_KEYS.customPresets;
const P1 = goldenPatients[1];
const alertMock = showAlert as unknown as ReturnType<typeof vi.fn>;
const LOCAL = { mode: 'local' };
const INTRANET = {
  session: { mode: 'intranet', apiBaseUrl: 'https://srv.test', user: { id: 'u-a' } },
  settings: { integrationMode: 'intranet', apiBaseUrl: 'https://srv.test' },
  serverConfig: { localFallbackAllowed: true },
};

function otherTabClears(id = 'e-new') {
  localStorage.setItem(STORAGE_KEYS.localDataEpoch, JSON.stringify({ id, clearedAt: Date.now() }));
}

// jsdom의 File에는 text()가 없다 — 가져오기가 읽는 만큼만 흉내 낸다.
const presetFile = () => ({ name: 'p.json', text: async () => JSON.stringify({ presets: [{ jobName: '가져옴', modules: {} }] }) });

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('거부되지 않았다');
}

beforeEach(() => {
  vi.clearAllMocks();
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
});

describe('조용히 건너뛴다', () => {
  it('자동저장 삭제(복원 거절·수락 뒤, 목록 초기화): 다른 탭의 새 자동저장을 지우지 않는다', async () => {
    otherTabClears();
    localStorage.setItem(AUTO, 'new-tab');
    await expect((clearAutoSave as AnyAsync)()).resolves.toBeUndefined();
    expect(localStorage.getItem(AUTO)).toBe('new-tab');
  });

  it('깨진 JSON 삭제: 낡은 탭이면 지우지 않고 예전처럼 빈 값을 돌려준다', async () => {
    otherTabClears();
    localStorage.setItem(AUTO, '{bad');
    localStorage.setItem(SAVED, '{bad');
    await expect((loadAutoSave as AnyAsync)()).resolves.toBeNull();
    await expect((loadSavedItems as AnyAsync)()).resolves.toEqual([]);
    expect(localStorage.getItem(AUTO)).toBe('{bad');
    expect(localStorage.getItem(SAVED)).toBe('{bad');
  });

  it('깨진 JSON 삭제: 같은 세대면 예전처럼 지운다', async () => {
    localStorage.setItem(AUTO, '{bad');
    await (loadAutoSave as AnyAsync)();
    expect(localStorage.getItem(AUTO)).toBeNull();
  });

  it('로그인 직전 보존: 건너뛰고(던지지 않고) 로그인은 진행한다', async () => {
    otherTabClears();
    const { result } = renderHook(() => useLocalWorkBeforeLogin({ patients: [P1], getWorkspaceOwner: () => null }));
    await expect(result.current()).resolves.toBeUndefined();
    expect(localStorage.getItem(AUTO)).toBeNull();
  });
});

describe('서버 저장 실패 때의 로컬 폴백', () => {
  it('낡은 탭이면 폴백하지 않고 원래 서버 오류를 그대로 던진다(저장·삭제)', async () => {
    otherTabClears();
    const saveError = await rejection((saveWorkspaceSnapshot as AnyAsync)({ name: 'A', patients: [P1], savedItems: [], ...INTRANET }));
    expect(saveError).toMatchObject({ status: 404, message: '서버가 아직 지원하지 않습니다' });
    expect(isLocalDataStaleError(saveError)).toBe(false);
    const deleteError = await rejection((deleteWorkspaceSnapshot as AnyAsync)({ id: 'x', savedItems: [], ...INTRANET }));
    expect(deleteError).toMatchObject({ status: 404 });
    expect(localStorage.getItem(SAVED)).toBeNull();
  });

  it('폴백이 잠금을 기다리는 사이 세대가 바뀌어도 원래 서버 오류를 던진다', async () => {
    const locks = installFakeLocks();
    const release = await locks.hold('exclusive');
    const pending = rejection((saveWorkspaceSnapshot as AnyAsync)({ name: 'A', patients: [P1], savedItems: [], ...INTRANET }));
    await waitFor(() => expect(locks.waitingCount()).toBe(1));
    otherTabClears();
    release();
    const error = await pending;
    expect(error).toMatchObject({ status: 404, message: '서버가 아직 지원하지 않습니다' });
    expect(localStorage.getItem(SAVED)).toBeNull();
  });

  it('같은 세대면 예전처럼 로컬에 저장한다', async () => {
    const result = await (saveWorkspaceSnapshot as AnyAsync)({ name: 'A', patients: [P1], savedItems: [], ...INTRANET });
    expect(result).toMatchObject({ ack: null });
    expect(localStorage.getItem(SAVED)).not.toBeNull();
  });
});

describe('오류로 알린다 — 정해진 문구', () => {
  it('프리셋 저장소: 낡은 탭이면 저장·삭제·가져오기가 거부되고 저장소는 그대로다', async () => {
    const stored = JSON.stringify([{ id: 'c1', jobName: '용접공', category: '제조업', modules: {} }]);
    localStorage.setItem(PRESETS, stored);
    otherTabClears();
    expect(isLocalDataStaleError(await rejection((saveCustomPreset as AnyAsync)({ jobName: '새', modules: {} }, {}, LOCAL)))).toBe(true);
    expect(isLocalDataStaleError(await rejection((deleteCustomPreset as AnyAsync)('c1', LOCAL)))).toBe(true);
    const file = presetFile();
    expect(isLocalDataStaleError(await rejection((importPresetsFromJSON as AnyAsync)(file, LOCAL)))).toBe(true);
    expect(localStorage.getItem(PRESETS)).toBe(stored);
  });

  it('프리셋 저장이 잠금을 기다리는 사이 겹친 저장이 앞선 결과를 덮지 않는다(읽기·고치기·쓰기를 잠금 안에서)', async () => {
    const locks = installFakeLocks();
    const release = await locks.hold('exclusive');
    const first = (saveCustomPreset as AnyAsync)({ jobName: '용접공', category: '제조업', modules: {} }, {}, LOCAL);
    await new Promise((r) => setTimeout(r, 0));
    const second = (saveCustomPreset as AnyAsync)({ jobName: '도장공', category: '제조업', modules: {} }, {}, LOCAL);
    await new Promise((r) => setTimeout(r, 0));
    release();
    await Promise.all([first, second]);
    const names = (JSON.parse(localStorage.getItem(PRESETS) as string) as { jobName: string }[]).map((p) => p.jobName);
    expect(names).toEqual(['용접공', '도장공']);
  });

  it('프리셋 저장·삭제(usePresetManagement): 알림을 띄우고 "저장 완료"를 띄우지 않는다, 삭제는 false', async () => {
    const stored = JSON.stringify([{ id: 'c1', jobName: '용접공', category: '제조업', modules: {} }]);
    localStorage.setItem(PRESETS, stored);
    const { result } = renderHook(() => (usePresetManagement as unknown as (args: object) => {
      handleSaveCustomPreset: (preset: object, feedback?: object) => Promise<void>;
      handleDeleteCustomPreset: (id: string) => Promise<boolean>;
    })({ activeId: null, activeModules: [], session: LOCAL, setPatients: vi.fn() }));
    otherTabClears();
    await act(async () => { await result.current.handleSaveCustomPreset({ jobName: '새', modules: {} }, {}); });
    let deleted: boolean | undefined;
    await act(async () => { deleted = await result.current.handleDeleteCustomPreset('c1'); });
    expect(deleted).toBe(false);
    const texts = alertMock.mock.calls.map((c) => String(c[0]));
    expect(texts).toEqual([LOCAL_DATA_STALE_MESSAGE, LOCAL_DATA_STALE_MESSAGE]);
    expect(localStorage.getItem(PRESETS)).toBe(stored);
  });

  it('프리셋 가져오기(설정 창): 정해진 문구를 띄운다', async () => {
    const { container } = render(<PresetsSection session={LOCAL} onPresetsImported={vi.fn()} />);
    otherTabClears();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = presetFile();
    fireEvent.change(input, { target: { files: [file] } });
    await screen.findByText(LOCAL_DATA_STALE_MESSAGE);
  });

  it('설정 저장(useAppSettings): 화면의 설정은 바뀌어도 저장되지 않았음을 알린다', async () => {
    const { result } = renderHook(() => (useAppSettings as unknown as (args: object) => {
      settings: Record<string, unknown>;
      handleSaveSettings: (next: Record<string, unknown>) => void;
    })({ session: LOCAL, setSession: vi.fn(), resetToLocalSession: vi.fn(), invalidateAuthContext: vi.fn(), discardWorkspace: vi.fn() }));
    await act(async () => { await Promise.resolve(); });
    const before = localStorage.getItem(STORAGE_KEYS.settings);
    otherTabClears();
    act(() => { result.current.handleSaveSettings({ ...result.current.settings, hospitalName: '새 병원' }); });
    await waitFor(() => expect(alertMock).toHaveBeenCalledWith(LOCAL_DATA_STALE_MESSAGE));
    expect(localStorage.getItem(STORAGE_KEYS.settings)).toBe(before);
  });
});
