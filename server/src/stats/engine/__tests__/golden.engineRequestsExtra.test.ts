// Golden (characterization) — G6 extension (REFACTORING_ROADMAP Phase 4, P4-03). The request bodies the
// statistics workbench sends to the Python engine for the shapes and branches the first G6 golden
// (golden.engineRequests.test.ts — left unchanged) does not cover: correlation matrix, bivariate
// contingency table, binomial regression with HC3 covariance, regression with spline contrasts, and the
// regression-diagnostics request that attachLimitedRowFields sends after a fit.
//
// The payload is captured where the engine runners hand it to the subprocess layer
// (runEngineProcess → buildStdinPayload, after the runner's own limit check), so what is frozen is the
// exact stdin envelope, protocolVersion included. No Python process is started: the mocked
// runEngineProcess records the payload and stops the run.
//
// Input: the frozen golden patients (src/core/fixtures/goldenPatients.json), built like G6 (snapshot rows
// → buildDataset → deriveAnalysisContext with disclosureMode 'lifted'). The diagnostics request uses a
// synthetic regression result (its coefficients are fixed made-up numbers, not a fit), because the
// diagnostics call needs the β of a previous fit.
//
// Update the golden only for an intended change of what is sent to the engine, never in a refactor.
import fs from 'fs';
import path from 'path';
import { describe, expect, it, vi } from 'vitest';
import type { AnalyzeResult, StatsAnalysisRecipe } from '@wr/contracts';

const captured: unknown[] = [];
class CapturedStop extends Error {}

vi.mock('../subprocess', async (importOriginal) => {
  const original = await importOriginal<typeof import('../subprocess')>();
  return {
    ...original,
    runEngineProcess: vi.fn(async (cfg: { assertLimits: () => void; buildStdinPayload: () => unknown }) => {
      cfg.assertLimits();
      captured.push(JSON.parse(JSON.stringify(cfg.buildStdinPayload())));
      throw new CapturedStop('captured');
    }),
  };
});

import { buildDataset } from '../../dataset/builder';
import { deriveAnalysisContext, type AnalysisContext } from '../../recipe/analysisContext';
import { getIntegratedCatalog } from '../../catalog/catalog';
import { canonicalDigest } from '../../../canonicalSerializer';
import { buildBivariateEngineRequest } from '../../disclosure/bivariateSuppression';
import { buildRegressionEngineRequest } from '../../disclosure/regressionSuppression';
import { computeCorrelationMatrixAnalyzeResult } from '../../disclosure/correlationMatrixSuppression';
import { attachLimitedRowFields } from '../../disclosure/limitedRowMerge';
import { runBivariateStatsEngine, runRegressionStatsEngine } from '..';
import type { SnapshotRow } from '../../dataset/snapshot';

const GOLDEN_PATIENTS = path.resolve(__dirname, '../../../../../src/core/fixtures/goldenPatients.json');
const CATALOG_BY_KEY = new Map(getIntegratedCatalog().map((v) => [v.key, v]));
const VIEWER = { viewerUserId: 'golden-viewer', viewerOrgId: 'golden-org' };

// Same construction as G6 (copies repeat the golden patients as distinct people).
function snapshotRows(copies = 1): SnapshotRow[] {
  const patients = JSON.parse(fs.readFileSync(GOLDEN_PATIENTS, 'utf8')) as Array<{ id: string; data: Record<string, unknown> }>;
  const rows: SnapshotRow[] = [];
  for (let copy = 0; copy < copies; copy += 1) {
    patients.forEach((p, i) => rows.push({
      id: copy === 0 ? p.id : `${p.id}-copy${copy}`,
      patientPersonId: `golden-person-${String(i + 1).padStart(2, '0')}${copy === 0 ? '' : `-copy${copy}`}`,
      assignedDoctorUserId: null,
      createdAt: new Date('2025-01-01T00:00:00.000Z'),
      payload: { data: p.data },
    }));
  }
  return rows;
}

function context(recipe: StatsAnalysisRecipe, copies = 1): AnalysisContext {
  const recipeDigest = canonicalDigest(recipe);
  const dataset = buildDataset(snapshotRows(copies), recipe, recipeDigest, CATALOG_BY_KEY);
  const built = deriveAnalysisContext(
    { recipe, dataset, recipeDigest, sourceDigest: 'golden-source', snapshotAsOf: '2026-01-01T00:00:00.000Z' },
    VIEWER,
    { disclosureMode: 'lifted' },
  );
  if (!built.ok) throw new Error(`deriveAnalysisContext failed: ${JSON.stringify(built.body)}`);
  return built.ctx;
}

async function capture(run: () => Promise<unknown>): Promise<unknown> {
  captured.length = 0;
  await expect(run()).rejects.toBeInstanceOf(CapturedStop);
  expect(captured).toHaveLength(1);
  return captured[0];
}

const base = { filters: [] as StatsAnalysisRecipe['filters'], analysisPurpose: 'association' as const, formulaPolicies: {} };

