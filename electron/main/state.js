'use strict';
// electron/main/state.js — 메인 프로세스 묶음 사이에 공유하는 상태 한 곳(REFACTORING_ROADMAP Phase 3 P3-05)
// 값이 바뀌어도 모든 묶음이 같은 값을 보도록 객체 하나의 속성으로 둔다(구조 분해해서 쓰지 않는다).
// 업데이터의 단계·실패 집계·메뉴 라벨은 여기 두지 않는다(업데이터 묶음의 모듈 변수 — updaterWiring.test.js가 그 이름으로 실행한다).
module.exports = {
  /**
   * 메인 창(BrowserWindow). 처음 만들기 전에는 undefined, 창이 닫히면 null — 다시 활성화(activate)는 null일 때만 새로
   * 만든다(시작부가 끝나기 전의 activate가 창을 하나 더 만들지 않게).
   */
  mainWindow: undefined,
  /** 렌더러가 'set-access-token'으로 알려 준 액세스 토큰(메모리에만) — 감사 장치 등록·서명, 이관 관문 */
  accessToken: null,
  /** 미저장 종합소견 편집 draft 여부 — 창 닫기·새로고침·업데이트 설치 확인이 참조 */
  hasUnsavedDraft: false,
  /** 통계분석 워크벤치 메뉴 가용성 — 렌더러가 알려 준다(기본 숨김) */
  statsAvailable: false,
  /** 메뉴 전체를 다시 그리는 함수 — 창을 만들 때 등록, 그 창이 닫히면 null */
  rebuildAppMenu: null,
};
