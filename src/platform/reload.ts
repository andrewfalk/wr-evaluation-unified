// 페이지 새로고침 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98a). 화면 코드는 window.location.reload()를 직접 부르지 않고
// 이 함수를 부른다(새로고침 버튼 세 곳, 이 브라우저의 데이터 삭제 뒤·다른 탭의 삭제를 안 탭의 새로고침).
// 플랫폼 계층 규칙대로 모듈 로드 때 값을 굳히지 않는다 — 부를 때 window.location을 읽는다. jsdom에는 location.reload가 없어
// 테스트는 setReloadImplementation()으로 바꿔 끼운다(되돌릴 때 null).
// 다른 탭의 삭제를 안 낡은 탭의 강제 새로고침은 skipUnloadGuard로 미저장 초안 경고(beforeunload)를 건너뛴다(P2-98c, 계획 규칙 7
// — 그 데이터는 다른 탭에서 지우기로 한 것이다). 경고 쪽(useUnsavedDraftGuard)이 isUnloadGuardSuppressed()로 본다.

type ReloadImplementation = () => void;

let implementation: ReloadImplementation | null = null;
let unloadGuardSuppressed = false;

export interface ReloadOptions {
  /** 미저장 초안 경고를 띄우지 않는다(낡은 탭의 강제 새로고침에만). */
  skipUnloadGuard?: boolean;
}

/** 지금 페이지를 새로 고친다. */
export function reloadPage(options: ReloadOptions = {}): void {
  if (options.skipUnloadGuard === true) unloadGuardSuppressed = true;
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

/** 이 페이지가 미저장 초안 경고를 건너뛰는 새로고침을 시작했는가. */
export function isUnloadGuardSuppressed(): boolean {
  return unloadGuardSuppressed;
}

/** 테스트용 — 바꿔 끼운 함수와 경고 건너뛰기 표식을 되돌린다. */
export function resetReloadForTests(): void {
  implementation = null;
  unloadGuardSuppressed = false;
}
