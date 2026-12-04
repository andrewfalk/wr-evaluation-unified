// 독립형 저장소의 쓰기 거부(STORE_BLOCKED:<code>) 알아보기와 화면 문구 — REFACTORING_ROADMAP Phase 3 P3-24a(구간 B 계획 5절).
//
// 셸은 잠김·미해결·쓰기 관문 때문에 쓰기를 거부하면 Error('STORE_BLOCKED:<code>')를 던진다. IPC를 거치면 메시지 앞에
// "Error invoking remote method '<채널>': Error: "가 붙으므로 메시지 안에서 찾는다. 웹·인트라넷에서는 이 오류가 나지 않는다.

const BLOCKED_PATTERN = /STORE_BLOCKED:([a-z_]+)/;

/** 저장소의 쓰기 거부이면 그 사유 코드, 아니면 null. */
export function storeBlockedCode(err: unknown): string | null {
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const m = BLOCKED_PATTERN.exec(message);
  return m ? m[1] : null;
}

/** 거부 사유별 화면 문구(초안 — R3b 설치본 점검 때 사용자가 확인한다). */
export function storeBlockedMessage(code: string): string {
  switch (code) {
    case 'locked':
      return '저장소가 잠겨 있어 저장하지 않았습니다. 화면의 안내를 따라 잠김을 먼저 풀어 주세요.';
    case 'unresolved':
      return '확인이 필요한 저장 항목이 있어 이 저장을 하지 않았습니다. 설정의 저장 보안에서 확인해 주세요.';
    case 'write_gate':
      return '데이터를 바꾸는 중이라 지금은 저장하지 않았습니다. 화면을 다시 불러온 뒤 다시 저장해 주세요.';
    default:
      return '지금은 저장할 수 없어 저장하지 않았습니다.';
  }
}
