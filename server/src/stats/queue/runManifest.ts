// PR0-C §1.2/§E — run manifest 조립. 새 DB 테이블에 저장하지 않는다(§Context 확정사항 2) —
// 매 /preview 응답 본문에 이 전체를 stamp하고, 감사로그(audit_logs.extra)에도 provenance로
// 남긴다.
import { randomUUID } from 'crypto';
import { DETERMINISTIC_MIGRATION_VERSION } from '@wr/analytics-core/migration/deterministicMigrate';
import type {
  RunManifest,
  StatsRunManifestCancelled,
  StatsRunManifestFailed,
  StatsRunManifestPending,
  StatsRunManifestSucceeded,
} from '@wr/contracts';
import { SERIALIZER_VERSION } from '../../canonicalSerializer';
import { ESTIMABILITY_POLICY_VERSION, INFERENCE_GATE_POLICY_VERSION } from '../policy/policy';
import { INTEGRATED_CATALOG_VERSION } from '../catalog/version';

// PR3-A — Python subprocess 엔진이 이변량 8종을 지원하게 됐다(services/stats-engine
// /bivariate.py, protocolVersion 2).
// PR3-B — protocolVersion 3(히스토그램·박스플롯·상관행렬 추가, 계획서 §2/§3/§4).
// PR3-B 후속(A안) — histogram.py의 bin 개수(Freedman-Diaconis/Sturges) 계산 기준을
// 행 수에서 personCount(요청에 새로 추가된 선택 필드)로 바꿨다. 통신 규격 자체(요청/
// 응답 shape)는 안 바뀌었으므로 protocolVersion은 그대로 3이지만, 같은 recipe/데이터로
// 이전에 캐시된 histogram 결과(옛 bin 개수 기준)를 새 계산 결과와 구분해야 하므로 이
// 엔진 구현 버전은 반드시 올린다(캐시 무효화 목적 — stats/queue/executionDigest.ts가 이 값을
// digest 입력에 직접 포함한다).
// PR4-A1 — regression 요청 shape 추가로 stats-engine 프로토콜이 protocolVersion 3→4로
// 올라간다(services/stats-engine/protocol.py, analyze.py) — 엔진 버전도 함께 범프.
// PR4-A2 — splineContrasts/regressionDiagnostics shape 추가로 protocolVersion이
// 4→5로 다시 올라간다 — 엔진 버전도 함께 범프.
// PR4-B2 — prediction shape 추가로 protocolVersion이 5→6으로 다시 올라간다 —
// 엔진 버전도 함께 범프.
// Phase 4 P4-08부터 프로토콜 버전은 shared/contracts/statsEngineConstants.ts 한 곳에서 정한다(docs/adr/0004) —
// 그 값을 올릴 때 이 엔진 버전도 함께 올린다.
export const STATS_ENGINE_VERSION = 'v7-prediction';

export interface BuildRunManifestInput {
  recipeDigest: string;
  sourceDigest: string;
  resultDigest: string;
  snapshotAsOf: string;
  formulaPolicies: Record<string, string>;
  // PR3-A — 신규, RunManifestSchema에선 optional이지만(구버전 저장결과 재파싱 호환)
  // 여기 buildRunManifest()는 항상 채운다 — 새로 만드는 manifest는 전부 신버전이므로.
  // PR4-A1 — 'regression' 추가. PR4-B2 — 'prediction' 추가.
  analysisMode: 'descriptive' | 'bivariate' | 'correlation_matrix' | 'regression' | 'prediction';
  // PR4-B1 — admission이 queued 행 INSERT 시점에 발급한 analysisRunId를 finishRun이
  // succeeded로 종결할 때도 그대로 유지하기 위한 오버라이드. 생략 시 기존처럼 새로 발급
  // (sync 억제/캐시-무관 경로 전부 무수정 호환).
  analysisRunId?: string;
}

export function buildRunManifest(input: BuildRunManifestInput): RunManifest {
  return {
    analysisRunId: input.analysisRunId ?? randomUUID(),
    snapshotAsOf: input.snapshotAsOf,
    recipeDigest: input.recipeDigest,
    sourceDigest: input.sourceDigest,
    resultDigest: input.resultDigest,
    // catalogVersion/extractorVersion은 현재 같은 값을 재사용한다 — 카탈로그 정의와
    // extractor 구현이 1:1로 묶인 단일 단위이기 때문(§E). 필드는 독립적으로 유지해
    // 나중에 실제로 분리해야 하는 상황이 생겨도 이름을 안 바꿔도 되게 한다.
    catalogVersion: INTEGRATED_CATALOG_VERSION,
    extractorVersion: INTEGRATED_CATALOG_VERSION,
    migrationVersion: DETERMINISTIC_MIGRATION_VERSION,
    formulaPolicies: input.formulaPolicies,
    estimabilityPolicyVersion: ESTIMABILITY_POLICY_VERSION,
    engineVersion: STATS_ENGINE_VERSION,
    serializerVersion: SERIALIZER_VERSION,
    inferenceGatePolicyVersion: INFERENCE_GATE_POLICY_VERSION,
    analysisMode: input.analysisMode,
  };
}

