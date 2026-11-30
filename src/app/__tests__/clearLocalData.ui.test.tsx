// @vitest-environment jsdom
//
// "이 브라우저에 저장된 데이터 삭제" 화면(게이트 D P2-98e) — 표시 조건·문구 함수(낱말 규칙), 설정 창 구역(잠금 있음·없음), 누른 뒤의
// 흐름(초안 막기·확인 취소·삭제 결과별 안내와 새로고침). 문구는 계획 "화면과 문구" 그대로.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('../../platform/dialogs', () => ({
  showAlert: vi.fn(async () => {}),
  showConfirm: vi.fn(async () => true),
}));
vi.mock('../../core/storage/localDataClear', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../core/storage/localDataClear')>();
  return { ...actual, clearLocalBrowserData: vi.fn(actual.clearLocalBrowserData) };
});

import { showAlert } from '../../platform/dialogs';
import { resetReloadForTests, setReloadImplementation, isUnloadGuardSuppressed } from '../../platform/reload';
import { clearLocalBrowserData } from '../../core/storage/localDataClear';
import { localDataText, shouldShowLocalDataControls } from '../../core/components/settings/localDataText';
import { LocalDataSection } from '../../core/components/settings/LocalDataSection';
import { SettingsModal } from '../../core/components/SettingsModal';
import { runClearLocalDataFlow } from '../clearLocalDataFlow';
import { installFakeLocks, uninstallFakeLocks } from '../../testing/fakeLocks';
import { resetLocalDataEpochForTests } from '../../core/storage/localDataEpoch';
import { resetLocalDataGateForTests } from '../../core/storage/localDataGate';

const alertMock = showAlert as unknown as ReturnType<typeof vi.fn>;
const clearMock = clearLocalBrowserData as unknown as ReturnType<typeof vi.fn>;
let reload: ReturnType<typeof vi.fn>;

function setBridge(bridge: object | undefined) {
  if (bridge) (window as unknown as { electron?: object }).electron = bridge;
  else delete (window as unknown as { electron?: object }).electron;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetLocalDataEpochForTests();
  resetLocalDataGateForTests();
  resetReloadForTests();
  reload = vi.fn();
  setReloadImplementation(reload);
});
afterEach(() => {
  cleanup();
  setBridge(undefined);
  uninstallFakeLocks();
  resetReloadForTests();
  resetLocalDataGateForTests();
  localStorage.clear();
});

describe('표시 조건', () => {
  it('독립형(fs 브리지)이 아니고 인트라넷 문맥이 아닐 때만 참 — 지금 적용된 설정·세션으로', () => {
    expect(shouldShowLocalDataControls({ session: { mode: 'local' }, settings: { integrationMode: 'local' } })).toBe(true);
    expect(shouldShowLocalDataControls({ session: { mode: 'intranet' }, settings: { integrationMode: 'local' } })).toBe(false);
    expect(shouldShowLocalDataControls({ session: { mode: 'local' }, settings: { integrationMode: 'intranet' } })).toBe(false);
    setBridge({ fsLoadAllPatients: async () => [] });
    expect(shouldShowLocalDataControls({ session: { mode: 'local' }, settings: { integrationMode: 'local' } })).toBe(false);
    setBridge({ setAccessToken: () => {} }); // 인트라넷 셸의 로컬 모드
    expect(shouldShowLocalDataControls({ session: { mode: 'local' }, settings: { integrationMode: 'local' } })).toBe(true);
  });
});

