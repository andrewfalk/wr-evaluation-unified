// 통계 엔진(services/stats-engine) 프로토콜 상수 — 한 곳에서 정한다(REFACTORING_ROADMAP Phase 4, P4-06).
//
// 이 파일은 zod를 import하지 않는다. 서버가 실행 중에 읽는 것은 이 상수뿐이고(stats/engine/protocol.ts ·
// engineLimits.ts가 같은 이름으로 다시 내보낸다), 요청 구조(statsEngineProtocol.ts — `zod/v4`)는 스키마
// 생성기와 시험만 읽는다. 둘 다 index 배럴에 넣지 않는다.
//
// 값을 바꿀 때는 이 파일과 statsEngineProtocol.ts를 함께 고치고 Python 쪽(services/stats-engine/protocol.py)과
// 맞춘다 — Python이 생성 스키마를 읽게 되기 전(P4-08)까지는 stats/engine/__tests__/engineLimits.consistency.test.ts가
// 두 쪽의 상한 값을 대조한다.

/** 요청 · 응답 봉투의 `protocolVersion`. */
export const STATS_ENGINE_PROTOCOL_VERSION = 6;

/** 변수 하나(또는 회귀 · 예측의 y · X 행)의 값 개수 상한 — 요청 스키마의 `maxItems`. */
export const MAX_VALUES_PER_VARIABLE = 50000;
/** 기술통계 요청에서 모든 변수의 값 개수 합의 상한 — 구조 검증 뒤 의미 검증이 본다. */
export const MAX_TOTAL_VALUES = 350000;
/** 기술통계 값 가운데 문자열의 길이 상한(유니코드 코드 포인트 수) — 요청 스키마의 `maxLength`. */
export const MAX_STRING_LENGTH = 200;
/** 회귀 spline 부분효과 대비행렬의 행(그리드 점) 수 상한 — 요청 스키마의 `maxItems`. */
export const MAX_SPLINE_CONTRAST_POINTS = 60;
