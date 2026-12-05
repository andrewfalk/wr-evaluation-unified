// 통계 엔진(services/stats-engine) 요청 구조 계약 — 한 벌(REFACTORING_ROADMAP Phase 4, P4-06).
//
// 요청 봉투 6종을 services/stats-engine/protocol.py의 REQUEST_SCHEMA(jsonschema dict)와 같은 구조로 적는다:
// 닫힌 객체, 같은 필수 · 선택 필드, 같은 경계(minLength · minItems · maxItems · minimum · exclusiveMinimum ·
// maximum), 필드 선언 순서 = dict의 properties 순서. 상한 값은 statsEngineConstants.ts에서 가져온다.
// 구조만 다룬다 — method와 모양의 짝 같은 의미 검증은 Node(서버)와 Python이 각자 한다.
//
// `zod/v4`를 쓰는 이 파일은 스키마 생성기와 시험만 읽는다. 제품 코드(src/ · server/src)는 import하지 않는다
// (__tests__/statsEngineSchemaImportLock.test.ts가 잠근다) — 서버는 zod 없는 statsEngineConstants.ts만 읽는다.
// index 배럴에도 넣지 않는다.
//
// 판정이 Python과 같아야 하는 범위는 "서버가 실제로 직렬화할 수 있는 요청" — JavaScript의 유한한 수로
// 표현되는 값까지다. 그 밖(JavaScript가 읽으면 무한대가 되는 아주 큰 정수 토큰 등)은 서버가 만들 수 없는
// 입력이라 대상이 아니다.
//
// zod의 판정과 JSON Schema 키워드의 뜻이 다른 두 곳은 표식을 붙이고 직접 검사한다. 생성기는 표식을
// JSON Schema 키워드로 바꾼다(ENGINE_SCHEMA_MARKERS).
//   - 정수: zod의 정수 형식은 안전 정수 경계(±2^53−1)를 붙인다. Python jsonschema의 `integer`(하한만)와
//     판정이 갈리므로 "정수 값인 유한한 수 + 하한"으로 검사한다(2^53도 받는다). 표식 → `type: "integer"`.
//   - 문자열 최대 길이: zod의 `max`는 UTF-16 코드 단위를 센다. JSON Schema의 `maxLength`는 코드 포인트를
//     센다(이모지 하나 = 1). 코드 포인트로 검사한다. 표식 → `maxLength`.
import { z } from 'zod/v4';
import {
  MAX_SPLINE_CONTRAST_POINTS,
  MAX_STRING_LENGTH,
  MAX_VALUES_PER_VARIABLE,
  STATS_ENGINE_PROTOCOL_VERSION,
} from './statsEngineConstants';

/** 계약이 직접 검사하고 생성기가 JSON Schema 키워드로 바꾸는 표식(메타데이터 키). */
export const ENGINE_SCHEMA_MARKERS = {
  /** 값 true — 생성기가 `type: "integer"`로 바꾼다. */
  integer: 'x-engine-integer',
  /** 값 n — 생성기가 `maxLength: n`으로 바꾼다. */
  maxLength: 'x-engine-max-length',
} as const;

/** Python `{"type": "integer", "minimum": n}`과 같은 판정 — 정수 값인 유한한 수, 하한만. */
function engineInteger(minimum: number) {
  return z
    .number()
    .min(minimum)
    .refine((value) => Number.isInteger(value), { message: 'expected an integer' })
    .meta({ [ENGINE_SCHEMA_MARKERS.integer]: true });
}

function codePointLengthAtMost(value: string, max: number): boolean {
  if (value.length <= max) return true; // 코드 포인트 수 ≤ UTF-16 코드 단위 수
  let count = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    // 짝을 이룬 서로게이트(상위 + 하위)는 코드 포인트 하나. 짝 없는 서로게이트는 하나로 센다(Python과 같다).
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i += 1;
    }
    count += 1;
    if (count > max) return false;
  }
  return true;
}

/** Python `{"type": "string", "maxLength": n}`과 같은 판정 — 코드 포인트 수로 센다. */
function engineStringMaxLength(maxLength: number) {
  return z
    .string()
    .refine((value) => codePointLengthAtMost(value, maxLength), { message: `expected at most ${maxLength} characters` })
    .meta({ [ENGINE_SCHEMA_MARKERS.maxLength]: maxLength });
}

const protocolVersion = z.literal(STATS_ENGINE_PROTOCOL_VERSION);
const nonEmptyString = z.string().min(1);
const numberArray = z.array(z.number());
const label = z.union([z.string(), z.boolean()]);

// protocol.py BIVARIATE_METHODS · _CORRELATION_MATRIX_METHODS · _REGRESSION_FAMILIES ·
// _REGRESSION_COVARIANCE_TYPES와 같은 값 · 같은 순서.
const BIVARIATE_METHODS = [
  'welch_t', 'mann_whitney', 'anova', 'kruskal_wallis',
  'chi_square', 'fisher_exact',
  'pearson_correlation', 'spearman_correlation',
] as const;
const CORRELATION_MATRIX_METHODS = ['pearson_correlation', 'spearman_correlation'] as const;
const REGRESSION_FAMILIES = ['gaussian', 'binomial'] as const;
const REGRESSION_COVARIANCE_TYPES = ['hc3', 'cluster'] as const;