describe('문구(낱말 규칙)', () => {
  it('웹은 계획 문구 그대로', () => {
    const t = localDataText();
    expect(t.sectionTitle).toBe('이 브라우저의 데이터');
    expect(t.description).toBe('환자 데이터(자동 저장·저장 목록)와 설정, 내 직업 프리셋은 이 브라우저에만 저장됩니다. 여럿이 쓰는 PC에서는 작업을 마친 뒤 삭제하세요.');
    expect(t.button).toBe('이 브라우저에 저장된 데이터 삭제');
    expect(t.unavailable).toBe('이 브라우저에서는 여기서 삭제할 수 없습니다. 브라우저 설정의 사이트 데이터 삭제를 이용하세요.');
    expect(t.confirm).toBe('이 브라우저에 저장된 환자 데이터(자동 저장·저장 목록), 설정, 내 직업 프리셋을 모두 삭제합니다.\n삭제한 데이터는 복구할 수 없습니다.\n이 브라우저에서 이 프로그램을 연 다른 탭·창의 작업도 함께 사라집니다.\n\n계속하시겠습니까?');
    expect(t.done).toBe('이 브라우저에 저장된 데이터를 삭제했습니다. 화면을 새로 고칩니다.');
    expect(t.markerFailed).toBe('삭제했지만 다른 탭을 멈추는 표식을 쓰지 못했습니다. 이 프로그램을 연 다른 탭·창을 모두 닫아 주세요.');
    expect(t.landingNotice).toBe("입력한 환자 정보는 이 브라우저에 저장됩니다. 여럿이 쓰는 PC에서는 작업을 마친 뒤 [설정]에서 '이 브라우저에 저장된 데이터 삭제'를 실행하세요.");
  });

  it('인트라넷 설치본(셸)에서는 "이 브라우저"를 "이 프로그램"으로', () => {
    setBridge({ setAccessToken: () => {} });
    const t = localDataText();
    expect(t.sectionTitle).toBe('이 프로그램의 데이터');
    expect(t.button).toBe('이 프로그램에 저장된 데이터 삭제');
    expect(t.confirm).toBe('이 프로그램에 저장된 환자 데이터(자동 저장·저장 목록), 설정, 내 직업 프리셋을 모두 삭제합니다.\n삭제한 데이터는 복구할 수 없습니다.\n이 프로그램의 다른 창에서 하던 작업도 함께 사라집니다.\n\n계속하시겠습니까?');
    expect(t.landingNotice).toBe("입력한 환자 정보는 이 프로그램에 저장됩니다. 여럿이 쓰는 PC에서는 작업을 마친 뒤 [설정]에서 '이 프로그램에 저장된 데이터 삭제'를 실행하세요.");
    expect(t.lockTimeout).toBe('이 프로그램의 다른 탭·창이 응답하지 않아 삭제하지 못했습니다. 다른 탭·창에 떠 있는 확인창을 닫거나 그 탭을 닫은 뒤 다시 시도하세요. 삭제된 것은 없습니다.');
    expect([t.sectionTitle, t.description, t.button, t.confirm, t.done, t.landingNotice, t.lockTimeout].join('')).not.toContain('이 브라우저');
  });
});

