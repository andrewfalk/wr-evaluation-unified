// 서버가 보내는 통계 엔진 요청 ↔ 요청 계약(@wr/contracts/statsEngineProtocol) (REFACTORING_ROADMAP Phase 4, P4-06).
//   - 서버가 쓰는 프로토콜 버전 · 상한 네 개는 상수 파일(@wr/contracts/statsEngineConstants)의 값을 같은 이름으로
//     다시 내보낸 것이다.
//   - G6 골든(확장 포함)의 요청을 서버와 같은 봉투로 감싸면 모두 계약을 통과한다.
//   - 타입 수준: 서버의 요청 interface로 만든 봉투가 계약의 입력 타입에 대입된다(server tsc가 검사한다).
// 계약 파일은 시험에서만 import한다(제품 코드는 상수 파일만 — shared/contracts/__tests__/statsEngineSchemaImportLock.test.ts).
import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import * as constants from '@wr/contracts/statsEngineConstants';
import {
  StatsEngineRequestSchema,
  type StatsEngineBivariateRequest,
  type StatsEngineCorrelationMatrixRequest,
  type StatsEnginePredictionRequest,
  type StatsEngineRegressionDiagnosticsRequest,
  type StatsEngineRegressionRequest,
  type StatsEngineVariablesRequest,
} from '@wr/contracts/statsEngineProtocol';
import {
  ENGINE_PROTOCOL_VERSION,
  type BivariateEngineRequest,
  type CorrelationMatrixEngineRequest,
  type PredictionEngineRequest,
  type RegressionDiagnosticsEngineRequest,
  type RegressionEngineRequest,
  type StatsEngineRequest,
} from '../protocol';
import { MAX_SPLINE_CONTRAST_POINTS, MAX_STRING_LENGTH, MAX_TOTAL_VALUES, MAX_VALUES_PER_VARIABLE } from '../engineLimits';

const goldenDir = path.resolve(__dirname, '__goldens__');
const readGolden = (file: string) => JSON.parse(fs.readFileSync(path.join(goldenDir, file), 'utf8')) as Record<string, Record<string, unknown>>;

// 기본 G6 골든은 runner에 넘기는 요청 본문이다 — runners/*.ts의 buildStdinPayload와 같은 봉투로 감싼다.
function wrap(request: Record<string, unknown>): Record<string, unknown> {
  if (Array.isArray(request.variables)) return { protocolVersion: ENGINE_PROTOCOL_VERSION, variables: request.variables };
  if (typeof request.method === 'string') return { protocolVersion: ENGINE_PROTOCOL_VERSION, bivariate: request };
  if (typeof request.family === 'string') return { protocolVersion: ENGINE_PROTOCOL_VERSION, regression: request };
  if (Array.isArray(request.outerFolds)) return { protocolVersion: ENGINE_PROTOCOL_VERSION, prediction: request };
  throw new Error(`unknown engine request shape: ${Object.keys(request).join(',')}`);
}

describe('server engine constants come from the shared constants file', () => {
  it('re-exports the same values under the server names', () => {
    expect(ENGINE_PROTOCOL_VERSION).toBe(constants.STATS_ENGINE_PROTOCOL_VERSION);
    expect(MAX_VALUES_PER_VARIABLE).toBe(constants.MAX_VALUES_PER_VARIABLE);
    expect(MAX_TOTAL_VALUES).toBe(constants.MAX_TOTAL_VALUES);
    expect(MAX_STRING_LENGTH).toBe(constants.MAX_STRING_LENGTH);
    expect(MAX_SPLINE_CONTRAST_POINTS).toBe(constants.MAX_SPLINE_CONTRAST_POINTS);
  });
});

describe('G6 engine requests satisfy the request contract', () => {
  const base = Object.entries(readGolden('stats-engine-requests.json')).map(([name, entry]) => [
    `stats-engine-requests.json ${name}`,
    wrap(entry.request as Record<string, unknown>),
  ] as const);
  const extra = Object.entries(readGolden('stats-engine-requests-extra.json')).map(([name, entry]) => [
    `stats-engine-requests-extra.json ${name}`,
    entry.payload,
  ] as const);

  it('covers both golden files', () => {
    expect(base.length).toBeGreaterThan(0);
    expect(extra.length).toBeGreaterThan(0);
  });

  it.each([...base, ...extra])('%s', (_name, payload) => {
    const result = StatsEngineRequestSchema.safeParse(payload);
    expect(result.success, result.success ? '' : JSON.stringify(result.error.issues.slice(0, 3))).toBe(true);
  });
});

// 타입 수준 — 서버의 요청 interface로 만든 봉투가 계약의 입력 타입에 대입되지 않으면 server tsc가 실패한다.
type AssertAssignable<T extends U, U> = [T, U];
export type EngineEnvelopeTypeChecks = [
  AssertAssignable<{ protocolVersion: typeof ENGINE_PROTOCOL_VERSION; variables: StatsEngineRequest['variables'] }, StatsEngineVariablesRequest>,
  AssertAssignable<{ protocolVersion: typeof ENGINE_PROTOCOL_VERSION; bivariate: BivariateEngineRequest }, StatsEngineBivariateRequest>,
  AssertAssignable<{ protocolVersion: typeof ENGINE_PROTOCOL_VERSION; correlationMatrix: CorrelationMatrixEngineRequest }, StatsEngineCorrelationMatrixRequest>,
  AssertAssignable<{ protocolVersion: typeof ENGINE_PROTOCOL_VERSION; regression: RegressionEngineRequest }, StatsEngineRegressionRequest>,
  AssertAssignable<{ protocolVersion: typeof ENGINE_PROTOCOL_VERSION; regressionDiagnostics: RegressionDiagnosticsEngineRequest }, StatsEngineRegressionDiagnosticsRequest>,
  AssertAssignable<{ protocolVersion: typeof ENGINE_PROTOCOL_VERSION; prediction: PredictionEngineRequest }, StatsEnginePredictionRequest>,
];
