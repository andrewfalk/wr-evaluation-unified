// 상지(팔꿈치 · 손목) 특성화 골든 — REFACTORING_ROADMAP Phase 4 구간 B(P4-17).
// 팔꿈치 · 손목 계산 코드(modules/{elbow,wrist}/)를 공통 팩토리로 합치기(P4-18 ~ 20) 전에 지금 출력을 그대로 얼린다.
// 이 골든은 리팩터링에서 갱신하지 않는다 — 실패하면 동작이 바뀐 것이니 코드를 고친다(src/core/fixtures/goldenEnv.js의 규칙).
//
// 얼리는 것(모듈마다 __goldens__/upper-limb-<모듈>.json 한 파일):
//   - 엔트리별(index · legacyNormalize) 실행 시점 export 이름(소스 · dist ESM)과 타입 수준 export 목록 · 함수 시그니처 · 인터페이스 필드
//   - 순서가 있는 목록: Object.keys(FLAG_META) · 분기 필드 표의 키 순서 · 등급 순서(객체 깊은 비교는 키 순서를 가리지 않는다)
//   - 플래그 메타 · 상수 표, 엔트리 · 시간 순서 팩토리의 출력(키 순서 포함)
//   - 상병 탐침: BK 추론 · 이 모듈 상병인지(활성 모듈 조합별)
//   - 등급 표: 위험 요인 수 × 플래그 조합(손목은 임계값 매개변수까지)
//   - 사례(fixtures/upperLimbCases.json, 합성 값): 정규화 · 전체 계산(등급 · 플래그와 그 순서 · 필수 필드 · 서술) · 완료 판정 ·
//     extractor 5종 · BK 묶음 헬퍼
// 비밀 검사(gitleaks)의 오탐을 피하려고 플래그 항목 배열({ key, label, … }[])은 [식별자, { label, … }] 꼴로 투영해 적는다.
import { describe, it, expect, expectTypeOf } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { deterministicMigrate, type AnalysisPatient } from '../migration/deterministicMigrate';
import * as elbowIndex from '../modules/elbow/index';
import * as elbowLegacy from '../modules/elbow/legacyNormalize';
import * as wristIndex from '../modules/wrist/index';
import * as wristLegacy from '../modules/wrist/legacyNormalize';
import type { WristBurdenThresholds } from '../modules/wrist/index';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(__dirname, '..');
const distDir = path.join(packageRoot, 'dist');

interface CaseFile {
  patientCases: Array<{
    id: string;
    modules: Array<'elbow' | 'wrist'>;
    covers: string[];
    expect?: Partial<Record<'elbow' | 'wrist', { grades?: string[]; complete?: boolean; extract?: string }>>;
    payload: { data: { shared: Record<string, unknown>; modules: Record<string, unknown>; activeModules: string[] } };
  }>;
  diagnosisProbes: Array<Record<string, string>>;
  probeActiveModules: string[][];
  wristThresholdCases: WristBurdenThresholds[];
}
const CASES = JSON.parse(readFileSync(path.join(__dirname, 'fixtures', 'upperLimbCases.json'), 'utf8')) as CaseFile;

type AnyFn = (...args: never[]) => unknown;
type Loose = (...args: unknown[]) => unknown;
const call = (fn: AnyFn, ...args: unknown[]) => (fn as unknown as Loose)(...args);

