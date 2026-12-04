// 독립형 저장소가 잠겼을 때 첫 화면 대신 보이는 화면(REFACTORING_ROADMAP Phase 3 P3-24a — 구간 B 계획 9절).
// 잠긴 동안에는 읽기도 쓰기도 하지 않으므로 작업 화면을 띄우지 않는다. 사유 · [다시 시도](다시 검사) · 셸이 알려 준 푸는 동작(P3-24c-3 — 세대 고르기 · 떼어 두고 새로 시작, P3-24d — 원래 열쇠로 되돌리기).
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

/** 세대 후보의 시각(초안) */
function candidateTime(ms: number | null): string {
  return typeof ms === 'number' ? new Date(ms).toLocaleString('ko-KR', { hour12: false }) : '알 수 없음';
}

/** 푸는 동작이 되지 않았을 때의 안내(초안). 사용자가 취소한 것은 알리지 않는다. */
function resolveFailText(reason: unknown): string | null {
  if (reason === 'user_canceled') return null;
  if (reason === 'store_busy') return '다른 창이 저장소를 쓰고 있어 하지 못했습니다. 잠시 뒤 다시 해 주세요.';
  return '하지 못했습니다. 프로그램을 다시 시작한 뒤 다시 해 주세요.';
}

export function StandaloneLockScreen({ status, onRetry, onResolve }: {
  status: StoreStatus;
  onRetry: () => Promise<void>;
  /** 잠김 단위의 푸는 동작(P3-24c-3). 셸이 확인 창을 띄우고, 되면 창을 다시 불러온다 */
  onResolve?: (request: Record<string, unknown>) => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // 셸이 푸는 동작을 알려 주지 않으면(옛 셸) 다시 시도만
  const actions = status.lockActions ?? ['retry'];
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setMessage(null);
    try {
      const r = (await fn()) as { ok?: boolean; reason?: unknown } | null | undefined;
      if (r && r.ok === false) setMessage(resolveFailText(r.reason));
    } catch {
      setMessage(resolveFailText('error')); // 화면은 그대로
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="app-boot-overlay" role="alertdialog" aria-label="저장소 잠김">
      <div className="app-boot-box">
        <p>{lockReasonText(status.lockedReason)}</p>
        <p>저장된 데이터는 지우지 않았습니다. 잠긴 동안에는 데이터를 읽거나 저장하지 않습니다.</p>
        {actions.includes('retry') && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { void run(onRetry); }}>다시 시도</button>
        )}
        {onResolve && actions.includes('choose_generation') && (status.lockCandidates ?? []).map((c) => (
          <button key={c.gen} type="button" className="btn" disabled={busy} onClick={() => { void run(() => onResolve({ action: 'choose_generation', gen: c.gen })); }}>
            {`데이터 ${c.gen}번으로 열기 (항목 ${c.items}개 · 마지막 저장 ${candidateTime(c.lastWriteAt)})`}
          </button>
        ))}
        {status.lockKeyRestoreFailed && <p>남겨 둔 열쇠 사본으로 되돌려 봤지만 열리지 않아 원래 설정으로 되돌렸습니다.</p>}
        {onResolve && actions.includes('restore_key') && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { void run(() => onResolve({ action: 'restore_key' })); }}>원래 열쇠로 되돌리기</button>
        )}
        {onResolve && actions.includes('detach') && (
          <button type="button" className="btn" disabled={busy} onClick={() => { void run(() => onResolve({ action: 'detach' })); }}>떼어 두고 새로 시작</button>
        )}
        {message && <p role="status">{message}</p>}
      </div>
    </div>
  );
}
