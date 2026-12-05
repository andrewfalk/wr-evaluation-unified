// stats-engine 입력 상한 네 개. 값은 @wr/contracts/statsEngineConstants 한 곳에서 정하고 여기서는 같은
// 이름으로 다시 내보낸다(REFACTORING_ROADMAP Phase 4, P4-06). services/stats-engine/protocol.py의 같은 이름
// 상수와 값이 같아야 한다(대조 시험: __tests__/engineLimits.consistency.test.ts). 환경 변수로 바꿀 수 없다 —
// Node 쪽만 바뀌면 Python의 요청 스키마와 어긋나 "상한을 올렸을 뿐인데 정상 요청이 PROCESS_ERROR로 끝나는"
// 결함이 생긴다. 바꾸려면 상수 파일과 Python을 함께 고쳐 다시 배포한다.
// MAX_SPLINE_CONTRAST_POINTS는 spline 부분효과 그리드 상한(PR4-A2 계획서 §2 "예측 그리드(약 40점)").
export {
  MAX_VALUES_PER_VARIABLE,
  MAX_TOTAL_VALUES,
  MAX_STRING_LENGTH,
  MAX_SPLINE_CONTRAST_POINTS,
} from '@wr/contracts/statsEngineConstants';
// Table1 스트라티피케이션 — 그룹(열) 개수 상한. total 그룹이 이미 전체 rows를
// 담고 나머지 그룹은 그걸 파티션할 뿐이라 그룹 수 자체는 페이로드 크기에 거의
// 영향이 없다(변수당 전송량은 그룹 수와 무관하게 약 2×관측수 — MAX_TOTAL_VALUES가
// 이미 방어). 이 상한은 표 폭(UX) 방어 목적이다. Python protocol.py와 동기화할
// 필요 없음(엔진에 그룹 개념 자체가 없다).
export const MAX_STRATIFY_GROUPS = 20;
