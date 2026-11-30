// 설정 창 "이 브라우저의 데이터" 구역 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98e). 표시 조건·문구는 localDataText.ts.
// 탭 사이 잠금(Web Locks)이 없는 브라우저에서는 버튼 대신 브라우저의 사이트 데이터 삭제를 쓰라는 안내를 둔다(삭제는 잠금이
// 있어야 한다 — 계획 규칙 5). 새 색·새 클래스 없이 기존 구역·도움말·위험 동작 버튼 스타일을 쓴다.
import { canClearLocalBrowserData } from '../../storage/localDataClear';
import { localDataText } from './localDataText';

export function LocalDataSection({ onClear }: { onClear: () => void }) {
  const text = localDataText();
  return (
    <div className="settings-section modal-section pattern-surface">
      <div className="settings-section-title">{text.sectionTitle}</div>
      <div className="settings-help-text">{text.description}</div>
      {canClearLocalBrowserData() ? (
        <div className="settings-inline-actions">
          <button className="btn btn-danger btn-sm" onClick={onClear}>{text.button}</button>
        </div>
      ) : (
        <div className="settings-help-text">{text.unavailable}</div>
      )}
    </div>
  );
}
