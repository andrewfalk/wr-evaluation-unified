// PR0-C: 서버 전용 self-contained entry — completion.ts와 동형 패턴(6개 모듈을 side-effect
// import해서 이 번들 안에서 전부 등록시킨다, tsup splitting:false라 entry별로 registry
// 복사본이 분리돼 있기 때문). 클라이언트는 여전히 모듈별 서브패스로만 접근한다 — 이
// 파일을 통해 접근하지 않는다(PR0-B2가 확립한 "클라이언트는 서브패스, 서버는 전용 entry"
// 원칙, completion.ts와 같은 결정 — 되돌리지 않는다).
import './modules/knee/index';
import './modules/shoulder/index';
import './modules/elbow/index';
import './modules/wrist/index';
import './modules/cervical/index';
import './modules/spine/index';
import './modules/job/index';
import './modules/diagnosis/index';
import './modules/patient/index';

import { KNEE_METADATA } from './modules/knee/metadata';
import { SHOULDER_METADATA } from './modules/shoulder/metadata';
import { ELBOW_METADATA } from './modules/elbow/metadata';
import { WRIST_METADATA } from './modules/wrist/metadata';
import { CERVICAL_METADATA } from './modules/cervical/metadata';
import { SPINE_METADATA } from './modules/spine/metadata';
import { JOB_METADATA } from './modules/job/metadata';
import { DIAGNOSIS_METADATA } from './modules/diagnosis/metadata';
import { PATIENT_METADATA } from './modules/patient/metadata';

import { getExtractorForKey } from './analyticsRegistry';
import type { AnalyticsVariableMetadata, ExtractedValue, MigrationResult, RepeatedObservation } from './types';
import type { AnalysisPatient } from './migration/deterministicMigrate';

// 카탈로그 조립은 registry가 아니라 각 모듈의 <X>_METADATA(타입 완전함)를 직접 이어붙인다 —
// registry(analyticsRegistry.ts)의 metadata 필드 타입은 AnalyticsVariableMetadataLike(={key})
// 뿐이라 grain/sensitivity/dependsOn 등 나머지 필드가 사라진다.
export function getFullVariableCatalog(): AnalyticsVariableMetadata[] {
  return [
    ...KNEE_METADATA,
    ...SHOULDER_METADATA,
    ...ELBOW_METADATA,
    ...WRIST_METADATA,
    ...CERVICAL_METADATA,
    ...SPINE_METADATA,
    ...JOB_METADATA,
    ...DIAGNOSIS_METADATA,
    ...PATIENT_METADATA,
  ];
}

type ConcreteExtractorFn = (
  mr: MigrationResult<AnalysisPatient>,
  opts?: Record<string, unknown>,
) => ExtractedValue<unknown>;

type ConcreteRepeatedExtractorFn = (
  mr: MigrationResult<AnalysisPatient>,
  opts?: Record<string, unknown>,
) => RepeatedObservation<unknown>[];

// PR0-B3 Part A — grain별 스칼라/반복 API 오용을 조기에 잡기 위한 lookup. 카탈로그 자체가
// 작아(수십~수백 개) 매 호출마다 재조립해도 비용이 미미하다 — Map을 모듈 전역에 캐시하면
// getFullVariableCatalog()가 side-effect import 순서에 따라 아직 완전하지 않은 시점에
// 캐시가 굳어버릴 위험이 있어 피한다.
function getVariableMetadataMap(): Map<string, AnalyticsVariableMetadata> {
  return new Map(getFullVariableCatalog().map((v) => [v.key, v]));
}

export function getVariableMetadata(key: string): AnalyticsVariableMetadata | undefined {
  return getVariableMetadataMap().get(key);
}

/**
 * key로 등록된 extractor를 찾아 호출한다. registry의 `extractors` 타입은
 * `(...args: never[]) => unknown`이라 반환값만 캐스트해서는 호출 자체가 컴파일되지 않는다
 * (migrationResult가 never에 대입 불가, TS2345) — 함수 자체를 `as unknown as
 * ConcreteExtractorFn`으로 이중 캐스트해야 호출 가능하다. registerAnalyticsModule()이 등록
 * 시점에 key↔함수 존재를 이미 검증하므로, 이 캐스트는 "존재하지 않는 함수를 부르는" 위험은
 * 없고 시그니처 형태만 단언한다(실제 파라미터 개수·형태까지 보장하진 않음 — 그건
 * __tests__/catalog.test.ts가 카탈로그 case grain 키 전부를 순회하며 실측으로 검증한다).
 *
 * PR0-B3 Part A — 반복 grain(diagnosis_side/job/job_diagnosis/task/vibration_interval) 키를
 * 이 함수로 호출하면 그 extractor는 실제로 배열(RepeatedObservation[])을 반환하는데 이
 * 함수는 스칼라 shape을 가정한다 — 조용한 오동작을 막기 위해 grain을 먼저 확인해 명확히
 * throw한다(computeRepeatedVariableValue를 쓰라고 안내).
 */