// 모듈마다 이름만 다른 공개 함수를 같은 자리로 묶는다(값은 모두 각 모듈의 공개 export 그대로).
const MODULES = {
  elbow: {
    index: elbowIndex,
    legacy: elbowLegacy,
    diagnosesKey: 'elbowDiagnoses',
    normalize: elbowIndex.normalizeElbowModuleData,
    calc: elbowIndex.computeElbowCalc,
    complete: elbowIndex.isElbowAssessmentComplete,
    grade: (count: number, flags: Record<string, boolean>) => elbowIndex.getElbowBurdenGrade(count, flags),
    infer: elbowIndex.inferElbowBkTypeFromDiagnosis,
    isDiagnosis: elbowIndex.isElbowDiagnosis,
    createEntry: elbowIndex.createElbowDiagnosisEntry,
    createTemporal: elbowIndex.createElbowTemporalSequence,
    branchFields: elbowIndex.ELBOW_BRANCH_FIELDS,
    gradeOrder: elbowIndex.ELBOW_BURDEN_GRADE_ORDER,
    extractors: {
      burdenGradeMax: elbowIndex.extractElbowBurdenGradeMax,
      recentTaskChange: elbowIndex.extractElbowTemporalRecentTaskChange,
      taskChangeDate: elbowIndex.extractElbowTemporalTaskChangeDate,
      symptomOnsetInterval: elbowIndex.extractElbowTemporalSymptomOnsetInterval,
      improvesWithRest: elbowIndex.extractElbowTemporalImprovesWithRest,
    },
  },
  wrist: {
    index: wristIndex,
    legacy: wristLegacy,
    diagnosesKey: 'wristDiagnoses',
    normalize: wristIndex.normalizeWristModuleData,
    calc: wristIndex.computeWristCalc,
    complete: wristIndex.isWristAssessmentComplete,
    grade: (count: number, flags: Record<string, boolean>) => wristIndex.getWristBurdenGrade(count, flags),
    infer: wristIndex.inferWristBkTypeFromDiagnosis,
    isDiagnosis: wristIndex.isWristDiagnosis,
    createEntry: wristIndex.createWristDiagnosisEntry,
    createTemporal: wristIndex.createWristTemporalSequence,
    branchFields: wristIndex.WRIST_BRANCH_FIELDS,
    gradeOrder: wristIndex.WRIST_BURDEN_GRADE_ORDER,
    extractors: {
      burdenGradeMax: wristIndex.extractWristBurdenGradeMax,
      recentTaskChange: wristIndex.extractWristTemporalRecentTaskChange,
      taskChangeDate: wristIndex.extractWristTemporalTaskChangeDate,
      symptomOnsetInterval: wristIndex.extractWristTemporalSymptomOnsetInterval,
      improvesWithRest: wristIndex.extractWristTemporalImprovesWithRest,
    },
  },
} as const;
type ModuleId = keyof typeof MODULES;
const MODULE_IDS = Object.keys(MODULES) as ModuleId[];

// ── 직렬화 ──
function isFlagItemArray(v: unknown): v is Array<Record<string, unknown> & { key: string }> {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.every((item) => item !== null && typeof item === 'object' && !Array.isArray(item) && typeof (item as { key?: unknown }).key === 'string')
  );
}
// NaN · ±Infinity · undefined를 구별해 적고(보통 JSON은 null로 바꾸거나 지운다), 플래그 항목 배열은 [식별자, 나머지]로 투영한다.
function goldenJson(value: unknown): string {
  return (
    JSON.stringify(
      value,
      function replacer(_key, v: unknown) {
        if (v === undefined) return '__undefined__';
        if (typeof v === 'number' && !Number.isFinite(v)) return `__${v}__`;
        if (typeof v === 'function') return '__function__';
        if (isFlagItemArray(v)) return v.map(({ key, ...rest }) => [key, rest]);
        return v;
      },
      2,
    ) + '\n'
  );
}
// 던지는 것도 동작이다 — 오류는 이름과 문구로 적는다.
function capture(fn: () => unknown): unknown {
  try {
    return fn();
  } catch (error) {
    return { __throws__: error instanceof Error ? `${error.name}: ${error.message}` : String(error) };
  }
}

// ── 엔트리별 export 이름(실행 시점) ──
const ENTRY_FILES: Record<ModuleId, Record<string, string>> = {
  elbow: { 'modules/elbow/index': 'modules/elbow/index.ts', 'modules/elbow/legacyNormalize': 'modules/elbow/legacyNormalize.ts' },
  wrist: { 'modules/wrist/index': 'modules/wrist/index.ts', 'modules/wrist/legacyNormalize': 'modules/wrist/legacyNormalize.ts' },
};
async function runtimeExports(moduleId: ModuleId) {
  const m = MODULES[moduleId];
  const srcNs: Record<string, object> = {
    [`modules/${moduleId}/index`]: m.index,
    [`modules/${moduleId}/legacyNormalize`]: m.legacy,
  };
  const out: Record<string, { src: string[]; distEsm: string[] }> = {};
  for (const entry of Object.keys(ENTRY_FILES[moduleId])) {
    const distFile = path.join(distDir, `${entry}.js`);
    expect(existsSync(distFile), `${distFile}가 없습니다 — node scripts/prebuild-analytics-core.mjs를 먼저 실행하세요`).toBe(true);
    const esm = (await import(pathToFileURL(distFile).href)) as object;
    out[entry] = { src: Object.keys(srcNs[entry]).sort(), distEsm: Object.keys(esm).sort() };
  }
  return out;
}

