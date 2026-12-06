// 팔꿈치 · 손목 전체 계산(플래그 · 등급 · 필수 필드 · 서술 · 완료 판정 · BK 묶음)의 공통 골격
// (REFACTORING_ROADMAP Phase 4 K3, P4-20). 두 모듈의 derived.ts(원본 src/modules/{elbow,wrist}/utils/calculations.js에서
// 옮겨 온 것)는 같은 순서의 같은 로직이었다 — 여기 한 벌로 두고, 모듈마다 다른 것은 config로 받는다:
//   · 표와 문구 — 라벨 표 · 빠진 필드 이름 표 · 필수 필드 목록 · 플래그 순서 · 위험 요인 집합 · 플래그 메타와 대체 아이콘 ·
//     패턴 플래그 목록 · 등급 임계값 · 부위 낱말 · 서술의 낱말과 줄 머리(값은 각 모듈 파일에 지금 값 그대로 적는다)
//   · BK 분기 — 분기별 필수 필드 · 분기별 플래그 · 질환별 서술(BK 집합과 문구가 모듈마다 다르다, 모듈 파일의 switch 그대로)
//   · 정규화 · 시간 순서 빈 값 · 정규화 결과에서 상병 목록을 꺼내는 함수(키 이름이 elbowDiagnoses / wristDiagnoses로 다르다)
// 두 모듈의 derived.ts는 이 팩토리를 부르고 지금 이름 · 시그니처 · 타입 그대로 함수로 내보낸다. 이 파일은 tsup 엔트리가 아니며
// CJS에서는 엔트리마다 한 벌씩 들어가므로 모듈 수준의 변하는 상태를 두지 않는다.

import { calculateAge, calculateBMI } from '../../common';
import { hasNoEvaluableJobs, isJobIdExcluded } from '../../jobScope';
import type { CompletionContext } from '../../analyticsRegistry';

// ── 두 모듈의 분기 함수(모듈 파일)도 쓰는 작은 도우미 — 두 모듈이 같은 코드였다.

export function hasValue(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  return value !== '' && value !== null && value !== undefined;
}

