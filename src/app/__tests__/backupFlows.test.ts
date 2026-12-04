// @vitest-environment jsdom
//
// 독립형 백업 흐름(REFACTORING_ROADMAP Phase 3 P3-28a): 초안 확인 → 셸 → 요약 확인 → 적용, 취소·실패면 준비분을 지운다. 사유별 문구.
// 비밀번호·키 값은 지어낸 값이다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BackupBridge } from '../../platform/bridge';
import { runBackupExportFlow, runBackupImportFlow, runBackupRevertFlow, runDiscardGenerationFlow, runOpenPreparedFlow, runRecoverItemFlow } from '../backupFlows';
import { backupCountsText, backupReasonText } from '../backupText';

afterEach(() => { localStorage.clear(); });
const TEST_PW = 'backup-test-pw'; // 시험용

function fakeBridge(over: Partial<BackupBridge> = {}): BackupBridge {
  return {
    exportBackup: vi.fn(async () => ({ ok: true as const, fileName: 'b.wrbackup', at: 1, recorded: true })),
    promptDismiss: vi.fn(async () => ({ ok: true as const })),
    importPrepare: vi.fn(async () => ({ ok: true as const, gen: 2, fileName: 'b.wrbackup', counts: { patients: 3, saved: 1, settings: 1 } })),
    importApply: vi.fn(async () => ({ ok: true as const })),
    importDiscard: vi.fn(async () => ({ ok: true as const })),
    revert: vi.fn(async () => ({ ok: true as const })),
    generations: vi.fn(async () => ({ ok: true as const, prepared: [], recovery: [] })),
    generationDiscard: vi.fn(async () => ({ ok: true as const })),
    recoverItem: vi.fn(async () => ({ ok: true as const, added: 'recovered-1' })),
    previousDiscard: vi.fn(async () => ({ ok: true as const })),
    ...over,
  };
}
const dialogs = (confirm = true) => ({ confirmAlive: vi.fn(async (_message: string) => confirm), alertAlive: vi.fn(async (_message: string): Promise<unknown> => undefined) });

describe('가져오기', () => {
  it('준비 → 요약 확인 → 적용(옛 AI 키 값을 셸에 함께 보낸다) — 준비분은 지우지 않는다', async () => {
    localStorage.setItem('wrEvalUnifiedSettings', JSON.stringify({ geminiApiKey: 'x-local-test' }));
    const bridge = fakeBridge();
    const d = dialogs(true);
    expect(await runBackupImportFlow({ bridge, password: TEST_PW, blockIfDraftDirty: () => false, ...d })).toBe('switched');
    expect(bridge.importPrepare).toHaveBeenCalledWith(TEST_PW, { gemini: 'x-local-test' });
    expect(d.confirmAlive.mock.calls[0][0]).toContain('환자 3명');
    expect(bridge.importApply).toHaveBeenCalledWith(2, { gemini: 'x-local-test' });
    expect(bridge.importDiscard).not.toHaveBeenCalled();
  });

  it('미저장 초안이 있으면 셸을 부르지 않는다 · 확인 창을 기다리는 사이 생겨도 적용하지 않고 준비분을 지운다', async () => {
    const bridge = fakeBridge();
    expect(await runBackupImportFlow({ bridge, password: 'p', blockIfDraftDirty: () => true, ...dialogs() })).toBe('blocked_by_draft');
    expect(bridge.importPrepare).not.toHaveBeenCalled();
    let dirty = false;
    const d = { confirmAlive: vi.fn(async () => { dirty = true; return true; }), alertAlive: vi.fn() };
    expect(await runBackupImportFlow({ bridge, password: 'p', blockIfDraftDirty: () => dirty, ...d })).toBe('blocked_by_draft');
    expect(bridge.importApply).not.toHaveBeenCalled();
    expect(bridge.importDiscard).toHaveBeenCalledWith(2);
  });

  it('확인 취소 · 적용 거부(셸 확인 창 취소 포함) · 적용 중 예외 → 준비분을 지운다', async () => {
    let bridge = fakeBridge();
    expect(await runBackupImportFlow({ bridge, password: 'p', blockIfDraftDirty: () => false, ...dialogs(false) })).toBe('canceled');
    expect(bridge.importDiscard).toHaveBeenCalledWith(2);
    bridge = fakeBridge({ importApply: vi.fn(async () => ({ ok: false as const, reason: 'user_canceled' })) });
    const d = dialogs(true);
    expect(await runBackupImportFlow({ bridge, password: 'p', blockIfDraftDirty: () => false, ...d })).toBe('canceled');
    expect(d.alertAlive).not.toHaveBeenCalled();
    expect(bridge.importDiscard).toHaveBeenCalledWith(2);
    bridge = fakeBridge({ importApply: vi.fn(async () => { throw new Error('ipc'); }) });
    await expect(runBackupImportFlow({ bridge, password: 'p', blockIfDraftDirty: () => false, ...dialogs(true) })).rejects.toThrow('ipc');
    expect(bridge.importDiscard).toHaveBeenCalledWith(2);
  });

  it('준비 거부는 사유별 문구(인증 실패는 하나) · 준비분이 없으니 지우지 않는다', async () => {
    const bridge = fakeBridge({ importPrepare: vi.fn(async () => ({ ok: false as const, reason: 'auth' })) });
    const d = dialogs();
    expect(await runBackupImportFlow({ bridge, password: 'p', blockIfDraftDirty: () => false, ...d })).toBe('failed');
    expect(d.alertAlive).toHaveBeenCalledWith(backupReasonText('auth'));
    expect(bridge.importDiscard).not.toHaveBeenCalled();
  });
});