export function computeVariableValue(
  key: string,
  migrationResult: MigrationResult<AnalysisPatient>,
  opts?: Record<string, unknown>,
): ExtractedValue<unknown> | undefined {
  const found = getExtractorForKey(key);
  if (!found) return undefined;
  const metadata = getVariableMetadata(key);
  if (metadata && metadata.grain !== 'case') {
    throw new Error(
      `computeVariableValue: "${key}"는 grain "${metadata.grain}"(반복 grain)이라 스칼라 API로 호출할 수 없다 — computeRepeatedVariableValue를 쓸 것`,
    );
  }
  const fn = found.extractor as unknown as ConcreteExtractorFn;
  return fn(migrationResult, opts);
}

/** computeVariableValue의 반복 grain 대응 — grain이 'case'면 반대로 거부한다. */
export function computeRepeatedVariableValue(
  key: string,
  migrationResult: MigrationResult<AnalysisPatient>,
  opts?: Record<string, unknown>,
): RepeatedObservation<unknown>[] | undefined {
  const found = getExtractorForKey(key);
  if (!found) return undefined;
  const metadata = getVariableMetadata(key);
  if (metadata && metadata.grain === 'case') {
    throw new Error(
      `computeRepeatedVariableValue: "${key}"는 grain "${metadata.grain}"(스칼라 grain)이라 반복 API로 호출할 수 없다 — computeVariableValue를 쓸 것`,
    );
  }
  const fn = found.extractor as unknown as ConcreteRepeatedExtractorFn;
  return fn(migrationResult, opts);
}

// 카탈로그 버전 — 실행 기록(run manifest)의 catalogVersion/extractorVersion으로 함께 쓰이고 서버 실행 캐시 키
// (server/src/stats/queue/executionDigest.ts)에 들어간다. 카탈로그 정의(메타데이터)나 extractor 로직이 바뀌면
// 앞 번호를 올리고(v<번호>-<짧은 이름>) docs/CATALOG_CHANGELOG.md에 무엇이 왜 바뀌었는지 적은 뒤
// `npm run catalog:snapshot`으로 catalog.digest.json을 다시 만든다. 지금까지의 이력도 그 문서에 있다.
// 가드: __tests__/catalogVersion.guard.test.ts(지문 = 파일)와 `npm run verify:catalog-version`(기준 커밋과 견줘
// 지문이 달라졌는데 버전이 그대로면 실패 — `npm run check`의 한 단계).
export const CATALOG_VERSION = 'v31-knee-load-weighted-cumulative';

// PR4-B2 — outcome 명세(계획서 §2단계). 서버 검증(server/src/stats/recipe/validate)과 클라이언트
// 선택지(RecipePanel.jsx, 카탈로그 DTO의 predictionOutcomeLevels/predictionEventLevels)가
// 공유하는 단일 진실원이다. getCategoricalOrder에는 등록하지 않는다(association의
// 기준레벨·이변량 축 순서에 영향 주지 않는다 — association 동작 불변 원칙).
export interface PredictionOutcomeSpec {
  levels: readonly string[];
  eventLevels: readonly string[];
}

export const PREDICTION_OUTCOME_SPECS: Readonly<Record<string, PredictionOutcomeSpec>> = {
  'diagnosis.rollup.anyHighRelatedness': { levels: ['true', 'false'], eventLevels: ['true'] },
  // 레벨은 diagnosis/extractors.ts의 AssessmentStatusResult('high'|'low'|'blank'|'invalid'
  // 중 관측 가능한 값 집합)에서 파생한다 — 값 집합이 어긋나면 테스트가 실패하도록 둔다.
  'diagnosis.assessment.status': { levels: ['high', 'low'], eventLevels: ['high', 'low'] },
};

// PR4-B2 — 계획서 §0단계 "derived predictor는 PREDICTION_REVIEWED_DERIVED_PREDICTORS에
// 명시한다". getIntegratedCatalog() 기동 검사 4가 predictionRole==='predictor'·
// provenance==='derived'인 카탈로그 변수가 전부 이 목록에 있는지 확인한다(§2단계 검사 4).
export const PREDICTION_REVIEWED_DERIVED_PREDICTORS: ReadonlySet<string> = new Set([
  'patient.identity.bmi',
  'patient.identity.ageAtInjury',
  'job.rollup.longestTenureYears',
  'diagnosis.rollup.hasKnee',
  'diagnosis.rollup.hasWrist',
  'diagnosis.rollup.hasElbow',
  'diagnosis.rollup.hasShoulder',
  'diagnosis.rollup.hasSpine',
  'diagnosis.rollup.hasCervical',
  // 어깨·경추 case grain 합계(2026-10-02). 평가자 판정의 근거 입력값이라 "판정 일관성 점검"
  // 용도로만 허용한다(각 metadata.ts 주석 참고).
  'shoulder.case.sumOverheadHours',
  'shoulder.case.sumRepetitiveMediumHours',
  'shoulder.case.sumRepetitiveFastHours',
  'shoulder.case.sumHeavyLoadHoursPerDay',
  'shoulder.case.sumVibrationHours',
  'cervical.case.maxJobCumulativeKgHours',
  'cervical.case.totalNonNeutralHoursPerDay',
  // 무릎 case grain 집계(2026-10-03 합계, 2026-10-08 쪼그려앉기를 기간 가중평균·누적으로 교체). 어깨·경추
  // 합계와 같은 용도(판정 일관성 점검)로만 허용.
  'knee.case.weightedSquattingMinutesPerDay',
  'knee.case.cumulativeSquattingHours',
  'knee.case.weightedDailyLoadKg',
  'knee.case.cumulativeLoadTon',
]);