const RECIPES = {
  correlationMatrix: {
    ...base, grain: 'case', analysisMode: 'correlation_matrix', requestedMethod: 'spearman_correlation',
    variableKeys: ['patient.identity.ageAtInjury', 'patient.identity.bmi', 'knee.case.weightedDailyLoadKg'],
  },
  bivariateChiSquare: {
    ...base, grain: 'case', analysisMode: 'bivariate', requestedMethod: 'chi_square',
    variableKeys: ['patient.identity.gender', 'diagnosis.rollup.hasKnee'],
  },
  regressionBinomialHc3: {
    ...base, grain: 'case', analysisMode: 'regression', requestedMethod: 'binary_logistic',
    variableKeys: ['diagnosis.rollup.hasKnee', 'patient.identity.ageAtInjury', 'patient.identity.bmi'],
    regression: {
      outcomeKey: 'diagnosis.rollup.hasKnee', referenceLevels: {}, standardizePredictors: false, interactionTerms: [], splineKeys: [],
    },
  },
  regressionSpline: {
    ...base, grain: 'case', analysisMode: 'regression', requestedMethod: 'ols_linear',
    variableKeys: ['patient.identity.bmi', 'patient.identity.ageAtInjury', 'patient.identity.gender'],
    regression: {
      outcomeKey: 'patient.identity.bmi', referenceLevels: {}, standardizePredictors: false, interactionTerms: [],
      splineKeys: ['patient.identity.ageAtInjury'],
    },
  },
} satisfies Record<string, StatsAnalysisRecipe>;

// Copies per recipe — regression needs at least 30 complete rows and the golden set has 29 cases;
// case grain keeps one row per person, so the covariance stays HC3.
const COPIES: Record<keyof typeof RECIPES, number> = {
  correlationMatrix: 1,
  bivariateChiSquare: 1,
  regressionBinomialHc3: 2,
  regressionSpline: 2,
};

async function requestFor(name: keyof typeof RECIPES): Promise<unknown> {
  const recipe = RECIPES[name] as StatsAnalysisRecipe;
  const ctx = context(recipe, COPIES[name]);
  if (recipe.analysisMode === 'correlation_matrix') {
    return capture(() => computeCorrelationMatrixAnalyzeResult(ctx));
  }
  if (recipe.analysisMode === 'bivariate') {
    expect(ctx.pairDisclosed, 'bivariate pair disclosed').toBe(true);
    const [keyX, keyY] = recipe.variableKeys;
    const request = buildBivariateEngineRequest(recipe.requestedMethod!, ctx.paired!.pairs, ctx.catalogByKey, keyX, keyY);
    return capture(() => runBivariateStatsEngine(request));
  }
  expect(ctx.regressionDisclosed, 'regression disclosed').toBe(true);
  expect(ctx.regressionDesign?.ok, `regression design estimable: ${JSON.stringify(ctx.regressionDesign)}`).toBe(true);
  if (!ctx.regressionDesign?.ok) throw new Error('unreachable');
  const { request } = buildRegressionEngineRequest(ctx.regressionDesign.design);
  return capture(() => runRegressionStatsEngine(request));
}

// Regression diagnostics: the request attachLimitedRowFields builds from the design of the OLS spline
// recipe and the β of a (synthetic) earlier fit.
async function diagnosticsRequest(): Promise<unknown> {
  const recipe = RECIPES.regressionSpline as StatsAnalysisRecipe;
  const ctx = context(recipe, COPIES.regressionSpline);
  if (!ctx.regressionDesign?.ok) throw new Error('regression design not estimable');
  const terms = ctx.regressionDesign.design.columns.map((column, i) => ({ name: column.name, estimate: Number(((i + 1) * 0.25).toFixed(2)) }));
  const result = {
    continuous: [],
    discrete: [],
    regression: {
      suppressed: false,
      estimation: 'estimated',
      terms,
      diagnostics: { pointDiagnosticsSupported: true, pointDiagnosticsStatus: 'not_requested' },
    },
  } as unknown as AnalyzeResult;
  captured.length = 0;
  const outcome = await attachLimitedRowFields(ctx, result, true);
  // The capture stops the engine call; attachLimitedRowFields maps that to a "computation failed" status.
  const regression = outcome.result.regression;
  if (!regression || regression.suppressed) throw new Error('regression result unexpectedly suppressed');
  expect(regression.diagnostics?.pointDiagnosticsStatus).toBe('unavailable_computation_failed');
  expect(captured).toHaveLength(1);
  return captured[0];
}

describe('G6 extension — statistics engine stdin payloads', () => {
  it('correlation matrix, contingency table, binomial/HC3 and spline regression, regression diagnostics', async () => {
    const out: Record<string, unknown> = {};
    for (const name of Object.keys(RECIPES) as Array<keyof typeof RECIPES>) {
      out[name] = { recipe: RECIPES[name], copies: COPIES[name], payload: await requestFor(name) };
    }
    out.regressionDiagnostics = { from: 'regressionSpline (synthetic beta)', payload: await diagnosticsRequest() };
    await expect(JSON.stringify(out, null, 2) + '\n').toMatchFileSnapshot('./__goldens__/stats-engine-requests-extra.json');
  });
});