describe('내보내기 · 되돌리기 · 준비분 열기 · 지우기 · 들이기', () => {
  it('내보내기: 저장한 파일 이름 · 날짜를 못 남겼으면 그 말도 · 취소는 알리지 않음', async () => {
    const d = dialogs();
    expect(await runBackupExportFlow({ bridge: fakeBridge(), password: 'p', alertAlive: d.alertAlive })).toBe('done');
    expect(d.alertAlive.mock.calls[0][0]).toContain('b.wrbackup');
    const d2 = dialogs();
    await runBackupExportFlow({ bridge: fakeBridge({ exportBackup: vi.fn(async () => ({ ok: true as const, fileName: 'c.wrbackup', at: 1, recorded: false })) }), password: 'p', alertAlive: d2.alertAlive });
    expect(d2.alertAlive.mock.calls[0][0]).toContain('기록하지 못했습니다');
    const d3 = dialogs();
    expect(await runBackupExportFlow({ bridge: fakeBridge({ exportBackup: vi.fn(async () => ({ ok: false as const, reason: 'user_canceled' })) }), password: 'p', alertAlive: d3.alertAlive })).toBe('canceled');
    expect(d3.alertAlive).not.toHaveBeenCalled();
  });

  it('되돌리기 · 준비분 열기: 초안 → 확인 → 셸(옛 키 값 함께)', async () => {
    const bridge = fakeBridge();
    expect(await runBackupRevertFlow({ bridge, blockIfDraftDirty: () => false, ...dialogs(true) })).toBe('switched');
    expect(bridge.revert).toHaveBeenCalledWith({});
    expect(await runBackupRevertFlow({ bridge, blockIfDraftDirty: () => false, ...dialogs(false) })).toBe('canceled');
    expect(bridge.revert).toHaveBeenCalledTimes(1);
    expect(await runOpenPreparedFlow({ bridge, gen: 4, fileName: 'old.wrbackup', counts: { patients: 1 }, blockIfDraftDirty: () => false, ...dialogs(true) })).toBe('switched');
    expect(bridge.importApply).toHaveBeenCalledWith(4, {});
    expect(await runBackupRevertFlow({ bridge, blockIfDraftDirty: () => true, ...dialogs(true) })).toBe('blocked_by_draft');
  });

  it('지우기 · 들이기: 거부는 문구, 들이면 안내', async () => {
    const d = dialogs();
    expect(await runDiscardGenerationFlow({ bridge: fakeBridge({ generationDiscard: vi.fn(async () => ({ ok: false as const, reason: 'not_unapplied' })) }), gen: 1, alertAlive: d.alertAlive })).toBe('failed');
    expect(d.alertAlive).toHaveBeenCalledWith(backupReasonText('not_unapplied'));
    const d2 = dialogs();
    expect(await runRecoverItemFlow({ bridge: fakeBridge(), gen: 3, kind: 'patients', id: 'p-1', alertAlive: d2.alertAlive })).toBe('done');
    expect(d2.alertAlive.mock.calls[0][0]).toContain('새 저장 목록');
  });

  it('문구: 모르는 사유는 사유를 붙여 보이고, 요약은 있는 것만', () => {
    expect(backupReasonText('something_new')).toContain('something_new');
    expect(backupCountsText({ saved: 2, patients: 0, autosave: 1 })).toBe('저장 목록 2개 · 자동저장');
    expect(backupCountsText(null)).toBe('담긴 데이터 없음');
  });
});
