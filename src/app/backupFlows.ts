// 독립형 백업 흐름(REFACTORING_ROADMAP Phase 3 P3-28a — 구간 B 계획 8절 · 9절). runClearLocalDataFlow를 본뜬다. 아직 화면에 연결하지
// 않는다(P3-28b).
//
// - 내보내기: 셸이 막힘 확인 · 저장 창 · 파일 확인을 한다. 화면은 결과만 알린다.
// - 가져오기: 미저장 초안이 있으면 먼저 막고 → 셸이 준비(지금 데이터를 건드리지 않음) → 요약 확인 → 적용. 확인을 취소하거나 적용이 안 되면
//   준비분을 지운다(이 실행이 만든 것만). 적용되면 셸이 쓰기를 닫고, 화면은 설정을 맞춘 뒤 셸이 다시 불러온다(useStandaloneStorageStatus).
// - 되돌리기 · 준비분 열기도 같은 전환 절차(초안 확인 → 확인 창 → 셸).
// - 옛 AI 키(localStorage)를 셸에 함께 보낸다 — 키 정리가 끝나지 않았으면 셸이 거부한다(7절).
import type { BackupBridge, BackupFail } from '../platform/bridge';
import { readLocalAiKeys } from '../core/services/aiKeys';
import { backupReasonText, backupText } from './backupText';

export interface BackupFlowDialogs {
  /** 화면 수명을 따르는 확인창·알림(useGuardedDialogs) */
  confirmAlive: (message: string) => Promise<boolean>;
  alertAlive: (message: string) => Promise<unknown>;
}
export interface BackupSwitchFlowArgs extends BackupFlowDialogs {
  bridge: BackupBridge;
  /** 미저장 초안이 있으면 알리고 true(그 자리에서 멈춘다) */
  blockIfDraftDirty: () => boolean;
}
/** 흐름의 끝 — 화면이 다음에 할 일을 고른다(시험용으로도) */
export type BackupFlowOutcome = 'done' | 'switched' | 'canceled' | 'failed' | 'blocked_by_draft';

/** 거부 결과의 사유(설정에 따라 ok 판별로 좁혀지지 않으므로 직접 꺼낸다) */
const reasonOf = (r: unknown): string => (r as BackupFail).reason;

async function alertReason(alertAlive: BackupFlowDialogs['alertAlive'], reason: string): Promise<BackupFlowOutcome> {
  const text = backupReasonText(reason);
  if (text === null) return 'canceled';
  await alertAlive(text);
  return 'failed';
}

/** 내보내기. 비밀번호 확인(두 번 입력 · 10자)은 비밀번호 창이 한다 */
export async function runBackupExportFlow({ bridge, password, alertAlive }: { bridge: BackupBridge; password: string; alertAlive: BackupFlowDialogs['alertAlive'] }): Promise<BackupFlowOutcome> {
  const r = await bridge.exportBackup(password);
  if (!r.ok) return alertReason(alertAlive, reasonOf(r));
  await alertAlive(r.recorded ? backupText.exported(r.fileName) : backupText.exportedNotRecorded(r.fileName));
  return 'done';
}

/** 가져오기(바꾸기 + 직전 상태 한 벌 보관 — 사용자 결정 2) */
export async function runBackupImportFlow({ bridge, password, blockIfDraftDirty, confirmAlive, alertAlive }: BackupSwitchFlowArgs & { password: string }): Promise<BackupFlowOutcome> {
  if (blockIfDraftDirty()) return 'blocked_by_draft';
  const local = readLocalAiKeys();
  const prep = await bridge.importPrepare(password, local);
  if (!prep.ok) return alertReason(alertAlive, reasonOf(prep));
  let applied = false;
  try {
    if (!(await confirmAlive(backupText.importConfirm(prep.fileName, prep.counts)))) return 'canceled';
    // 확인 창을 기다리는 사이 초안이 생겼을 수 있다
    if (blockIfDraftDirty()) return 'blocked_by_draft';
    const r = await bridge.importApply(prep.gen, readLocalAiKeys());
    if (!r.ok) return alertReason(alertAlive, reasonOf(r));
    applied = true;
    return 'switched';
  } finally {
    // 적용하지 않은 준비분은 지운다(이 실행이 만든 것 — 실패해도 앞선 실행의 준비분처럼 설정에서 보인다)
    if (!applied) await bridge.importDiscard(prep.gen).catch(() => undefined);
  }
}

/** 직전 상태로 되돌리기(아무것도 지우지 않는다 — 맞바꿈) */
export async function runBackupRevertFlow({ bridge, blockIfDraftDirty, confirmAlive, alertAlive }: BackupSwitchFlowArgs): Promise<BackupFlowOutcome> {
  if (blockIfDraftDirty()) return 'blocked_by_draft';
  if (!(await confirmAlive(backupText.revertConfirm))) return 'canceled';
  if (blockIfDraftDirty()) return 'blocked_by_draft';
  const r = await bridge.revert(readLocalAiKeys());
  if (!r.ok) return alertReason(alertAlive, reasonOf(r));
  return 'switched';
}

/** 앞선 실행이 남긴 준비분으로 열기(1절 — 목록과 전부 맞을 때만 셸이 받는다) */
export async function runOpenPreparedFlow({ bridge, gen, fileName, counts, blockIfDraftDirty, confirmAlive, alertAlive }: BackupSwitchFlowArgs & { gen: number; fileName: string | null; counts: Parameters<typeof backupText.openPreparedConfirm>[1] }): Promise<BackupFlowOutcome> {
  if (blockIfDraftDirty()) return 'blocked_by_draft';
  if (!(await confirmAlive(backupText.openPreparedConfirm(fileName, counts)))) return 'canceled';
  if (blockIfDraftDirty()) return 'blocked_by_draft';
  const r = await bridge.importApply(gen, readLocalAiKeys());
  if (!r.ok) return alertReason(alertAlive, reasonOf(r));
  return 'switched';
}

/** 적용되지 않은 세대 지우기 — 확인 창은 셸이 띄운다 */
export async function runDiscardGenerationFlow({ bridge, gen, alertAlive }: { bridge: BackupBridge; gen: number; alertAlive: BackupFlowDialogs['alertAlive'] }): Promise<BackupFlowOutcome> {
  const r = await bridge.generationDiscard(gen);
  if (!r.ok) return alertReason(alertAlive, reasonOf(r));
  return 'done';
}

/** 복구 원천의 항목 하나를 새 저장 목록으로 들이기 */
export async function runRecoverItemFlow({ bridge, gen, kind, id, alertAlive }: { bridge: BackupBridge; gen: number; kind: string; id: string | null; alertAlive: BackupFlowDialogs['alertAlive'] }): Promise<BackupFlowOutcome> {
  const r = await bridge.recoverItem(gen, kind, id);
  if (!r.ok) return alertReason(alertAlive, reasonOf(r));
  await alertAlive(backupText.recovered);
  return 'done';
}

/** 직전 상태 바로 지우기 — 확인 창은 셸이 띄운다(확인한 그 세대만 — 기다리는 사이 바뀌면 셸이 거부) */
export async function runDiscardPreviousFlow({ bridge, alertAlive }: { bridge: BackupBridge; alertAlive: BackupFlowDialogs['alertAlive'] }): Promise<BackupFlowOutcome> {
  const r = await bridge.previousDiscard();
  if (!r.ok) return alertReason(alertAlive, reasonOf(r));
  return 'done';
}
