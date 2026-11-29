// 지연 로딩 + 청크 실패 안내 — REFACTORING_ROADMAP Phase 2 P-2a(P2-22), 자리용 안내는 P2-95a.
//
// React.lazy로 나눈 화면은 처음 열 때 별도 JS 청크를 내려받는다. 서버가 새 버전으로 바뀐 뒤에도 열려 있던 탭은 옛
// index.html을 들고 있어, 사라진 옛 해시 청크를 부르면 실패한다(서버는 SPA fallback으로 HTML을 주고 import가 거부됨 —
// 릴리스 게이트 ⑦). 앱에는 오류 경계가 없어 그대로 두면 화면 전체가 멈추므로, 실패하면 그 자리에 "새로고침" 안내를
// 그리는 컴포넌트로 대신한다. 네트워크가 잠깐 끊긴 경우도 같은 안내(새로고침으로 다시 받음).
// React.lazy는 결과를 기억하므로 실패한 뒤에는 새로고침 전까지 다시 열어도 같은 안내를 그린다.
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { reloadPage } from '../../platform/reload';

export const CHUNK_LOAD_FAILED_MESSAGE = '앱이 업데이트되었거나 연결이 끊겨 화면 일부를 불러오지 못했습니다. 새로고침한 뒤 다시 시도하세요.';

// 대신 렌더되므로 원래 컴포넌트가 받을 props를 그대로 받는다 — onClose가 있으면 닫기 버튼도(#302 Codex 권고: 일시 오류일 때
// 새로고침 없이 하던 작업으로 돌아갈 수 있게).
function ChunkLoadFailed({ onClose }: { onClose?: () => void }) {
  return (
    <div className="modal-overlay" role="alertdialog" aria-label="화면을 불러오지 못함">
      <div className="modal">
        <p>{CHUNK_LOAD_FAILED_MESSAGE}</p>
        <div className="modal-actions">
          {typeof onClose === 'function' && (
            <button type="button" className="btn btn-secondary" onClick={onClose}>닫기</button>
          )}
          <button type="button" className="btn btn-primary" onClick={() => reloadPage()}>새로고침</button>
        </div>
      </div>
    </div>
  );
}

// 창이 아닌 자리(작업 단계 안 등)용 — 화면 전체를 덮지 않고 그 자리에 안내와 새로고침 버튼만 그린다.
// 새로고침 버튼의 data-readonly-allow: 읽기 전용 환자의 단계는 클릭을 캡처 단계에서 막는데(StepContent.jsx),
// 이 표시가 있는 요소만 예외라 읽기 전용에서도 눌린다.
function ChunkLoadFailedInline() {
  return (
    <div role="alert" aria-label="화면을 불러오지 못함">
      <p>{CHUNK_LOAD_FAILED_MESSAGE}</p>
      <button type="button" className="btn btn-primary" data-readonly-allow onClick={() => reloadPage()}>새로고침</button>
    </div>
  );
}

export interface LazyWithReloadOptions {
  /** 실패 안내를 그릴 곳 — 'overlay'(기본): 화면을 덮는 창 / 'inline': 컴포넌트가 놓일 자리. */
  placement?: 'overlay' | 'inline';
}

/**
 * React.lazy와 같지만 청크 로드가 실패하면 새로고침 안내를 렌더한다(던지지 않음).
 * `load`는 `{ default: Component }`를 돌려주는 동적 import(이름 있는 export면 `.then(m => ({ default: m.X }))`).
 */
export function lazyWithReload<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  options: LazyWithReloadOptions = {},
): LazyExoticComponent<ComponentType<P>> {
  const Failed = options.placement === 'inline' ? ChunkLoadFailedInline : ChunkLoadFailed;
  return lazy(() => load().catch((error: unknown) => {
    console.warn('[lazy] chunk load failed', error);
    return { default: Failed as ComponentType<P> };
  }));
}
