// 팔꿈치 · 손목 extractor 5종의 공통 골격(REFACTORING_ROADMAP Phase 4 K3, P4-18).
// 두 모듈의 extractors.ts는 이름만 다른 같은 로직이었다 — 여기 한 벌로 두고, 모듈마다 다른 것은 config로 받는다:
//   · moduleId — data.modules[moduleId]와 activeModules에서 찾는 이름
//   · normalize · diagnosesOf — 모듈의 정규화 함수와, 그 결과에서 상병 목록을 꺼내는 함수(키 이름이 elbowDiagnoses / wristDiagnoses로 다르다)
//   · compute — 모듈의 전체 계산(computeElbowCalc / computeWristCalc)
//   · gradeOrder — 등급 순서(가장 심각한 등급을 고르는 기준)
// 두 모듈의 extractors.ts는 이 팩토리를 부르고 지금 이름 · 시그니처 그대로 함수로 내보낸다. 이 파일은 tsup 엔트리가 아니며
// CJS에서는 엔트리마다 한 벌씩 들어가므로 모듈 수준의 변하는 상태를 두지 않는다.

import type { ExtractedValue, MissingReason, MigrationResult, QualityFlag } from '../../types';
import { isPlainObject, type AnalysisPatient } from '../../migration/deterministicMigrate';
import { hasNoEvaluableJobs, isJobIdExcluded, type ExcludableJob } from '../../jobScope';
import { parseStrictIsoDate } from '../../dates';

function isBlank(x: unknown): boolean {
  return x === null || x === undefined || String(x).trim() === '';
}

// null·undefined·공백 문자열만 빈 값으로 본다(9차 검토에서 확립 — isBlank는 String(x)
// 강제변환 때문에 []·[null] 같은 배열도 빈 문자열로 오인해 typeof 검사보다 먼저 걸리면
// 손상값이 invalid 없이 조용히 not_entered로 빠진다).
function isBlankScalar(x: unknown): boolean {
  return x === null || x === undefined || (typeof x === 'string' && x.trim() === '');
}

// §1-1a 공통 0단계 숫자 파싱 규칙이 적용되는 원본 필드 4종(toNumber()로 읽는 값,
// computeDiagnosisFlags/getBk2101RepetitionPerHour가 사용). 두 모듈이 같은 값이다.
const NUMERIC_ENTRY_FIELDS = ['daily_exposure_hours', 'shift_share_percent', 'bk2101_cycle_seconds', 'bk2101_repetition_per_hour'] as const;

const RECENT_TASK_CHANGE_VALUES = ['none', 'increased_load', 'process_change', 'new_task'];

/** extractor가 읽는 정규화 결과의 모양(두 모듈 공통 부분). */
export interface UpperLimbNormalizedForExtractors {
  moduleData: {
    temporalSequence: {
      recent_task_change?: unknown;
      task_change_date?: unknown;
      symptom_onset_interval?: unknown;
      improves_with_rest?: unknown;
    };
    jobEvaluations: Array<{ sharedJobId?: string; diagnosisEntries?: Array<Record<string, unknown>> }>;
  };
}

/** extractor가 읽는 전체 계산 결과의 모양(두 모듈 공통 부분). */
export interface UpperLimbCalcForExtractors {
  missingCommonFields: string[];
  diagnosisSummaries: Array<{ missingFields: string[]; burdenGrade: string }>;
}

export interface UpperLimbExtractorConfig<TModule, TJob extends ExcludableJob, TDiag, TNormalized extends UpperLimbNormalizedForExtractors> {
  moduleId: string;
  normalize(moduleData: TModule, jobs: TJob[], diagnoses: TDiag[], activeModules: string[]): TNormalized;
  diagnosesOf(normalized: TNormalized): unknown[];
  compute(patientData: {
    shared: Record<string, unknown> & { jobs: TJob[]; diagnoses: TDiag[] };
    module: TNormalized['moduleData'];
    activeModules: string[];
  }): UpperLimbCalcForExtractors;
  gradeOrder: readonly string[];
}

export interface UpperLimbExtractors {
  burdenGradeMax(migrationResult: MigrationResult<AnalysisPatient>): ExtractedValue<string>;
  temporalRecentTaskChange(migrationResult: MigrationResult<AnalysisPatient>): ExtractedValue<string>;
  temporalTaskChangeDate(migrationResult: MigrationResult<AnalysisPatient>): ExtractedValue<string>;
  temporalSymptomOnsetInterval(migrationResult: MigrationResult<AnalysisPatient>): ExtractedValue<string>;
  temporalImprovesWithRest(migrationResult: MigrationResult<AnalysisPatient>): ExtractedValue<boolean>;
}

