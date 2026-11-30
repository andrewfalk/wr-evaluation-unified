// 낡은 탭의 자동 새로고침을 멈췄을 때의 안내 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98c, 계획 규칙 7).
// 세대 판독이 흔들려 자동 새로고침이 짧은 시간에 여러 번 되풀이되면 더 새로고침하지 않고 이 안내를 띄운다(새 색·새 클래스 없이
// 부팅 안내와 같은 겉모양).
import { LOCAL_DATA_STALE_MESSAGE } from '../core/storage/localDataGate';
import { reloadPage } from '../platform/reload';

export function StaleLocalDataNotice() {
  return (
    <div className="app-boot-overlay" role="alertdialog" aria-label="새로고침 필요">
      <div className="app-boot-box">
        <p>{LOCAL_DATA_STALE_MESSAGE}</p>
        <button type="button" className="btn btn-primary" onClick={() => reloadPage({ skipUnloadGuard: true })}>새로고침</button>
      </div>
    </div>
  );
}
