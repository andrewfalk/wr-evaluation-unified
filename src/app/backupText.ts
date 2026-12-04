// 독립형 백업 화면 문구(REFACTORING_ROADMAP Phase 3 P3-28a — 구간 B 계획 8절 · 9절). 초안 — R3b 설치본 점검 때 사용자가 확인한다.
import type { BackupCounts } from '../platform/bridge';

/** 셸이 돌려준 거부 사유 → 안내 문구. user_canceled(사용자가 창을 닫음)는 null — 알리지 않는다 */
export function backupReasonText(reason: string): string | null {
  switch (reason) {
    case 'user_canceled':
      return null;
    case 'weak_password':
      return '백업 비밀번호는 10자 이상이어야 합니다.';
    case 'bad_request':
      return '요청이 올바르지 않습니다. 다시 시도해 주세요.';
    case 'locked':
      return '저장소가 잠겨 있어 할 수 없습니다.';
    case 'write_gate':
      return '저장소를 바꾸는 중입니다. 화면이 다시 불러와진 뒤 다시 시도해 주세요.';
    case 'unresolved':
      return '확인이 필요한 항목이 있어 할 수 없습니다. 설정 › 저장 보안에서 먼저 풀어 주세요.';
    case 'plain_mode':
      return '이 PC는 암호화를 쓸 수 없어 백업 가져오기·되돌리기를 지원하지 않습니다(내보내기는 됩니다).';
    case 'key_cleanup_pending':
      return '예전 AI API 키를 옮기는 정리가 아직 끝나지 않았습니다(PC를 다시 시작한 뒤 끝납니다). 정리가 끝난 뒤 다시 시도해 주세요.';
    case 'key_store_unreadable':
      return '저장된 AI API 키를 읽지 못해 할 수 없습니다. 설정 › AI에서 [키 저장소 비우기]를 한 뒤 다시 시도해 주세요.';
    case 'inside_user_data':
      return '프로그램 데이터 폴더 안에는 백업을 저장할 수 없습니다. 다른 곳을 골라 주세요.';
    case 'auth':
      return '비밀번호가 맞지 않거나 파일이 손상되었습니다.';
    case 'not_backup':
    case 'unsupported_version':
    case 'kdf_params':
    case 'invalid':
      return '이 프로그램의 백업 파일이 아니거나 손상되었습니다.';
    case 'too_large':
      return '백업이 너무 큽니다(파일 100 MB · 내용 100 MB까지).';
    case 'verify_failed':
      return '만든 백업 파일을 다시 읽어 확인하지 못해 저장하지 않았습니다. 다른 곳에 다시 시도해 주세요.';
    case 'path_unreadable':
    case 'write_failed':
    case 'read_failed':
    case 'prepare_failed':
      return '파일을 읽거나 쓰지 못했습니다. 다른 곳을 골라 다시 시도해 주세요.';
    case 'no_previous':
      return '직전 상태가 없습니다.';
    case 'previous_changed':
      return '확인하는 사이 직전 상태가 바뀌어 지우지 않았습니다. 다시 확인해 주세요.';
    case 'current_not_intact':
      return '지금 데이터에 확인이 필요한 항목이 있어 직전 상태를 지우지 않았습니다(직전 상태가 유일한 복구본일 수 있습니다).';
    case 'not_prepared':
      return '가져오기 준비분이 맞지 않아 적용하지 않았습니다. 백업을 다시 가져와 주세요.';
    case 'not_unapplied':
      return '그 데이터는 지금 쓰는 데이터이거나 직전 상태라 여기서 다룰 수 없습니다.';
    case 'not_recoverable':
      return '이 항목은 들일 수 없습니다(저장 목록 · 환자 · 자동저장만 들입니다).';
    case 'source_unreadable':
      return '그 항목을 읽지 못해 들이지 않았습니다.';
    default:
      return `할 수 없습니다(${reason}).`;
  }
}

const COUNT_LABELS: Array<[keyof BackupCounts, string, string]> = [
  ['saved', '저장 목록', '개'],
  ['patients', '환자', '명'],
  ['autosave', '자동저장', ''],
  ['settings', '설정', ''],
  ['presets', '사용자 프리셋', ''],
];

/** 가져오기 요약 — "저장 목록 3개 · 환자 12명 · 자동저장 · 설정" */
export function backupCountsText(counts: BackupCounts | null | undefined): string {
  const parts: string[] = [];
  for (const [k, label, unit] of COUNT_LABELS) {
    const n = counts?.[k] ?? 0;
    if (!n) continue;
    parts.push(unit ? `${label} ${n}${unit}` : label);
  }
  return parts.length ? parts.join(' · ') : '담긴 데이터 없음';
}

export const backupText = {
  exported: (fileName: string) => `백업을 저장했습니다: ${fileName}\n비밀번호를 잊으면 이 백업을 열 수 없습니다.`,
  exportedNotRecorded: (fileName: string) => `백업을 저장했습니다: ${fileName}\n(마지막 백업 날짜는 기록하지 못했습니다.)`,
  importConfirm: (fileName: string, counts: BackupCounts | null | undefined) =>
    `${fileName}의 내용으로 지금 데이터를 바꿉니다.\n담긴 것: ${backupCountsText(counts)}\n\n지금 데이터는 직전 상태로 한 벌 보관되어 되돌릴 수 있습니다. API 키는 바뀌지 않습니다. 계속할까요?`,
  openPreparedConfirm: (fileName: string | null, counts: BackupCounts | null | undefined) =>
    `준비해 두었던 가져오기(${fileName ?? '이름 없음'})로 지금 데이터를 바꿉니다.\n담긴 것: ${backupCountsText(counts)}\n\n지금 데이터는 직전 상태로 한 벌 보관되어 되돌릴 수 있습니다. 계속할까요?`,
  revertConfirm: '직전 상태로 되돌립니다. 지금 데이터는 지워지지 않고 직전 상태와 자리를 바꿉니다. 계속할까요?',
  recovered: '새 저장 목록으로 들였습니다(있던 항목은 바꾸지 않았습니다).',
};