// ── 타입 수준 export 목록 · 함수 시그니처 · 인터페이스 필드(TypeScript 검사기로 소스 엔트리를 읽는다) ──
let typeInventoryCache: Record<string, unknown> | null = null;
function typeInventory(): Record<string, unknown> {
  if (typeInventoryCache) return typeInventoryCache;
  const files = MODULE_IDS.flatMap((id) => Object.values(ENTRY_FILES[id]).map((f) => path.join(packageRoot, f)));
  const program = ts.createProgram(files, {
    strict: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ['lib.es2022.d.ts'],
    types: [],
    noEmit: true,
    skipLibCheck: true,
  });
  const checker = program.getTypeChecker();
  const flags = ts.TypeFormatFlags.NoTruncation;
  const result: Record<string, unknown> = {};
  for (const id of MODULE_IDS) {
    for (const [entry, rel] of Object.entries(ENTRY_FILES[id])) {
      const sf = program.getSourceFile(path.join(packageRoot, rel));
      if (!sf) throw new Error(`source file not found: ${rel}`);
      const moduleSymbol = checker.getSymbolAtLocation(sf);
      if (!moduleSymbol) throw new Error(`module symbol not found: ${rel}`);
      const items: Record<string, unknown> = {};
      const exportsSorted = checker.getExportsOfModule(moduleSymbol).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      for (const exp of exportsSorted) {
        const sym = exp.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exp) : exp;
        const info: Record<string, unknown> = {};
        if (sym.flags & ts.SymbolFlags.Value) {
          const type = checker.getTypeOfSymbolAtLocation(sym, sf);
          const signatures = checker.getSignaturesOfType(type, ts.SignatureKind.Call);
          if (signatures.length > 0) {
            info.signatures = signatures.map((s) => checker.signatureToString(s, undefined, flags));
          } else {
            info.valueType = checker.typeToString(type, undefined, flags);
          }
        }
        if (sym.flags & (ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias)) {
          const type = checker.getDeclaredTypeOfSymbol(sym);
          info.typeProperties = checker.getPropertiesOfType(type).map((p) => {
            const optional = p.flags & ts.SymbolFlags.Optional ? '?' : '';
            return `${p.name}${optional}: ${checker.typeToString(checker.getTypeOfSymbolAtLocation(p, sf), undefined, flags)}`;
          });
          info.typeIndexSignatures = checker
            .getIndexInfosOfType(type)
            .map((ix) => `[${checker.typeToString(ix.keyType, undefined, flags)}]: ${checker.typeToString(ix.type, undefined, flags)}`);
        }
        items[exp.name] = info;
      }
      result[entry] = items;
    }
  }
  typeInventoryCache = result;
  return result;
}

// ── 사례 하나를 한 모듈로 계산 ──
function migrate(payload: unknown, caseId: string) {
  return deterministicMigrate(payload, { caseId, createdAtFallbackIso: '2024-01-01T00:00:00.000Z' });
}
function runCase(moduleId: ModuleId, c: CaseFile['patientCases'][number]) {
  const m = MODULES[moduleId];
  const { shared, modules, activeModules } = c.payload.data;
  const moduleData = modules[moduleId];
  const normalized = capture(() => call(m.normalize, moduleData, shared.jobs, shared.diagnoses, activeModules)) as Record<string, unknown>;
  const calc = capture(() => call(m.calc, { shared, module: moduleData, activeModules })) as Record<string, unknown>;
  const complete = capture(() => call(m.complete, { shared, module: moduleData, activeModules }));
  const migrated = migrate(c.payload, c.id);
  const extractors = Object.fromEntries(
    Object.entries(m.extractors).map(([name, fn]) => [name, capture(() => call(fn, migrated))]),
  );

  // 진단 요약마다: 공통 노출 문구 · BK2101 시간당 반복(공개 헬퍼)
  const summaries = (Array.isArray(calc.diagnosisSummaries) ? calc.diagnosisSummaries : []) as Array<{ entry: Record<string, unknown> }>;
  const entryHelpers = summaries.map((s) => ({
    commonExposureText: capture(() => call(m.index.formatCommonExposureTypeText, s.entry)),
    bk2101RepetitionPerHour: capture(() => call(m.index.getBk2101RepetitionPerHour, s.entry)),
  }));

  // BK 묶음 헬퍼(화면이 쓰는 공개 함수)
  const diagList = (normalized?.[m.diagnosesKey] ?? []) as unknown[];
  const jobEvaluations = ((normalized?.moduleData as { jobEvaluations?: unknown[] } | undefined)?.jobEvaluations ?? []) as unknown[];
  const diagnosisGroups = jobEvaluations.map((jobEvaluation) =>
    capture(() => {
      const groups = call(m.index.groupDiagnosesByBkType, diagList, jobEvaluation) as Array<{ items: unknown[] }>;
      return groups.map((g) => ({ group: g, representative: call(m.index.pickRepresentativeEntry, g.items) }));
    }),
  );
  const summaryGroups = capture(() => {
    const groups = call(m.index.groupSummariesByBkType, summaries) as Array<{ summaries: unknown[] }>;
    return groups.map((g) => ({ bkType: (g as { bkType?: unknown }).bkType, isGrouped: (g as { isGrouped?: unknown }).isGrouped, merged: call(m.index.mergeBkGroupSummaries, g.summaries) }));
  });

  return { normalized, calc, complete, extractors, entryHelpers, diagnosisGroups, summaryGroups };
}