export function createUpperLimbExtractors<TModule, TJob extends ExcludableJob, TDiag, TNormalized extends UpperLimbNormalizedForExtractors>(
  config: UpperLimbExtractorConfig<TModule, TJob, TDiag, TNormalized>,
): UpperLimbExtractors {
  const { moduleId, normalize, diagnosesOf, compute, gradeOrder } = config;

  function burdenGradeMax(migrationResult: MigrationResult<AnalysisPatient>): ExtractedValue<string> {
    const { payload } = migrationResult;

    // 순서 1(공통 0단계): 모듈 비활성 또는 data.modules[moduleId]가 plain object가 아님.
    const activeModules = payload.data.activeModules ?? [];
    const moduleData = (payload.data.modules as Record<string, unknown> | undefined)?.[moduleId];
    if (!activeModules.includes(moduleId) || !isPlainObject(moduleData)) {
      const missing: MissingReason = 'structural_missing';
      return { value: null, missing, qualityFlags: [] };
    }

    const shared = (payload.data.shared as Record<string, unknown>) ?? {};
    const rawJobs = Array.isArray(shared.jobs) ? shared.jobs : [];
    const jobs = rawJobs.filter(isPlainObject) as unknown as TJob[];
    const rawDiagnoses = Array.isArray(shared.diagnoses) ? shared.diagnoses : [];
    const diagnoses = rawDiagnoses.filter(isPlainObject) as unknown as TDiag[];

    // 신체부담평가 미포함: 모든 직력이 제외되면 평가 대상이 없다 — 미입력(not_entered)과 구분해 not_applicable.
    if (hasNoEvaluableJobs(jobs)) {
      return { value: null, missing: 'not_applicable', qualityFlags: [] };
    }

    const synced = normalize(moduleData as TModule, jobs, diagnoses, activeModules);

    // 순서 2: 이 모듈 상병이 없거나 직력 정보 자체가 없음.
    if (diagnosesOf(synced).length === 0 || jobs.length === 0) {
      return { value: null, missing: 'not_entered', qualityFlags: [] };
    }

    const sanitizedShared = { ...shared, jobs, diagnoses };
    const result = compute({ shared: sanitizedShared, module: synced.moduleData, activeModules });

    // 순서 3: 시간적 선후관계 공통 필드 미입력, 또는 어느 진단 entry든 필수 필드 미입력.
    const hasMissingDiagnosisFields = result.diagnosisSummaries.some((summary) => summary.missingFields.length > 0);
    if (result.missingCommonFields.length > 0 || hasMissingDiagnosisFields) {
      return { value: null, missing: 'not_entered', qualityFlags: [] };
    }

    // 순서 3b(공통 0단계 숫자 파싱, 정상 계산 경로에서만 부가): coercion 이전 원본 문자열을
    // 먼저 본다 — 비어있지 않은데 parseFloat가 NaN이면 invalid qualityFlag. 값 자체는 기존
    // 계산기(toNumber, ||0)와 동일하게 그대로 0으로 계산되도록 둔다(계산 로직 재구현 금지).
    const qualityFlagSet = new Set<QualityFlag>();
    for (const jobEvaluation of synced.moduleData.jobEvaluations) {
      // 미포함 직력의 입력값은 모듈 데이터에 남아 있지만 계산에서 빠지므로 숫자 검증 대상도 아니다.
      if (isJobIdExcluded(jobs, jobEvaluation.sharedJobId)) continue;
      for (const entry of jobEvaluation.diagnosisEntries || []) {
        for (const field of NUMERIC_ENTRY_FIELDS) {
          const raw = entry[field];
          if (isBlank(raw)) continue;
          if (!Number.isFinite(parseFloat(String(raw)))) {
            qualityFlagSet.add('invalid');
          }
        }
      }
    }

    // 순서 4: 정상 계산 — 이 case의 모든 job×진단 조합 중 가장 심각한 등급을 대표값으로 낸다.
    // diagnosisSummaries는 이 시점에 반드시 1개 이상 있다(순서 2에서 진단·직력 없음을 걸렀고,
    // 각 진단은 모든 job에 대해 요약을 만들므로).
    const worstGrade = result.diagnosisSummaries.reduce((worst, summary) => {
      const worstIndex = gradeOrder.indexOf(worst);
      const currentIndex = gradeOrder.indexOf(summary.burdenGrade);
      return currentIndex > worstIndex ? summary.burdenGrade : worst;
    }, result.diagnosisSummaries[0].burdenGrade);

    return { value: worstGrade, missing: null, qualityFlags: Array.from(qualityFlagSet) };
  }

  // ── PR0-B4 Slice 8a — temporal 4개(case grain). 모듈의 정규화가 이미 계산해둔
  // temporalSequence ?? temporalRelation 병합 결과(moduleData.temporalSequence)를 그대로
  // 읽는다(재구현 금지 — 계획 §6 "temporalSequence/temporalRelation 각각 변수화 금지").
  function getTemporalSequence(migrationResult: MigrationResult<AnalysisPatient>) {
    const { payload } = migrationResult;
    const activeModules = payload.data.activeModules ?? [];
    const moduleData = (payload.data.modules as Record<string, unknown> | undefined)?.[moduleId];
    if (!activeModules.includes(moduleId) || !isPlainObject(moduleData)) return null;

    const shared = (payload.data.shared as Record<string, unknown>) ?? {};
    const rawJobs = Array.isArray(shared.jobs) ? shared.jobs : [];
    const jobs = rawJobs.filter(isPlainObject) as unknown as TJob[];
    const rawDiagnoses = Array.isArray(shared.diagnoses) ? shared.diagnoses : [];
    const diagnoses = rawDiagnoses.filter(isPlainObject) as unknown as TDiag[];

    return normalize(moduleData as TModule, jobs, diagnoses, activeModules).moduleData.temporalSequence;
  }

  function temporalRecentTaskChange(migrationResult: MigrationResult<AnalysisPatient>): ExtractedValue<string> {
    const temporal = getTemporalSequence(migrationResult);
    if (!temporal) return { value: null, missing: 'structural_missing', qualityFlags: [] };
    const raw = temporal.recent_task_change;
    if (isBlankScalar(raw)) return { value: null, missing: 'not_entered', qualityFlags: [] };
    if (typeof raw !== 'string' || !RECENT_TASK_CHANGE_VALUES.includes(raw)) {
      return { value: null, missing: 'not_entered', qualityFlags: ['invalid'] };
    }
    return { value: raw, missing: null, qualityFlags: [] };
  }

  function temporalTaskChangeDate(migrationResult: MigrationResult<AnalysisPatient>): ExtractedValue<string> {
    const temporal = getTemporalSequence(migrationResult);
    if (!temporal) return { value: null, missing: 'structural_missing', qualityFlags: [] };
    const raw = temporal.task_change_date;
    if (isBlankScalar(raw)) return { value: null, missing: 'not_entered', qualityFlags: [] };
    if (typeof raw !== 'string' || !parseStrictIsoDate(raw)) {
      return { value: null, missing: 'not_entered', qualityFlags: ['invalid'] };
    }
    return { value: raw, missing: null, qualityFlags: [] };
  }

  function temporalSymptomOnsetInterval(migrationResult: MigrationResult<AnalysisPatient>): ExtractedValue<string> {
    const temporal = getTemporalSequence(migrationResult);
    if (!temporal) return { value: null, missing: 'structural_missing', qualityFlags: [] };
    const raw = temporal.symptom_onset_interval;
    if (isBlankScalar(raw)) return { value: null, missing: 'not_entered', qualityFlags: [] };
    if (typeof raw !== 'string') return { value: null, missing: 'not_entered', qualityFlags: ['invalid'] };
    return { value: raw, missing: null, qualityFlags: [] };
  }

  function temporalImprovesWithRest(migrationResult: MigrationResult<AnalysisPatient>): ExtractedValue<boolean> {
    const temporal = getTemporalSequence(migrationResult);
    if (!temporal) return { value: null, missing: 'structural_missing', qualityFlags: [] };
    const raw = temporal.improves_with_rest;
    if (isBlankScalar(raw)) return { value: null, missing: 'not_entered', qualityFlags: [] };
    if (raw === 'yes') return { value: true, missing: null, qualityFlags: [] };
    if (raw === 'no') return { value: false, missing: null, qualityFlags: [] };
    return { value: null, missing: 'not_entered', qualityFlags: ['invalid'] };
  }

  return { burdenGradeMax, temporalRecentTaskChange, temporalTaskChangeDate, temporalSymptomOnsetInterval, temporalImprovesWithRest };
}