// PR1 §4.5 — stats_runs.manifest 컬럼 저장용 discriminated union 헬퍼. 기존
// buildRunManifest()/RunManifestSchema는 그대로 두고(§4.5 — 이미 배포된 /preview·성공
// /analyze HTTP 계약을 약화시키지 않는다), 저장 계층에서만 outcome 태그를 씌운다.
export function toStatsRunManifestSucceeded(manifest: RunManifest): StatsRunManifestSucceeded {
  return { ...manifest, outcome: 'succeeded' };
}

export interface BuildFailedStatsRunManifestInput {
  recipeDigest: string;
  sourceDigest: string;
  snapshotAsOf: string;
  formulaPolicies: Record<string, string>;
  // PR4-B2 — 'prediction' 추가(buildRunManifest와 동일 원칙 — pending/failed/cancelled
  // 3곳이 이 타입 하나를 공유한다).
  analysisMode: 'descriptive' | 'bivariate' | 'correlation_matrix' | 'regression' | 'prediction';
  // PR4-B1 — buildRunManifest와 동일한 오버라이드 원칙.
  analysisRunId?: string;
}

// 실패 행의 manifest는 resultDigest 필드 자체가 없다(null이 아니라 생략) — 계산 결과가
// 없으므로 정의 불가능한 필드를 억지로 채우지 않는다.
export function buildFailedStatsRunManifest(input: BuildFailedStatsRunManifestInput): StatsRunManifestFailed {
  return {
    analysisRunId: input.analysisRunId ?? randomUUID(),
    snapshotAsOf: input.snapshotAsOf,
    recipeDigest: input.recipeDigest,
    sourceDigest: input.sourceDigest,
    catalogVersion: INTEGRATED_CATALOG_VERSION,
    extractorVersion: INTEGRATED_CATALOG_VERSION,
    migrationVersion: DETERMINISTIC_MIGRATION_VERSION,
    formulaPolicies: input.formulaPolicies,
    estimabilityPolicyVersion: ESTIMABILITY_POLICY_VERSION,
    engineVersion: STATS_ENGINE_VERSION,
    serializerVersion: SERIALIZER_VERSION,
    inferenceGatePolicyVersion: INFERENCE_GATE_POLICY_VERSION,
    analysisMode: input.analysisMode,
    outcome: 'failed',
  };
}

// PR4-B1 — admission이 queued 행을 INSERT하는 순간 채우는 manifest(manifest 컬럼은
// NOT NULL). buildFailedStatsRunManifest와 shape이 같고 outcome만 다르다 — 별도
// input 타입을 두지 않고 재사용한다.
export type BuildPendingStatsRunManifestInput = BuildFailedStatsRunManifestInput;

export function buildPendingStatsRunManifest(input: BuildPendingStatsRunManifestInput): StatsRunManifestPending {
  return {
    analysisRunId: input.analysisRunId ?? randomUUID(),
    snapshotAsOf: input.snapshotAsOf,
    recipeDigest: input.recipeDigest,
    sourceDigest: input.sourceDigest,
    catalogVersion: INTEGRATED_CATALOG_VERSION,
    extractorVersion: INTEGRATED_CATALOG_VERSION,
    migrationVersion: DETERMINISTIC_MIGRATION_VERSION,
    formulaPolicies: input.formulaPolicies,
    estimabilityPolicyVersion: ESTIMABILITY_POLICY_VERSION,
    engineVersion: STATS_ENGINE_VERSION,
    serializerVersion: SERIALIZER_VERSION,
    inferenceGatePolicyVersion: INFERENCE_GATE_POLICY_VERSION,
    analysisMode: input.analysisMode,
    outcome: 'pending',
  };
}

// PR4-B1 — finishRun이 취소로 종결할 때 쓰는 manifest. pending/failed와 shape 동일.
export type BuildCancelledStatsRunManifestInput = BuildFailedStatsRunManifestInput;

export function buildCancelledStatsRunManifest(input: BuildCancelledStatsRunManifestInput): StatsRunManifestCancelled {
  return {
    analysisRunId: input.analysisRunId ?? randomUUID(),
    snapshotAsOf: input.snapshotAsOf,
    recipeDigest: input.recipeDigest,
    sourceDigest: input.sourceDigest,
    catalogVersion: INTEGRATED_CATALOG_VERSION,
    extractorVersion: INTEGRATED_CATALOG_VERSION,
    migrationVersion: DETERMINISTIC_MIGRATION_VERSION,
    formulaPolicies: input.formulaPolicies,
    estimabilityPolicyVersion: ESTIMABILITY_POLICY_VERSION,
    engineVersion: STATS_ENGINE_VERSION,
    serializerVersion: SERIALIZER_VERSION,
    inferenceGatePolicyVersion: INFERENCE_GATE_POLICY_VERSION,
    analysisMode: input.analysisMode,
    outcome: 'cancelled',
  };
}