describe('설정 창 구역', () => {
  it('탭 사이 잠금이 있으면 위험 동작 버튼, 누르면 부르는 쪽 처리기를 부른다', () => {
    installFakeLocks();
    const onClear = vi.fn();
    render(<LocalDataSection onClear={onClear} />);
    const button = screen.getByRole('button', { name: '이 브라우저에 저장된 데이터 삭제' });
    expect(button.className).toBe('btn btn-danger btn-sm');
    fireEvent.click(button);
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('잠금이 없으면 버튼 대신 안내', () => {
    render(<LocalDataSection onClear={vi.fn()} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('이 브라우저에서는 여기서 삭제할 수 없습니다. 브라우저 설정의 사이트 데이터 삭제를 이용하세요.')).toBeTruthy();
  });

  it('설정 창: 직업 프리셋 구역 다음, 취소/저장 위 · 인트라넷 세션이면 없다', () => {
    installFakeLocks();
    const onClearLocalData = vi.fn();
    const props = { settings: { integrationMode: 'local' }, integrationStatus: null, onSave: vi.fn(), onClose: vi.fn(), onClearLocalData };
    const { container, unmount } = render(<SettingsModal {...props} session={{ mode: 'local' }} />);
    const titles = [...container.querySelectorAll('.settings-section-title')].map((el) => el.textContent);
    expect(titles.slice(-2)).toEqual(['직업 프리셋', '이 브라우저의 데이터']);
    fireEvent.click(screen.getByRole('button', { name: '이 브라우저에 저장된 데이터 삭제' }));
    expect(onClearLocalData).toHaveBeenCalledTimes(1);
    unmount();
    render(<SettingsModal {...props} session={{ mode: 'intranet' }} />);
    expect(screen.queryByText('이 브라우저의 데이터')).toBeNull();
  });
});

describe('누른 뒤의 흐름', () => {
  const dialogs = (confirm = true) => ({ confirmAlive: vi.fn(async () => confirm), alertAlive: vi.fn(async () => {}) });

  it('미저장 초안이 있으면 확인창도 삭제도 없다', async () => {
    const d = dialogs();
    await runClearLocalDataFlow({ blockIfDraftDirty: () => true, ...d });
    expect(d.confirmAlive).not.toHaveBeenCalled();
    expect(clearMock).not.toHaveBeenCalled();
  });

  it('확인창에서 취소하면 삭제하지 않는다', async () => {
    const d = dialogs(false);
    await runClearLocalDataFlow({ blockIfDraftDirty: () => false, ...d });
    expect(d.confirmAlive).toHaveBeenCalledWith(localDataText().confirm);
    expect(clearMock).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('지우면 완료 안내 뒤 새로고침(미저장 초안 경고 없이)', async () => {
    installFakeLocks();
    localStorage.setItem('wrEvalUnifiedSettings', '{}');
    await runClearLocalDataFlow({ blockIfDraftDirty: () => false, ...dialogs() });
    expect(alertMock).toHaveBeenCalledWith('이 브라우저에 저장된 데이터를 삭제했습니다. 화면을 새로 고칩니다.');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(isUnloadGuardSuppressed()).toBe(true);
    expect(localStorage.getItem('wrEvalUnifiedSettings')).toBeNull();
  });

  it('표식을 쓰지 못했으면 그 안내 뒤 새로고침 · 안내가 실패해도 새로고침', async () => {
    clearMock.mockResolvedValueOnce({ status: 'markerFailed' });
    alertMock.mockRejectedValueOnce(new Error('dialog'));
    await expect(runClearLocalDataFlow({ blockIfDraftDirty: () => false, ...dialogs() })).rejects.toThrow('dialog');
    expect(alertMock).toHaveBeenCalledWith('삭제했지만 다른 탭을 멈추는 표식을 쓰지 못했습니다. 이 프로그램을 연 다른 탭·창을 모두 닫아 주세요.');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('정해진 시간 안에 탭 사이 잠금을 얻지 못하면 정해진 문구로 알리고 새로고침하지 않는다(개정 3)', async () => {
    clearMock.mockResolvedValueOnce({ status: 'timedOut' });
    const d = dialogs();
    await runClearLocalDataFlow({ blockIfDraftDirty: () => false, ...d });
    expect(d.alertAlive).toHaveBeenCalledWith('이 브라우저의 다른 탭·창이 응답하지 않아 삭제하지 못했습니다. 다른 탭·창에 떠 있는 확인창을 닫거나 그 탭을 닫은 뒤 다시 시도하세요. 삭제된 것은 없습니다.');
    expect(reload).not.toHaveBeenCalled();
  });

  it('아무것도 지우기 전에 실패하면 알리고 새로고침하지 않는다 · 잠금이 없으면 안내만', async () => {
    clearMock.mockResolvedValueOnce({ status: 'failed', error: new Error('잠금 오류') });
    const d = dialogs();
    await runClearLocalDataFlow({ blockIfDraftDirty: () => false, ...d });
    expect(d.alertAlive).toHaveBeenCalledWith('삭제에 실패했습니다. 잠금 오류');
    clearMock.mockResolvedValueOnce({ status: 'unavailable' });
    await runClearLocalDataFlow({ blockIfDraftDirty: () => false, ...d });
    expect(d.alertAlive).toHaveBeenLastCalledWith(localDataText().unavailable);
    expect(reload).not.toHaveBeenCalled();
  });
});
