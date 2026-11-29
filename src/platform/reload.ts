// 페이지 새로고침 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98a). 화면 코드는 window.location.reload()를 직접 부르지 않고
// 이 함수를 부른다(새로고침 버튼 세 곳, 이 브라우저의 데이터 삭제 뒤·다른 탭의 삭제를 안 탭의 새로고침).
// 플랫폼 계층 규칙대로 모듈 로드 때 값을 굳히지 않는다 — 부를 때 window.location을 읽는다. jsdom에는 location.reload가 없어
// 테스트는 setReloadImplementation()으로 바꿔 끼운다(되돌릴 때 null).

type ReloadImplementation = () => void;

let implementation: ReloadImplementation | null = null;

/** 지금 페이지를 새로 고친다. */
export function reloadPage(): void {
  if (implementation) {
    implementation();
    return;
  }
  window.location.reload();
}

/** 테스트용 — 새로고침 대신 부를 함수(null이면 실제 새로고침). */
export function setReloadImplementation(next: ReloadImplementation | null): void {
  implementation = next;
}
