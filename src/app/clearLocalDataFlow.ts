// "이 브라우저에 저장된 데이터 삭제"를 눌렀을 때의 흐름 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98e, 계획 규칙 5의 1·2·6).
//
// 미저장 초안이 있으면 "환자 목록 모두 삭제"와 같이 먼저 막고(blockIfDraftDirty), 확인창 뒤 삭제 절차(localDataClear)를 부른다.
// 지웠으면(표식을 쓰지 못한 경우 포함) 안내 뒤 **반드시** 새로고침한다 — 안내는 화면 수명과 상관없이 띄우고(지운 뒤 화면이 내려가도),
// 미저장 초안 경고는 건너뛴다. 아무것도 지우기 전에 실패했거나 탭 사이 잠금이 없으면 알리고 그대로 둔다.
import { clearLocalBrowserData } from '../core/storage/localDataClear';
import { localDataText } from '../core/components/settings/localDataText';
import { showAlert } from '../platform/dialogs';
import { reloadPage } from '../platform/reload';

export interface ClearLocalDataFlowArgs {
  blockIfDraftDirty: () => boolean;
  /** 화면 수명을 따르는 확인창·알림(useGuardedDialogs). */
  confirmAlive: (message: string) => Promise<boolean>;
  alertAlive: (message: string) => Promise<unknown>;
}

export async function runClearLocalDataFlow({ blockIfDraftDirty, confirmAlive, alertAlive }: ClearLocalDataFlowArgs): Promise<void> {
  if (blockIfDraftDirty()) return;
  const text = localDataText();
  if (!(await confirmAlive(text.confirm))) return;
  const result = await clearLocalBrowserData();
  if (result.status === 'unavailable') {
    await alertAlive(text.unavailable);
    return;
  }
  if (result.status === 'timedOut') {
    await alertAlive(text.lockTimeout); // 아무것도 지우지 않았다 — 탭은 그대로
    return;
  }
  if (result.status === 'failed') {
    await alertAlive(text.failed((result.error as { message?: unknown } | null)?.message as string | undefined));
    return;
  }
  try {
    await showAlert(result.status === 'markerFailed' ? text.markerFailed : text.done);
  } finally {
    reloadPage({ skipUnloadGuard: true });
  }
}
