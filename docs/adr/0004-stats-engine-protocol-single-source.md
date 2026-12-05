# 0004. 통계 엔진 프로토콜 — 구조는 계약 한 벌에서 만든다

- 상태: **결정됨(2026-12-05, 사용자 — Phase 4 계획 승인)** — 구현 완료(P4-06 #612 · P4-07 #613 · P4-08, 2026-12-06)
- 관련: `docs/REFACTORING_ROADMAP.md` Phase 4 A2(P4-06 ~ P4-09) · 코드 `shared/contracts/statsEngineConstants.ts`·`shared/contracts/statsEngineProtocol.ts`·`scripts/gen-engine-schema.mjs`·`services/stats-engine/schema/`·`services/stats-engine/protocol.py`·`server/src/stats/engine/{protocol,engineLimits,responseSchemas}.ts`

## 배경
서버(Node)는 통계 계산을 Python 엔진(`services/stats-engine`)에 표준 입력 JSON으로 맡긴다. 요청의 모양(봉투 6종)과 입력 상한 · 프로토콜 버전을 두 언어가 따로 적고 있었다 — 서버는 TypeScript 상수와 interface, Python은 jsonschema dict와 숫자 상수. 값을 맞추는 일은 대조 시험(정규식으로 Python 소스를 읽음)에 기대고 있었고, 서버 코드 한 곳에는 옛 버전 숫자가 남아 있었다. 한쪽만 바뀌면 서버가 통과시킨 정상 요청을 엔진이 거부한다.

## 선택지
1. **계약 한 벌에서 생성(채택)** — 상수와 요청 구조를 `@wr/contracts`에 적고, 생성기가 엔진이 읽는 JSON Schema를 만든다.
2. 지금처럼 두 벌 + 대조 시험 강화 — 고칠 곳이 계속 두 곳이고, 대조 시험이 모양 전체를 보기 어렵다.
3. Python 스키마를 정본으로 두고 TypeScript를 생성 — 서버 쪽이 먼저 바뀌는 일이 많고, 서버 빌드가 Python 파일에 기대게 된다.

## 결정
1을 고른다.

- **한 곳에서 정한다**: 프로토콜 버전과 상한 4개는 `shared/contracts/statsEngineConstants.ts`(import 없음, zod 없음). 서버는 이 값을 같은 이름으로 다시 내보내 쓰고(`ENGINE_PROTOCOL_VERSION` · `MAX_*`), 실행 중에 읽는 것은 이 파일뿐이다.
- **구조만 한 벌**: 요청 봉투 6종의 구조는 `shared/contracts/statsEngineProtocol.ts`(`zod/v4`). 이 파일은 생성기와 시험만 읽는다 — 제품 코드(`src/` · `server/src` · `electron/` · `api/`)는 import하지 않는다(구조 시험으로 잠금). `zod/v4`는 생성기와 시험에서만 쓴다.
- **의미 검증은 양쪽**: method와 모양의 짝, 행 길이 일치, 값 개수 합계 같은 교차 필드 검사는 지금처럼 서버와 Python이 각자 한다(구조 스키마로 표현하지 않는다).
- **응답은 TypeScript zod**: 엔진 응답의 모양은 서버 `responseSchemas.ts`가 검증한다(생성 대상이 아니다).
- **생성물**: `scripts/gen-engine-schema.mjs`가 `services/stats-engine/schema/`에 `request.schema.json`(봉투 6종의 `oneOf`, Draft 2020-12) · `limits.json` · `version.json`을 쓰고 커밋한다. Python `protocol.py`는 import 때 이 파일을 읽어 `REQUEST_SCHEMA` · 상한 · `PROTOCOL_VERSION`을 만들고, `analyze.py`는 그 버전을 쓴다. Python 소스에는 스키마 dict · `const` · 숫자 상한이 없다(시험으로 잠금).
- **동등성의 범위**: 계약의 판정이 Python과 같아야 하는 범위는 "서버가 실제로 직렬화할 수 있는 요청" — JavaScript의 유한한 수로 표현되는 값까지다. 그 밖(JavaScript가 읽으면 무한대가 되는 아주 큰 정수 토큰 등)은 서버가 만들 수 없는 입력이라 대상이 아니고, Python의 판정(상한 없는 `integer`)은 생성 스키마에서도 그대로다. 계약은 정수를 "정수 값인 유한한 수 + 하한"으로(zod 정수 형식의 안전 정수 경계를 쓰지 않는다), 문자열 길이를 코드 포인트로 검사하고, 생성기가 표식을 `integer` · `maxLength`로 바꾼다 — 생성물에서 경계를 지워 맞추지 않는다.
- **전환의 증명**: 전환 전(P4-07)에 생성 스키마가 옛 dict와 키 순서 · 값 타입까지 같고, 요청 말뭉치의 거부 사례 전부에서 엔진의 오류 코드와 문구가 글자까지 같음을 보였다. 문구는 말뭉치(`services/stats-engine/fixtures/protocol-corpus.json`)에 기대값으로 남아 전환 뒤에도 지킨다.

## 바꾸는 순서
요청 모양 · 상한 · 버전을 바꿀 때:
1. 계약(`statsEngineProtocol.ts`)과 상수(`statsEngineConstants.ts`)를 고친다 — 모양을 바꾸면 버전 상수도 올린다.
2. `npm run gen:engine-schema`로 생성물을 다시 만든다(계약 dist를 먼저 빌드한다).
3. `npm run verify:engine-schema`(`npm run check` 단계)로 생성물 = 계약을 확인하고, 말뭉치 · 엔진 시험을 고친다.

생성물의 `const`와 `version.json`은 버전 상수에서 나오므로 버전만 따로 올리는 길은 없다. 생성물을 손으로 고치면 `verify:engine-schema`가 실패한다. 엔진 구현 버전(`server/src/stats/queue/runManifest.ts`의 `STATS_ENGINE_VERSION`, 캐시 무효화용)은 지금처럼 따로 올린다.

## 결과
- 할 일: P4-06(상수 · 계약 파일) · P4-07(생성기 · 동등성) · P4-08(Python 전환 · 이 문서) · P4-09(시험 속 버전 리터럴).
- 하지 않는 일: 응답 스키마 생성, 의미 검증의 한 벌화, zod 4로의 전체 계약 이전(계획 결정 — `zod/v4`는 묶여 있는 하위 경로만 쓴다).