// ── 등급 표 ──
const COUNTS = [0, 1, 2, 3, 4, 5, 6, 7];
const PATTERN_FLAGS = ['bk2101_pattern_supported', 'bk2103_pattern_supported', 'bk2105_pattern_supported', 'bk2106_pattern_supported', 'bk2113_pattern_supported'];
const GRADE_FLAG_SETS: Record<string, Record<string, boolean>> = {
  none: {},
  'core+high(패턴 없음)': { core_exposure_present: true, daily_share_high: true },
  'core+패턴(높음 없음)': { core_exposure_present: true, bk2101_pattern_supported: true },
  'high+패턴(core 없음)': { daily_share_high: true, bk2101_pattern_supported: true },
  ...Object.fromEntries(PATTERN_FLAGS.map((p) => [`관문:${p}`, { core_exposure_present: true, daily_share_high: true, [p]: true }])),
};
function gradeTable(gradeFn: (count: number, flags: Record<string, boolean>) => string) {
  return Object.fromEntries(Object.entries(GRADE_FLAG_SETS).map(([label, flags]) => [label, COUNTS.map((n) => gradeFn(n, flags))]));
}

async function buildGolden(moduleId: ModuleId) {
  const m = MODULES[moduleId];
  const idx = m.index as Record<string, unknown>;
  const flagMeta = idx.FLAG_META as Record<string, unknown>;
  const constants = Object.fromEntries(
    Object.keys(idx)
      .filter((k) => /^[A-Z][A-Z0-9_]*$/.test(k) && !k.endsWith('_METADATA') && k !== 'FLAG_META')
      .sort()
      .map((k) => [k, idx[k]]),
  );

  const probes = CASES.diagnosisProbes.map((d) => ({
    input: d,
    inferBkType: capture(() => call(m.infer, d)),
    isDiagnosis: Object.fromEntries(CASES.probeActiveModules.map((am) => [am.join('+') || '(없음)', capture(() => call(m.isDiagnosis, d, am))])),
    createEntry: capture(() => call(m.createEntry, d)),
  }));

  const grades: Record<string, unknown> = { default: gradeTable(m.grade) };
  if (moduleId === 'wrist') {
    grades.thresholds = CASES.wristThresholdCases.map((t) => ({
      thresholds: t,
      table: gradeTable((n, f) => wristIndex.getWristBurdenGrade(n, f, t)),
    }));
  }

  const cases: Record<string, unknown> = {};
  for (const c of CASES.patientCases) {
    if (!c.modules.includes(moduleId)) continue;
    cases[c.id] = { covers: c.covers, ...runCase(moduleId, c) };
  }

  return {
    exports: { runtime: await runtimeExports(moduleId) },
    orderedLists: {
      flagMetaKeys: Object.keys(flagMeta),
      branchFieldKeys: Object.keys(m.branchFields),
      gradeOrder: [...m.gradeOrder],
    },
    flagMeta,
    constants,
    factories: {
      createTemporalSequence: m.createTemporal(),
      createEntryNoArgs: call(m.createEntry),
      createEntryKeyOrder: Object.keys(call(m.createEntry) as object),
    },
    diagnosisProbes: probes,
    grades,
    cases,
  };
}

