// 독립형 저장소가 잠겼을 때 첫 화면 대신 보이는 화면(REFACTORING_ROADMAP Phase 3 P3-24a — 구간 B 계획 9절).
// 잠긴 동안에는 읽기도 쓰기도 하지 않으므로 작업 화면을 띄우지 않는다. 사유 · [다시 시도](다시 검사). 푸는 동작은 P3-24c에서 더한다.
// 겉모양은 부팅 안내(app-boot-overlay)를 그대로 쓴다(새 색·새 클래스 없음). 문구는 초안 — R3b 설치본 점검 때 사용자가 확인한다.
import { useState } from 'react';
import type { StoreStatus } from '../platform/bridge';

/** 잠김 사유별 안내(초안). 모르는 사유는 일반 문구. */
export function lockReasonText(reason: string | null): string {
  switch (reason) {
    case 'key_not_ready':
      return '암호화 열쇠를 준비하는 중입니다. 프로그램을 닫았다가 잠시 뒤 다시 시작하면 이어집니다.';
    case 'store_busy':
      return '다른 창이 저장소를 준비하고 있습니다. 잠시 뒤 다시 시도해 주세요.';
    case 'crypto_unavailable':
      return '이 PC에서 암호화 기능을 쓸 수 없어 저장된 데이터를 열지 않았습니다. 이 데이터를 저장한 Windows 사용자 계정으로 로그인했는지 확인해 주세요.';
    case 'key_changed':
      return '저장된 데이터를 잠근 열쇠와 지금 이 PC의 열쇠가 다릅니다. Windows 사용자 계정이 바뀌었거나 프로그램 설정 파일이 손상됐을 수 있습니다.';
    case 'store_missing':
      return '저장된 데이터 폴더를 찾지 못했습니다.';
    case 'store_ambiguous':
      return '저장된 데이터가 둘 이상의 상태로 남아 있어 어느 것을 열지 프로그램이 정하지 않았습니다.';
    case 'state_unreadable':
      return '저장소의 상태 파일을 읽지 못했습니다.';
    case 'migration_failed':
      return '데이터를 암호화 저장소로 옮기다 멈췄고, 옮기던 사본을 정리하지 못했습니다.';
    case 'switch_incomplete':
      return '데이터를 바꾸는 도중 문제가 생겼습니다. 프로그램을 다시 시작해 주세요.';
    case 'prepare_failed':
      return '저장소를 준비하지 못했습니다. 프로그램을 다시 시작해 주세요.';
    case 'dev_default_userdata':
      return '개발 실행이 설치본의 데이터 폴더를 쓰고 있어 저장소를 열지 않았습니다. 다른 데이터 폴더(--user-data-dir)로 실행해 주세요.';
    default:
      return '저장소를 열지 못했습니다.';
  }
}

export function StandaloneLockScreen({ status, onRetry }: { status: StoreStatus; onRetry: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    try { await onRetry(); } catch { /* 다시 검사하지 못했다 — 화면은 그대로 */ } finally { setBusy(false); }
  };
  return (
    <div className="app-boot-overlay" role="alertdialog" aria-label="저장소 잠김">
      <div className="app-boot-box">
        <p>{lockReasonText(status.lockedReason)}</p>
        <p>저장된 데이터는 지우지 않았습니다. 잠긴 동안에는 데이터를 읽거나 저장하지 않습니다.</p>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { void retry(); }}>다시 시도</button>
      </div>
    </div>
  );
}