// y · X — 회귀 · 회귀 진단 · 예측이 같은 규칙.
const responseVector = z.array(z.number()).max(MAX_VALUES_PER_VARIABLE);
const designMatrix = z.array(numberArray).max(MAX_VALUES_PER_VARIABLE);
const columnNames = z.array(nonEmptyString);

export const StatsEngineVariablesRequestSchema = z.strictObject({
  protocolVersion,
  variables: z.array(
    z.strictObject({
      key: nonEmptyString,
      kind: z.enum(['continuous', 'discrete']),
      values: z
        .array(z.union([z.number(), engineStringMaxLength(MAX_STRING_LENGTH), z.boolean()]))
        .max(MAX_VALUES_PER_VARIABLE),
      personCount: engineInteger(0).optional(),
    }),
  ),
});

export const StatsEngineBivariateRequestSchema = z.strictObject({
  protocolVersion,
  bivariate: z.strictObject({
    method: z.enum(BIVARIATE_METHODS),
    groups: z
      .array(
        z.strictObject({
          label,
          values: numberArray,
        }),
      )
      .min(2)
      .optional(),
    table: z.array(z.array(engineInteger(0))).optional(),
    rowLabels: z.array(label).optional(),
    colLabels: z.array(label).optional(),
    x: numberArray.optional(),
    y: numberArray.optional(),
  }),
});

export const StatsEngineCorrelationMatrixRequestSchema = z.strictObject({
  protocolVersion,
  correlationMatrix: z.strictObject({
    method: z.enum(CORRELATION_MATRIX_METHODS),
    variables: z
      .array(
        z.strictObject({
          key: nonEmptyString,
          values: z.array(z.number().nullable()).max(MAX_VALUES_PER_VARIABLE),
        }),
      )
      .min(3),
  }),
});

export const StatsEngineRegressionRequestSchema = z.strictObject({
  protocolVersion,
  regression: z.strictObject({
    family: z.enum(REGRESSION_FAMILIES),
    y: responseVector,
    X: designMatrix,
    columnNames,
    covariance: z.strictObject({
      type: z.enum(REGRESSION_COVARIANCE_TYPES),
      groups: z.array(z.string()).optional(),
    }),
    splineContrasts: z
      .array(
        z.strictObject({
          variableKey: nonEmptyString,
          contrastMatrix: z.array(numberArray).max(MAX_SPLINE_CONTRAST_POINTS),
        }),
      )
      .optional(),
  }),
});

export const StatsEngineRegressionDiagnosticsRequestSchema = z.strictObject({
  protocolVersion,
  regressionDiagnostics: z.strictObject({
    family: z.enum(REGRESSION_FAMILIES),
    y: responseVector,
    X: designMatrix,
    columnNames,
    beta: numberArray,
    sampledRowIndices: z.array(engineInteger(0)),
  }),
});

export const StatsEnginePredictionRequestSchema = z.strictObject({
  protocolVersion,
  prediction: z.strictObject({
    y: responseVector,
    X: designMatrix,
    columnNames,
    groups: z.array(nonEmptyString),
    outerFoldCount: engineInteger(1),
    outerFolds: z.array(z.array(engineInteger(0))),
    config: z.strictObject({
      innerFolds: engineInteger(1),
      lambdaGrid: z.array(z.number().gt(0)).min(1),
      bootstrapReplicates: engineInteger(0),
      bootstrapMinValidRate: z.number().min(0).max(1),
      cvMinValidRepeats: engineInteger(0),
      aucCiReplicates: engineInteger(0),
      samplerSeed: nonEmptyString,
      representativeRepeat: engineInteger(1),
    }),
  }),
});

/** 요청 봉투 6종 — protocol.py REQUEST_SCHEMA의 `oneOf` 순서 그대로(생성기가 이 순서로 묶는다). */
export const STATS_ENGINE_REQUEST_ENVELOPES = [
  StatsEngineVariablesRequestSchema,
  StatsEngineBivariateRequestSchema,
  StatsEngineCorrelationMatrixRequestSchema,
  StatsEngineRegressionRequestSchema,
  StatsEngineRegressionDiagnosticsRequestSchema,
  StatsEnginePredictionRequestSchema,
] as const;

/**
 * 요청 전체. 봉투마다 필수 키(`variables` · `bivariate` · …)가 다르고 모두 닫힌 객체라 둘 이상에 맞는 요청은
 * 없다 — 이 union(하나라도 맞으면 통과)의 판정은 dict의 `oneOf`(꼭 하나만 맞아야 통과)와 같다.
 */
export const StatsEngineRequestSchema = z.union(STATS_ENGINE_REQUEST_ENVELOPES);

export type StatsEngineRequestEnvelope = z.input<typeof StatsEngineRequestSchema>;
export type StatsEngineVariablesRequest = z.input<typeof StatsEngineVariablesRequestSchema>;
export type StatsEngineBivariateRequest = z.input<typeof StatsEngineBivariateRequestSchema>;
export type StatsEngineCorrelationMatrixRequest = z.input<typeof StatsEngineCorrelationMatrixRequestSchema>;
export type StatsEngineRegressionRequest = z.input<typeof StatsEngineRegressionRequestSchema>;
export type StatsEngineRegressionDiagnosticsRequest = z.input<typeof StatsEngineRegressionDiagnosticsRequestSchema>;
export type StatsEnginePredictionRequest = z.input<typeof StatsEnginePredictionRequestSchema>;