export function toNumber(value: unknown): number {
  const parsed = parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatList(values: unknown, labelMap: Record<string, string>): string {
  const arr = values as string[] | undefined;
  if (!arr || arr.length === 0) return '-';
  return arr.map((value) => labelMap[value] || value).join(', ');
}

export function labelValue(value: unknown, map: Record<string, string>): string {
  if (!value) return '-';
  const key = String(value);
  return map[key] || key;
}

// ── 공통 골격이 읽는 모양

/** 엔트리 가운데 공통 골격이 읽는 필드. */
export interface UpperLimbDerivedEntry {
  diagnosisId?: string;
  selectedBkType?: string;
  main_task_name?: string;
  direct_anatomic_link?: string;
  exposure_types?: string[];
  repetition_level?: string;
  daily_exposure_hours?: string | number;
  shift_share_percent?: string | number;
  days_per_week?: string | number;
  work_pattern?: string;
  rest_distribution?: string;
  force_level?: string;
  awkward_posture_level?: string;
  static_holding_level?: string;
  direct_pressure_level?: string;
  vibration_exposure?: string;
  bk2101_cycle_seconds?: string | number;
  bk2101_repetition_per_hour?: string | number;
  [key: string]: unknown;
}

export interface UpperLimbDerivedDiagnosis {
  id?: string;
  side?: string;
  confirmedRight?: string;
  confirmedLeft?: string;
  assessmentRight?: string;
  assessmentLeft?: string;
  reasonRight?: unknown[];
  reasonLeft?: unknown[];
}

export interface UpperLimbDerivedJob {
  id?: string;
  jobName?: string;
}

export interface UpperLimbDerivedTemporal {
  recent_task_change?: string;
  task_change_date?: string;
  symptom_onset_interval?: string;
  improves_with_rest?: string;
  [key: string]: unknown;
}

export interface UpperLimbDerivedNormalized<TDiag, TEntry, TTemporal> {
  moduleData: {
    temporalSequence: TTemporal;
    jobEvaluations: Array<{ sharedJobId?: string; diagnosisEntries?: TEntry[] }>;
  };
  diagnoses: TDiag[];
}

export interface UpperLimbFlagMeta {
  label: string;
  description: string;
  tone: string;
  icon: string;
}

export interface UpperLimbFlagItem extends UpperLimbFlagMeta {
  key: string;
}

export interface UpperLimbBurdenThresholds {
  highByCount: number;
  noneMax: number;
  mildAt: number;
  moderateMax: number;
}

export interface UpperLimbDiagnosisSummary<TDiag, TEntry> {
  sharedJobId: string;
  jobName: string;
  diagnosisId?: string;
  diagnosis: TDiag;
  entry: TEntry;
  branchLabel: string;
  flags: Record<string, boolean>;
  positiveFlags: string[];
  flagItems: UpperLimbFlagItem[];
  riskFactorItems: UpperLimbFlagItem[];
  riskFactorCount: number;
  burdenGrade: string;
  riskFactorSentence: string;
  missingFields: string[];
  narrative: string;
}

export interface UpperLimbJobSummary<TDiag, TEntry> {
  sharedJobId: string;
  jobName: string;
  diagnosisSummaries: Array<UpperLimbDiagnosisSummary<TDiag, TEntry>>;
  completedCount: number;
  flagCount: number;
}

export interface UpperLimbCalcResult<TDiag, TEntry, TTemporal> {
  age: number;
  bmi: string | number;
  temporalSequence: TTemporal;
  temporalFlags: Record<string, boolean>;
  temporalFlagItems: UpperLimbFlagItem[];
  missingCommonFields: string[];
  jobSummaries: Array<UpperLimbJobSummary<TDiag, TEntry>>;
  diagnosisSummaries: Array<UpperLimbDiagnosisSummary<TDiag, TEntry>>;
  anyFlagged: boolean;
  noEvaluableJobs: boolean;
}

export interface UpperLimbBkDiagnosisGroup<TDiag, TEntry> {
  bkType: string;
  isGrouped: boolean;
  items: Array<{ diagnosis: TDiag; entry: TEntry | null }>;
}

export interface UpperLimbBkSummaryGroup<TSummary> {
  bkType: string;
  isGrouped: boolean;
  summaries: TSummary[];
}

export interface UpperLimbDerivedConfig<
  TEntry extends UpperLimbDerivedEntry,
  TDiag extends UpperLimbDerivedDiagnosis,
  TJob extends UpperLimbDerivedJob,
  TTemporal extends UpperLimbDerivedTemporal,
  TModule,
> {
  // 정규화
  normalize(
    moduleData: TModule,
    jobs: TJob[],
    diagnoses: TDiag[],
    activeModules: string[],
  ): UpperLimbDerivedNormalized<TDiag, TEntry, TTemporal>;
  createTemporalSequence(): TTemporal;

  // 표(모듈마다 통째로 — 순서가 있는 목록은 그 순서 그대로)
  yesNoLabels: Record<string, string>;
  loadLevelLabels: Record<string, string>;
  repetitionLevelLabels: Record<string, string>;
  fieldLabels: Record<string, string>;
  bkTypeLabels: Record<string, string>;
  exposureTypeLabels: Record<string, string>;
  requiredEntryFields: readonly string[];
  flagOrder: readonly string[];
  riskFactorFlags: ReadonlySet<string>;
  flagMeta: Record<string, UpperLimbFlagMeta>;
  /** FLAG_META에 없는 키의 대체 아이콘(팔꿈치 '•' · 손목 '❔'). */
  fallbackFlagIcon: string;
  /** 고도 관문의 "질환별 패턴 지지" 플래그(모듈의 BK 집합). */
  patternFlags: readonly string[];
  /** 등급 임계값(손목은 공개 함수가 바꿔 받을 수 있는 기본값, 팔꿈치는 고정값). */
  burdenThresholds: UpperLimbBurdenThresholds;

  // 문구
  /** 등급 문장의 부위 낱말('팔꿈치' / '손목/손'). */
  regionWord: string;
  /** 공통 노출 문구에서 awkward_posture의 낱말. */
  awkwardPostureWord: string;
  /** 연결성 없음 서술의 두 줄(연결성 값의 라벨을 받는다 — 낱말과 콜론이 모듈마다 다르다). */
  noLinkNarrativeLines(linkLabel: string): string[];
  /** 서술 2 ~ 4줄의 머리 낱말. */
  narrativeShareWord: string;
  narrativeExposureHead: string;
  narrativeDetailHead: string;

  // BK 분기(모듈 파일의 switch)
  branchRequiredFields(entry: TEntry): string[];
  /** 공통 플래그를 다 매긴 뒤 BK 분기 플래그를 더한다(같은 flags 객체에 — 키가 들어가는 순서가 결과의 일부다). */
  applyBranchFlags(entry: TEntry, flags: Record<string, boolean>, repetitionPerHour: number): void;
  /** 서술의 "질환별" 줄(팔꿈치는 BK2101을 여기서 가르고 손목은 분기 서술에 맡긴다). */
  detailNarrative(entry: TEntry): string;
}

export function createUpperLimbDerived<
  TEntry extends UpperLimbDerivedEntry,
  TDiag extends UpperLimbDerivedDiagnosis,
  TJob extends UpperLimbDerivedJob,
  TTemporal extends UpperLimbDerivedTemporal,
  TModule,
>(config: UpperLimbDerivedConfig<TEntry, TDiag, TJob, TTemporal, TModule>) {
  type Summary = UpperLimbDiagnosisSummary<TDiag, TEntry>;
  const {
    normalize,
    createTemporalSequence,
    yesNoLabels,
    loadLevelLabels,
    repetitionLevelLabels,
    fieldLabels,
    bkTypeLabels,
    exposureTypeLabels,
    requiredEntryFields,
    flagOrder,
    riskFactorFlags,
    flagMeta,
    fallbackFlagIcon,
    patternFlags,
    burdenThresholds,
    regionWord,
    awkwardPostureWord,
    noLinkNarrativeLines,
    narrativeShareWord,
    narrativeExposureHead,
    narrativeDetailHead,
    branchRequiredFields,
    applyBranchFlags,
    detailNarrative,
  } = config;

  function getBk2101RepetitionPerHour(entry: TEntry = {} as TEntry): number {
    const cycleSeconds = toNumber(entry.bk2101_cycle_seconds);
    if (cycleSeconds > 0) {
      return Math.round((3600 / cycleSeconds) * 10) / 10;
    }
    const repetitionPerHour = toNumber(entry.bk2101_repetition_per_hour);
    return repetitionPerHour > 0 ? repetitionPerHour : 0;
  }

  function getTemporalRequiredFields(temporalSequence: TTemporal = {} as TTemporal): string[] {
    const required = ['recent_task_change', 'improves_with_rest'];
    if (temporalSequence.recent_task_change && temporalSequence.recent_task_change !== 'none') {
      required.push('task_change_date', 'symptom_onset_interval');
    }
    return required;
  }

  function getConditionalRequiredFields(entry: TEntry = {} as TEntry): string[] {
    if (entry.direct_anatomic_link !== 'yes') return [];
    const conditional: string[] = [];
    const exposureTypes = entry.exposure_types || [];
    if (exposureTypes.includes('repetition')) conditional.push('repetition_level');
    if (exposureTypes.includes('force')) conditional.push('force_level');
    if (exposureTypes.includes('awkward_posture')) conditional.push('awkward_posture_level');
    return conditional;
  }

  function getMissingFields(source: Record<string, unknown>, fields: readonly string[]): string[] {
    return fields.filter((field) => !hasValue(source[field])).map((field) => fieldLabels[field] || field);
  }

  function shouldEvaluateExposureDetails(entry: TEntry = {} as TEntry): boolean {
    return entry.direct_anatomic_link === 'yes';
  }

  function computeTemporalFlags(temporalSequence: TTemporal = {} as TTemporal): Record<string, boolean> {
    const flags: Record<string, boolean> = {};

    if (
      temporalSequence.recent_task_change &&
      temporalSequence.recent_task_change !== 'none' &&
      temporalSequence.improves_with_rest === 'yes'
    ) {
      flags.temporal_fit_high = true;
    }

    if (temporalSequence.recent_task_change === 'none' && temporalSequence.improves_with_rest === 'no') {
      flags.temporal_fit_unclear = true;
    }

    return flags;
  }

  function computeDiagnosisFlags(entry: TEntry = {} as TEntry, temporalSequence: TTemporal = {} as TTemporal): Record<string, boolean> {
    const flags: Record<string, boolean> = { ...computeTemporalFlags(temporalSequence) };
    const dailyHours = toNumber(entry.daily_exposure_hours);
    const shiftSharePercent = toNumber(entry.shift_share_percent);
    const repetitionPerHour = getBk2101RepetitionPerHour(entry);

    if (entry.direct_anatomic_link === 'yes' && (entry.exposure_types || []).length >= 1) {
      flags.core_exposure_present = true;
    }

    if (
      entry.direct_anatomic_link === 'no' ||
      (hasValue(entry.direct_anatomic_link) && (entry.exposure_types || []).length === 0)
    ) {
      flags.core_exposure_unclear = true;
    }

    if (!shouldEvaluateExposureDetails(entry)) {
      return flags;
    }

    if (hasValue(entry.daily_exposure_hours) || hasValue(entry.shift_share_percent)) {
      const isContinuous = entry.work_pattern === 'continuous';
      const highThresholdHours = isContinuous ? 1.5 : 3;
      const highThresholdShare = isContinuous ? 20 : 40;
      const moderateMinHours = isContinuous ? 0 : 1.5;
      const moderateMinShare = isContinuous ? 0 : 20;

      if (dailyHours >= highThresholdHours || shiftSharePercent >= highThresholdShare) {
        flags.daily_share_high = true;
      } else if (
        (dailyHours >= moderateMinHours && dailyHours < highThresholdHours) ||
        (shiftSharePercent >= moderateMinShare && shiftSharePercent < highThresholdShare)
      ) {
        flags.daily_share_moderate = true;
      } else {
        flags.daily_share_low = true;
      }
    }

    if (
      entry.rest_distribution === 'insufficient' ||
      (entry.work_pattern === 'continuous' && entry.rest_distribution === 'moderate')
    ) {
      flags.rest_unfavorable = true;
    }

    if (['moderate', 'high'].includes(String(entry.force_level)) || entry.awkward_posture_level === 'frequent') {
      flags.mechanical_load_dominant = true;
    }

    if (entry.direct_pressure_level === 'frequent') {
      flags.pressure_load_dominant = true;
    }

    if (entry.vibration_exposure === 'present') {
      flags.vibration_present = true;
    }

    applyBranchFlags(entry, flags, repetitionPerHour);

    return flags;
  }

  function formatPositiveFlags(flags: Record<string, boolean> = {}): string[] {
    return flagOrder.filter((flagName) => flags[flagName]);
  }

  function buildFlagItems(flags: Record<string, boolean> = {}): UpperLimbFlagItem[] {
    return formatPositiveFlags(flags).map((key) => ({
      key,
      ...(flagMeta[key] || { label: key, description: key, tone: 'neutral', icon: fallbackFlagIcon }),
    }));
  }

  function buildRiskFactorItems(flags: Record<string, boolean> = {}): UpperLimbFlagItem[] {
    return formatPositiveFlags(flags)
      .filter((key) => riskFactorFlags.has(key))
      .map((key) => ({
        key,
        ...(flagMeta[key] || { label: key, description: key, tone: 'neutral', icon: fallbackFlagIcon }),
      }));
  }

  function hasBkPatternSupported(flags: Record<string, boolean> = {}): boolean {
    return patternFlags.some((flagName) => Boolean(flags[flagName]));
  }

  function isHighBurdenGateSatisfied(flags: Record<string, boolean> = {}): boolean {
    return Boolean(flags.core_exposure_present && flags.daily_share_high && hasBkPatternSupported(flags));
  }

  function getBurdenGrade(
    riskFactorCount = 0,
    flags: Record<string, boolean> = {},
    thresholds: UpperLimbBurdenThresholds = burdenThresholds,
  ): string {
    if (isHighBurdenGateSatisfied(flags)) return '고도';
    if (riskFactorCount >= thresholds.highByCount) return '고도';
    if (riskFactorCount <= thresholds.noneMax) return '부담 작업 아님';
    if (riskFactorCount === thresholds.mildAt) return '경도';
    if (riskFactorCount <= thresholds.moderateMax) return '중등도';
    return '고도';
  }

  function getRiskFactorSentence(riskFactorCount = 0, flags: Record<string, boolean> = {}): string {
    const grade = getBurdenGrade(riskFactorCount, flags);
    if (isHighBurdenGateSatisfied(flags)) {
      return `핵심 노출 확인, 일일 노출량 높음, 질환별 패턴 지지 조건을 모두 만족하여 ${regionWord} 부위 부담이 고도인 작업입니다.`;
    }
    if (grade === '부담 작업 아님') {
      return `확인된 위험 요인이 ${riskFactorCount}개로 ${regionWord} 부위 부담 작업이 아닙니다.`;
    }
    return `확인된 위험 요인이 ${riskFactorCount}개로 ${regionWord} 부위 부담이 ${grade}인 작업입니다.`;
  }

  function formatCommonExposureTypeText(entry: TEntry = {} as TEntry): string {
    return (
      (entry.exposure_types || [])
        .map((type) => {
          if (type === 'repetition') {
            return `반복 동작(${labelValue(entry.repetition_level, repetitionLevelLabels)})`;
          }
          if (type === 'force') {
            return `힘 사용(${labelValue(entry.force_level, loadLevelLabels)})`;
          }
          if (type === 'awkward_posture') {
            return `${awkwardPostureWord}(${labelValue(entry.awkward_posture_level, loadLevelLabels)})`;
          }
          return exposureTypeLabels[type] || type;
        })
        .join(', ') || '-'
    );
  }

  function generateNarrative({ entry }: { entry: TEntry; temporalSequence?: TTemporal }): string {
    if (!shouldEvaluateExposureDetails(entry)) {
      return noLinkNarrativeLines(labelValue(entry.direct_anatomic_link, yesNoLabels)).join('\n');
    }

    const exposureTypeText = formatCommonExposureTypeText(entry);
    const branchNarrative = detailNarrative(entry);

    return [
      `문제 작업: ${entry.main_task_name || '미입력'}`,
      `작업량: 1일 ${entry.daily_exposure_hours || '-'}시간, ${narrativeShareWord} ${entry.shift_share_percent || '-'}%, 주당 ${entry.days_per_week || '-'}일`,
      `${narrativeExposureHead}: ${exposureTypeText}`,
      `${narrativeDetailHead}: ${branchNarrative}`,
    ].join('\n');
  }

  function buildDiagnosisSummary({
    diagnosis,
    job,
    entry,
    temporalSequence,
  }: {
    diagnosis: TDiag;
    job: TJob;
    entry: TEntry | undefined;
    temporalSequence: TTemporal;
  }): Summary {
    const safeEntry = entry || ({} as TEntry);
    const flags = computeDiagnosisFlags(safeEntry, temporalSequence);
    const riskFactorItems = buildRiskFactorItems(flags);
    const riskFactorCount = riskFactorItems.length;
    const burdenGrade = getBurdenGrade(riskFactorCount, flags);
    const detailMissingFields = shouldEvaluateExposureDetails(safeEntry)
      ? [
          ...getMissingFields(safeEntry, requiredEntryFields),
          ...getMissingFields(safeEntry, getConditionalRequiredFields(safeEntry)),
          ...getMissingFields(safeEntry, branchRequiredFields(safeEntry)),
        ]
      : [];
    const missingFields = [...getMissingFields(safeEntry, ['selectedBkType', 'direct_anatomic_link']), ...detailMissingFields];

    return {
      sharedJobId: job?.id || '',
      jobName: job?.jobName || '',
      diagnosisId: diagnosis.id,
      diagnosis,
      entry: safeEntry,
      branchLabel: (safeEntry.selectedBkType && bkTypeLabels[safeEntry.selectedBkType]) || '-',
      flags,
      positiveFlags: formatPositiveFlags(flags),
      flagItems: buildFlagItems(flags),
      riskFactorItems,
      riskFactorCount,
      burdenGrade,
      riskFactorSentence: getRiskFactorSentence(riskFactorCount, flags),
      missingFields,
      narrative: generateNarrative({ entry: safeEntry, temporalSequence }),
    };
  }

  function computeCalc(patientData: {
    shared?: Record<string, unknown> & { jobs?: TJob[]; diagnoses?: TDiag[]; birthDate?: unknown; injuryDate?: unknown; height?: unknown; weight?: unknown };
    module?: TModule;
    activeModules?: string[];
  }): UpperLimbCalcResult<TDiag, TEntry, TTemporal> {
    const shared = patientData.shared || {};
    const jobs = shared.jobs || [];
    const synced = normalize(patientData.module || ({} as TModule), jobs, shared.diagnoses || [], patientData.activeModules || []);
    const temporalSequence = synced.moduleData.temporalSequence || createTemporalSequence();
    const temporalFlags = computeTemporalFlags(temporalSequence);
    const missingCommonFields = getMissingFields(temporalSequence, getTemporalRequiredFields(temporalSequence));
    const temporalFlagItems = buildFlagItems(temporalFlags);
    const age = calculateAge(shared.birthDate as string, shared.injuryDate as string);
    const bmi = calculateBMI(shared.height as string | number, shared.weight as string | number);

    // "신체부담평가 미포함" 직력의 jobEvaluations는 normalize(전체 jobs)로 그대로 보존하고, 평가 결과만 뺀다.
    const evaluatedJobEvaluations = synced.moduleData.jobEvaluations.filter(
      (jobEvaluation) => !isJobIdExcluded(jobs, jobEvaluation.sharedJobId),
    );
    const jobSummaries: Array<UpperLimbJobSummary<TDiag, TEntry>> = evaluatedJobEvaluations.map((jobEvaluation) => {
      const job = jobs.find((item) => item.id === jobEvaluation.sharedJobId) || ({ id: jobEvaluation.sharedJobId, jobName: '' } as TJob);
      const diagnosisSummaries = synced.diagnoses.map((diagnosis) => {
        const entry = (jobEvaluation.diagnosisEntries || []).find((item) => item.diagnosisId === diagnosis.id);
        return buildDiagnosisSummary({ diagnosis, job, entry, temporalSequence });
      });

      return {
        sharedJobId: job.id || '',
        jobName: job.jobName || '',
        diagnosisSummaries,
        completedCount: diagnosisSummaries.filter((summary) => summary.missingFields.length === 0).length,
        flagCount: diagnosisSummaries.reduce((sum, summary) => sum + summary.flagItems.length, 0),
      };
    });

    const diagnosisSummaries = jobSummaries.flatMap((jobSummary) => jobSummary.diagnosisSummaries);

    return {
      age,
      bmi,
      temporalSequence,
      temporalFlags,
      temporalFlagItems,
      missingCommonFields,
      jobSummaries,
      diagnosisSummaries,
      anyFlagged: temporalFlagItems.length > 0 || diagnosisSummaries.some((summary) => summary.flagItems.length > 0),
      noEvaluableJobs: hasNoEvaluableJobs(jobs),
    };
  }

  function isDiagnosisAssessmentComplete(diag: TDiag | undefined): boolean {
    if (!diag?.side) return false;
    const needRight = diag.side === 'right' || diag.side === 'both';
    const needLeft = diag.side === 'left' || diag.side === 'both';

    if (needRight) {
      if (!diag.confirmedRight || !diag.assessmentRight) return false;
      if (diag.assessmentRight === 'low' && !(diag.reasonRight || []).length) return false;
    }

    if (needLeft) {
      if (!diag.confirmedLeft || !diag.assessmentLeft) return false;
      if (diag.assessmentLeft === 'low' && !(diag.reasonLeft || []).length) return false;
    }

    return true;
  }

  function isAssessmentComplete(ctx: CompletionContext): boolean {
    const shared = ctx.shared as { jobs?: TJob[]; diagnoses?: TDiag[] };
    const jobs = shared.jobs || [];
    const activeModules = ctx.activeModules || [];
    const synced = normalize(ctx.module as TModule, jobs, shared.diagnoses || [], activeModules);
    const calc = computeCalc({ shared, module: synced.moduleData as unknown as TModule, activeModules });

    if (synced.diagnoses.length === 0) return false;

    // 순서: 상병 평가 완료 → 직력 0개면 미완료 → 전부 "신체부담평가 미포함"이면 완료 → 공통·직력별 검사.
    // 전부 미포함이면 공통 노출 항목(missingCommonFields)·직력별 신체부담 입력을 요구하지 않는다.
    const diagnosisComplete = synced.diagnoses.every((diag) => isDiagnosisAssessmentComplete(diag));
    if (!diagnosisComplete) return false;
    if (jobs.length === 0) return false;
    if (hasNoEvaluableJobs(jobs)) return true;
    if (calc.missingCommonFields.length > 0) return false;

    return calc.jobSummaries.every((jobSummary) =>
      jobSummary.diagnosisSummaries.every((summary) => summary.missingFields.length === 0),
    );
  }

  // ── BK 유형별 그룹화 helper ──

  const BK_META_FIELDS = new Set(['diagnosisId', 'selectedBkType', 'bkSelectionMode', 'bkAutoSyncedFrom']);

  function scoreEntry(entry: TEntry | null | undefined): number {
    if (!entry) return 0;
    return Object.entries(entry).filter(
      ([k, v]) => !BK_META_FIELDS.has(k) && v !== '' && v !== null && !(Array.isArray(v) && v.length === 0),
    ).length;
  }

  function groupDiagnosesByBkType(
    diagnoses: TDiag[],
    jobEvaluation: { diagnosisEntries?: TEntry[] },
  ): Array<UpperLimbBkDiagnosisGroup<TDiag, TEntry>> {
    const map = new Map<string, UpperLimbBkDiagnosisGroup<TDiag, TEntry>>();
    (diagnoses || []).forEach((diagnosis) => {
      const entry = (jobEvaluation.diagnosisEntries || []).find((item) => item.diagnosisId === diagnosis.id);
      const bkType = entry?.selectedBkType || '';
      const key = bkType ? bkType : `__none__:${diagnosis.id}`;
      if (!map.has(key)) {
        map.set(key, { bkType, isGrouped: !!bkType, items: [] });
      }
      map.get(key)!.items.push({ diagnosis, entry: entry || null });
    });
    return Array.from(map.values());
  }

  function groupSummariesByBkType<TSummary extends Summary>(diagnosisSummaries: TSummary[] = []): Array<UpperLimbBkSummaryGroup<TSummary>> {
    const map = new Map<string, UpperLimbBkSummaryGroup<TSummary>>();
    diagnosisSummaries.forEach((summary) => {
      const bkType = summary.entry?.selectedBkType || '';
      const diagnosisId = summary.diagnosis?.id || summary.entry?.diagnosisId || '';
      const key = bkType ? bkType : `__none__:${diagnosisId}`;
      if (!map.has(key)) {
        map.set(key, { bkType, isGrouped: !!bkType, summaries: [] });
      }
      map.get(key)!.summaries.push(summary);
    });
    return Array.from(map.values());
  }

  function pickRepresentativeEntry(items: Array<{ entry: TEntry | null }>): TEntry {
    const scored = (items || []).map(({ entry }) => ({ entry, score: scoreEntry(entry) }));
    scored.sort((a, b) => b.score - a.score);
    return scored[0]?.entry || items[0]?.entry || ({} as TEntry);
  }

  function mergeBkGroupSummaries<TSummary extends Summary>(summaries: TSummary[]): TSummary {
    const primary = (summaries || []).reduce(
      (best: TSummary & { _score?: number }, s) => {
        const score = scoreEntry(s.entry);
        return score > (best._score || 0) ? { ...s, _score: score } : best;
      },
      { ...(summaries[0] || ({} as TSummary)), _score: 0 },
    );

    const missingFields = [...new Set(summaries.flatMap((s) => s.missingFields || []))];

    const flagMap = new Map<string, UpperLimbFlagItem>();
    summaries.forEach((s) => (s.flagItems || []).forEach((f) => flagMap.set(f.key, f)));
    const flagItems = Array.from(flagMap.values());

    const rfMap = new Map<string, UpperLimbFlagItem>();
    summaries.forEach((s) => (s.riskFactorItems || []).forEach((f) => rfMap.set(f.key, f)));
    const riskFactorItems = Array.from(rfMap.values());

    const mergedFlags = Object.fromEntries(riskFactorItems.map((item) => [item.key, true]));
    const riskFactorCount = riskFactorItems.length;
    const riskFactorSentence = getRiskFactorSentence(riskFactorCount, mergedFlags);

    const { _score: _removed, ...primaryClean } = primary;
    return {
      ...primaryClean,
      missingFields,
      flagItems,
      riskFactorItems,
      riskFactorCount,
      riskFactorSentence,
    } as TSummary;
  }

  return {
    getBk2101RepetitionPerHour,
    computeTemporalFlags,
    computeDiagnosisFlags,
    getBurdenGrade,
    formatCommonExposureTypeText,
    generateNarrative,
    computeCalc,
    isAssessmentComplete,
    groupDiagnosesByBkType,
    groupSummariesByBkType,
    pickRepresentativeEntry,
    mergeBkGroupSummaries,
  };
}