describe('P4-17 — 상지(팔꿈치 · 손목) 특성화 골든', () => {
  it.each(MODULE_IDS)('%s — 정규화 · 계산 · 완료 판정 · extractor · 상수 · export', async (moduleId) => {
    const golden = { ...(await buildGolden(moduleId)), typeExports: pickTypeInventory(moduleId) };
    const text = goldenJson(golden);
    // 비밀 검사 오탐 모양(F13)이 생기지 않게 — "key": "<값>" 꼴의 줄이 없어야 한다.
    expect(text).not.toMatch(/"key"\s*:/);
    await expect(text).toMatchFileSnapshot(`./__goldens__/upper-limb-${moduleId}.json`);
  }, 60_000);

  it('사례가 의도한 등급 · 완료 판정에 닿는다(픽스처의 expect)', () => {
    for (const c of CASES.patientCases) {
      for (const moduleId of c.modules) {
        const want = c.expect?.[moduleId];
        if (!want) continue;
        const r = runCase(moduleId, c);
        if (want.grades) {
          const summaries = (r.calc.diagnosisSummaries ?? []) as Array<{ burdenGrade: string }>;
          expect(summaries.map((s) => s.burdenGrade), `${c.id} · ${moduleId}`).toEqual(want.grades);
        }
        if (want.complete !== undefined) expect(r.complete, `${c.id} · ${moduleId}`).toBe(want.complete);
        if (want.extract !== undefined) {
          // burdenGradeMax: 값(없으면 missing), qualityFlags가 있으면 뒤에 '!'
          const x = r.extractors.burdenGradeMax as { value: string | null; missing: string | null; qualityFlags: string[] };
          expect(`${x.value ?? x.missing}${x.qualityFlags.length > 0 ? '!' : ''}`, `${c.id} · ${moduleId}`).toBe(want.extract);
        }
      }
    }
  });

  it('픽스처는 사례 id가 겹치지 않는다', () => {
    const ids = CASES.patientCases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

function pickTypeInventory(moduleId: ModuleId) {
  const all = typeInventory();
  return Object.fromEntries(Object.keys(ENTRY_FILES[moduleId]).map((entry) => [entry, all[entry]]));
}

// 타입 수준 시험 — 등급 함수의 인자 수와 타입(손목만 임계값을 받는다). tsc(npm run typecheck)가 검사한다.
describe('P4-17 — 공개 시그니처(타입 수준)', () => {
  it('getWristBurdenGrade는 인자 3개, getElbowBurdenGrade는 인자 2개', () => {
    expectTypeOf(wristIndex.getWristBurdenGrade).parameters.toEqualTypeOf<
      [riskFactorCount?: number, flags?: Record<string, boolean>, thresholds?: WristBurdenThresholds]
    >();
    expectTypeOf(elbowIndex.getElbowBurdenGrade).parameters.toEqualTypeOf<[riskFactorCount?: number, flags?: Record<string, boolean>]>();
    expectTypeOf(wristIndex.getWristBurdenGrade).returns.toEqualTypeOf<string>();
    expectTypeOf(elbowIndex.getElbowBurdenGrade).returns.toEqualTypeOf<string>();
    expectTypeOf<WristBurdenThresholds>().toEqualTypeOf<{ highByCount: number; noneMax: number; mildAt: number; moderateMax: number }>();
  });

  it('정규화 · 계산 · 완료 판정 · extractor의 인자와 반환 타입', () => {
    expectTypeOf(elbowIndex.normalizeElbowModuleData).parameters.toEqualTypeOf<
      [moduleData?: elbowIndex.ElbowModuleShape, jobs?: elbowIndex.ElbowJobLike[], diagnoses?: elbowIndex.ElbowDiagnosis[], activeModules?: string[]]
    >();
    expectTypeOf(wristIndex.normalizeWristModuleData).parameters.toEqualTypeOf<
      [moduleData?: wristIndex.WristModuleShape, jobs?: wristIndex.WristJobLike[], diagnoses?: wristIndex.WristDiagnosis[], activeModules?: string[]]
    >();
    expectTypeOf(elbowIndex.computeElbowCalc).returns.toEqualTypeOf<elbowIndex.ElbowCalcResult>();
    expectTypeOf(wristIndex.computeWristCalc).returns.toEqualTypeOf<wristIndex.WristCalcResult>();
    expectTypeOf(elbowIndex.isElbowAssessmentComplete).returns.toEqualTypeOf<boolean>();
    expectTypeOf(wristIndex.isWristAssessmentComplete).returns.toEqualTypeOf<boolean>();
    type Migrated = Parameters<typeof elbowIndex.extractElbowBurdenGradeMax>[0];
    expectTypeOf<Migrated>().toEqualTypeOf<Parameters<typeof wristIndex.extractWristBurdenGradeMax>[0]>();
    expectTypeOf<Migrated['payload']>().toEqualTypeOf<AnalysisPatient>();
    expectTypeOf(elbowIndex.extractElbowTemporalImprovesWithRest).returns.toEqualTypeOf<ReturnType<typeof wristIndex.extractWristTemporalImprovesWithRest>>();
  });
});
