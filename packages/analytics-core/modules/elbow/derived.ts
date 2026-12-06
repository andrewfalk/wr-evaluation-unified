// src/modules/elbow/utils/calculations.js에서 계산 함수를 이동(로직 무변경). narrative
// 생성(generateNarrative 등)도 계산 결과의 일부라 함께 이관한다(§1-3 사용자 확정 범위).
// UI 표시 문구(측 표시·상병 상태·사유)는 core에 있다(src/core/i18n/sideLabels.ts·src/core/assessment/vocabulary.ts, Phase 2 C6).
//
// 계산 로직은 손목과 같은 한 벌(../upperLimb/derived.ts, REFACTORING_ROADMAP Phase 4 P4-20) — 여기는 팔꿈치의 표 · 문구 ·
// BK 분기(필수 필드 · 플래그 · 서술 switch)를 지금 값 그대로 두고 팩토리에 넘겨, 지금 이름 · 시그니처 · 타입 그대로 내보낸다.

import type { CompletionContext } from '../../analyticsRegistry';
import { createUpperLimbDerived, formatList, labelValue } from '../upperLimb/derived';
import { BK_TYPE_LABELS, ELBOW_BRANCH_FIELDS, EXPOSURE_TYPE_LABELS, PRESSURE_SOURCE_LABELS, VIBRATION_TOOL_LABELS } from './constants';
import {
  createElbowTemporalSequence,
  normalizeElbowModuleData,
  type ElbowDiagnosis,
  type ElbowDiagnosisEntry,
  type ElbowJobLike,
  type ElbowModuleShape,
  type ElbowTemporalSequence,
} from './legacyNormalize';

export type { ElbowDiagnosis, ElbowDiagnosisEntry, ElbowJobEvaluation, ElbowJobLike, ElbowModuleShape, ElbowTemporalSequence } from './legacyNormalize';
export { createElbowTemporalSequence, inferElbowBkTypeFromDiagnosis, createElbowDiagnosisEntry, isElbowDiagnosis, normalizeElbowModuleData } from './legacyNormalize';
export * from './constants';

const YES_NO_LABELS: Record<string, string> = { yes: '있음', no: '없음', unclear: '불분명' };

const LOAD_LEVEL_LABELS: Record<string, string> = {
  none: '없음',
  mild: '경미',
  moderate: '중등도',
  high: '고강도',
  occasional: '간헐적',
  frequent: '빈번',
  present: '있음',
};

const FIELD_LABELS: Record<string, string> = {
  selectedBkType: 'BK 유형',
  main_task_name: '문제 작업명',
  direct_anatomic_link: '핵심 동작/자세 연결성',
  exposure_types: '공통 핵심 노출유형',
  repetition_level: '반복 동작 정도',
  daily_exposure_hours: '1일 총 노출시간',
  shift_share_percent: '하루 작업 비중',
  days_per_week: '주당 수행일수',
  work_pattern: '작업 형태',
  rest_distribution: '휴식 분포',
  force_level: '힘 사용',
  awkward_posture_level: '비중립 자세',
  static_holding_level: '같은 자세 유지',
  direct_pressure_level: '직접 압박/마찰/충격',
  vibration_exposure: '진동 공구 사용',
  recent_task_change: '최근 작업변화',
  task_change_date: '작업변화 시점',
  symptom_onset_interval: '증상발생까지 기간',
  improves_with_rest: '휴가/업무중단 시 호전',
  bk2101_cycle_seconds: '1회 동작 주기',
  bk2101_repetition_per_hour: '시간당 반복 횟수',
  bk2101_monotony: '단조로운 반복패턴',
  bk2101_forced_dorsal_extension: '강제적 손 배측굴곡',
  bk2101_prosupination: '회내·회외 반복',
  bk2105_elbow_leaning: '팔꿈치를 대고 버티는 작업',
  bk2105_repeated_friction_impact: '반복 마찰/충격',
  bk2105_pressure_source: '압박 원인',
  bk2106_repeated_mechanical_exposure: '반복 기계적 부담',
  bk2106_noncorrectable_posture: '교정 어려운 강제자세',
  bk2106_prolonged_joint_position: '특정 관절자세 장시간 유지',
  bk2106_pressure_source: '압박 원인',
  bk2103_vibration_tool_type: '진동 공구 종류',
  bk2103_daily_vibration_hours: '진동 공구 1일 사용시간',
  bk2103_tool_pressing: '공구를 강하게 쥐거나 누르면서 사용하는 작업',
  bk2103_frequent_high_force_grip: '강하게 쥐는 동작 반복',
};

const REQUIRED_ENTRY_FIELDS = [
  'selectedBkType',
  'main_task_name',
  'direct_anatomic_link',
  'exposure_types',
  'daily_exposure_hours',
  'shift_share_percent',
  'days_per_week',
  'work_pattern',
  'rest_distribution',
];

const FLAG_ORDER = [
  'core_exposure_present',
  'core_exposure_unclear',
  'daily_share_high',
  'daily_share_moderate',
  'daily_share_low',
  'rest_unfavorable',
  'mechanical_load_dominant',
  'pressure_load_dominant',
  'vibration_present',
  'bk2101_high_freq_example',
  'bk2101_pattern_supported',
  'bk2105_pattern_supported',
  'bk2106_pattern_supported',
  'bk2103_pattern_supported',
  'bk2103_transmission_amplifier_present',
  'temporal_fit_high',
  'temporal_fit_unclear',
];

const REPETITION_LEVEL_LABELS: Record<string, string> = { none: '없음', occasional: '가끔', frequent: '빈번' };

const RISK_FACTOR_FLAGS = new Set([
  'core_exposure_present',
  'daily_share_high',
  'daily_share_moderate',
  'rest_unfavorable',
  'mechanical_load_dominant',
  'pressure_load_dominant',
  'vibration_present',
  'bk2101_high_freq_example',
  'bk2101_pattern_supported',
  'bk2105_pattern_supported',
  'bk2106_pattern_supported',
  'bk2103_pattern_supported',
  'bk2103_transmission_amplifier_present',
  'temporal_fit_high',
]);

export interface FlagMeta {
  label: string;
  description: string;
  tone: string;
  icon: string;
}

export const FLAG_META: Record<string, FlagMeta> = {
  core_exposure_present: { label: '핵심 노출 확인', description: '병변과 직접 연결되는 핵심 노출이 확인됩니다.', tone: 'positive', icon: '🎯' },
  core_exposure_unclear: { label: '핵심 노출 불명확', description: '직접 연결되는 핵심 노출 근거가 부족합니다.', tone: 'neutral', icon: '❔' },
  daily_share_high: { label: '일일 노출량 높음', description: '하루 노출 비중이 높은 편입니다.', tone: 'positive', icon: '⏱️' },
  daily_share_moderate: { label: '일일 노출량 중간', description: '하루 노출 비중이 중간 수준입니다.', tone: 'info', icon: '🕒' },
  daily_share_low: { label: '일일 노출량 낮음', description: '하루 노출 비중이 낮은 편입니다.', tone: 'neutral', icon: '🪶' },
  rest_unfavorable: { label: '휴식 분포 불리', description: '휴식이 충분하지 않아 회복 여건이 좋지 않습니다.', tone: 'warning', icon: '🛌' },
  mechanical_load_dominant: { label: '기계적 부담 우세', description: '힘 사용 또는 비중립 자세 부담이 두드러집니다.', tone: 'positive', icon: '💪' },
  pressure_load_dominant: { label: '압박 부담 우세', description: '직접 압박 또는 마찰/충격 부담이 두드러집니다.', tone: 'warning', icon: '📌' },
  vibration_present: { label: '진동 노출 존재', description: '손-팔 진동 공구 노출이 확인됩니다.', tone: 'info', icon: '🛠️' },
  bk2101_pattern_supported: { label: '상과병변 패턴 지지', description: '반복과 힘 사용 양상이 BK2101과 잘 맞습니다.', tone: 'positive', icon: '🔁' },
  bk2105_pattern_supported: { label: '점액낭염 패턴 지지', description: '팔꿈치 압박/마찰 양상이 BK2105와 잘 맞습니다.', tone: 'positive', icon: '🧱' },
  bk2106_pattern_supported: { label: '주관증후군/척골신경병변 패턴 지지', description: '척골신경 주변 압박 부담 양상이 BK2106과 잘 맞습니다.', tone: 'positive', icon: '🧠' },
  bk2103_pattern_supported: { label: '골관절염/박리성 골연골염 패턴 지지', description: '진동 공구 노출 양상이 BK2103과 잘 맞습니다.', tone: 'positive', icon: '⚙️' },
  bk2103_transmission_amplifier_present: { label: 'BK2103 전달 증폭 요인', description: '공구를 강하게 쥐거나 누르면서 사용해 진동 전달이 더 커질 가능성이 있습니다.', tone: 'warning', icon: '📳' },
  temporal_fit_high: { label: '시간적 선후관계 지지', description: '작업 변화와 증상 악화/호전의 시간 흐름이 비교적 잘 맞습니다.', tone: 'info', icon: '🕰️' },
  temporal_fit_unclear: { label: '시간적 선후관계 불명확', description: '증상과 작업 변화의 시간 흐름이 뚜렷하지 않습니다.', tone: 'neutral', icon: '⌛' },
  bk2101_high_freq_example: { label: 'BK2101 고빈도 반복 예시', description: 'BK2101에서 고빈도 반복 작업 사례가 확인됩니다.', tone: 'info', icon: '🔂' },
};

function getBranchRequiredFields(entry: ElbowDiagnosisEntry = {}): string[] {
  switch (entry.selectedBkType) {
    case 'BK2101':
      return ELBOW_BRANCH_FIELDS.BK2101 || [];
    case 'BK2103': {
      const fields = ['vibration_exposure', 'bk2103_tool_pressing'];
      if (entry.vibration_exposure === 'present') {
        fields.push('bk2103_vibration_tool_type', 'bk2103_daily_vibration_hours');
      }
      return fields;
    }
    case 'BK2105': {
      const fields = ['direct_pressure_level', 'bk2105_elbow_leaning'];
      if (entry.direct_pressure_level && entry.direct_pressure_level !== 'none') {
        fields.push('bk2105_pressure_source');
      }
      return fields;
    }
    case 'BK2106': {
      const fields = ['direct_pressure_level', 'static_holding_level'];
      if (entry.direct_pressure_level && entry.direct_pressure_level !== 'none') {
        fields.push('bk2106_pressure_source');
      }
      return fields;
    }
    default:
      return [];
  }
}

function getBk2101BranchNarrative(entry: ElbowDiagnosisEntry = {}): string {
  return [
    `주기 ${entry.bk2101_cycle_seconds || '-'}초`,
    `시간당 ${getBk2101RepetitionPerHour(entry) || '-'}회`,
    `단조 반복 ${labelValue(entry.bk2101_monotony, YES_NO_LABELS)}`,
    `강제 배측굴곡 ${labelValue(entry.bk2101_forced_dorsal_extension, YES_NO_LABELS)}`,
    `회내·회외 ${labelValue(entry.bk2101_prosupination, YES_NO_LABELS)}`,
  ].join(', ');
}

function getBranchNarrative(selectedBkType: string | undefined, entry: ElbowDiagnosisEntry): string {
  switch (selectedBkType) {
    case 'BK2101':
      return [
        `주기 ${entry.bk2101_cycle_seconds || '-'}초`,
        `시간당 ${entry.bk2101_repetition_per_hour || '-'}회`,
        `단조 반복 ${labelValue(entry.bk2101_monotony, YES_NO_LABELS)}`,
        `강제 배측굴곡 ${labelValue(entry.bk2101_forced_dorsal_extension, YES_NO_LABELS)}`,
        `회내·회외 ${labelValue(entry.bk2101_prosupination, YES_NO_LABELS)}`,
      ].join(', ');
    case 'BK2105':
      return [
        `직접 압박/마찰/충격 ${labelValue(entry.direct_pressure_level, LOAD_LEVEL_LABELS)}`,
        `팔꿈치 지지 ${labelValue(entry.bk2105_elbow_leaning, YES_NO_LABELS)}`,
        `압박 원인 ${formatList(entry.bk2105_pressure_source, PRESSURE_SOURCE_LABELS)}`,
      ].join(', ');
    case 'BK2106':
      return [
        `직접 압박/마찰/충격 ${labelValue(entry.direct_pressure_level, LOAD_LEVEL_LABELS)}`,
        `압박 원인 ${formatList(entry.bk2106_pressure_source, PRESSURE_SOURCE_LABELS)}`,
        `같은 자세 유지 ${labelValue(entry.static_holding_level, LOAD_LEVEL_LABELS)}`,
      ].join(', ');
    case 'BK2103':
      return [
        `진동 공구 ${formatList(entry.bk2103_vibration_tool_type, VIBRATION_TOOL_LABELS)}`,
        `1일 사용 ${entry.bk2103_daily_vibration_hours || '-'}시간`,
        `공구를 강하게 쥐거나 누르면서 사용하는 작업 ${labelValue(entry.bk2103_tool_pressing, YES_NO_LABELS)}`,
      ].join(', ');
    default:
      return '질환별 세부 분기 미입력';
  }
}

// 공통 플래그를 다 매긴 뒤 붙는 BK 분기 플래그(원래 computeDiagnosisFlags 끝의 switch 그대로).
function applyBranchFlags(entry: ElbowDiagnosisEntry, flags: Record<string, boolean>, repetitionPerHour: number): void {
  switch (entry.selectedBkType) {
    case 'BK2101':
      if (repetitionPerHour >= 10000) {
        flags.bk2101_high_freq_example = true;
      }
      if (
        (entry.exposure_types || []).includes('repetition') &&
        (['moderate', 'high'].includes(String(entry.force_level)) ||
          entry.awkward_posture_level === 'frequent' ||
          entry.static_holding_level === 'frequent' ||
          entry.bk2101_forced_dorsal_extension === 'yes' ||
          entry.bk2101_prosupination === 'yes')
      ) {
        flags.bk2101_pattern_supported = true;
      }
      break;
    case 'BK2105':
      if (entry.bk2105_elbow_leaning === 'yes' || entry.direct_pressure_level === 'frequent') {
        flags.bk2105_pattern_supported = true;
      }
      break;
    case 'BK2106':
      if (
        flags.mechanical_load_dominant ||
        entry.static_holding_level === 'frequent' ||
        entry.direct_pressure_level === 'frequent'
      ) {
        flags.bk2106_pattern_supported = true;
      }
      break;
    case 'BK2103':
      if (entry.vibration_exposure === 'present' && (entry.bk2103_vibration_tool_type || []).length >= 1) {
        flags.bk2103_pattern_supported = true;
      }
      if (entry.bk2103_tool_pressing === 'yes' || entry.bk2103_frequent_high_force_grip === 'yes') {
        flags.bk2103_transmission_amplifier_present = true;
      }
      break;
    default:
      break;
  }
}

export interface FlagItem extends FlagMeta {
  key: string;
}

export interface DiagnosisSummary {
  sharedJobId: string;
  jobName: string;
  diagnosisId?: string;
  diagnosis: ElbowDiagnosis;
  entry: ElbowDiagnosisEntry;
  branchLabel: string;
  flags: Record<string, boolean>;
  positiveFlags: string[];
  flagItems: FlagItem[];
  riskFactorItems: FlagItem[];
  riskFactorCount: number;
  burdenGrade: string;
  riskFactorSentence: string;
  missingFields: string[];
  narrative: string;
}

export interface JobSummary {
  sharedJobId: string;
  jobName: string;
  diagnosisSummaries: DiagnosisSummary[];
  completedCount: number;
  flagCount: number;
}

export interface ElbowCalcResult {
  age: number;
  bmi: string | number;
  temporalSequence: ElbowTemporalSequence;
  temporalFlags: Record<string, boolean>;
  temporalFlagItems: FlagItem[];
  missingCommonFields: string[];
  jobSummaries: JobSummary[];
  diagnosisSummaries: DiagnosisSummary[];
  anyFlagged: boolean;
  /** 직력이 있으나 전부 "신체부담평가 미포함" — 소비처는 평가 결론을 만들지 않는다. */
  noEvaluableJobs: boolean;
}

const elbowDerived = createUpperLimbDerived<ElbowDiagnosisEntry, ElbowDiagnosis, ElbowJobLike, ElbowTemporalSequence, ElbowModuleShape>({
  normalize: (moduleData, jobs, diagnoses, activeModules) => {
    const normalized = normalizeElbowModuleData(moduleData, jobs, diagnoses, activeModules);
    return { moduleData: normalized.moduleData, diagnoses: normalized.elbowDiagnoses };
  },
  createTemporalSequence: createElbowTemporalSequence,
  yesNoLabels: YES_NO_LABELS,
  loadLevelLabels: LOAD_LEVEL_LABELS,
  repetitionLevelLabels: REPETITION_LEVEL_LABELS,
  fieldLabels: FIELD_LABELS,
  bkTypeLabels: BK_TYPE_LABELS,
  exposureTypeLabels: EXPOSURE_TYPE_LABELS,
  requiredEntryFields: REQUIRED_ENTRY_FIELDS,
  flagOrder: FLAG_ORDER,
  riskFactorFlags: RISK_FACTOR_FLAGS,
  flagMeta: FLAG_META,
  fallbackFlagIcon: '•',
  patternFlags: ['bk2101_pattern_supported', 'bk2103_pattern_supported', 'bk2105_pattern_supported', 'bk2106_pattern_supported'],
  // 팔꿈치는 공개 함수가 임계값을 받지 않는다 — 원래 코드의 고정값(5 · 1 · 2 · 4) 그대로.
  burdenThresholds: { highByCount: 5, noneMax: 1, mildAt: 2, moderateMax: 4 },
  regionWord: '팔꿈치',
  awkwardPostureWord: '비중립 자세',
  noLinkNarrativeLines: (linkLabel) => [
    `핵심 동작/자세 연결성: ${linkLabel}`,
    '직접 연결되는 핵심 동작/자세가 확인되지 않아 추가 노출 평가는 진행하지 않았습니다.',
  ],
  narrativeShareWord: '하루 작업 비중',
  narrativeExposureHead: '핵심 노출',
  narrativeDetailHead: '질환별 세부 사항',
  branchRequiredFields: getBranchRequiredFields,
  applyBranchFlags,
  // 팔꿈치는 BK2101 서술을 여기서 가른다(getBranchNarrative의 BK2101 갈래는 그래서 닿지 않는다 — 그대로 둔다).
  detailNarrative: (entry) =>
    entry.selectedBkType === 'BK2101' ? getBk2101BranchNarrative(entry) : getBranchNarrative(entry.selectedBkType, entry),
});

export function getBk2101RepetitionPerHour(entry: ElbowDiagnosisEntry = {}): number {
  return elbowDerived.getBk2101RepetitionPerHour(entry);
}

export function computeTemporalFlags(temporalSequence: ElbowTemporalSequence = {}): Record<string, boolean> {
  return elbowDerived.computeTemporalFlags(temporalSequence);
}

export function computeDiagnosisFlags(
  entry: ElbowDiagnosisEntry = {},
  temporalSequence: ElbowTemporalSequence = {},
): Record<string, boolean> {
  return elbowDerived.computeDiagnosisFlags(entry, temporalSequence);
}

export function getElbowBurdenGrade(riskFactorCount = 0, flags: Record<string, boolean> = {}): string {
  return elbowDerived.getBurdenGrade(riskFactorCount, flags);
}

export function formatCommonExposureTypeText(entry: ElbowDiagnosisEntry = {}): string {
  return elbowDerived.formatCommonExposureTypeText(entry);
}

export function generateNarrative({ entry, temporalSequence: _temporalSequence }: { entry: ElbowDiagnosisEntry; temporalSequence?: ElbowTemporalSequence }): string {
  return elbowDerived.generateNarrative({ entry, temporalSequence: _temporalSequence });
}

// 전체 계산 — 원본과 동일 로직. `patientData.module`은 원본 syncElbowModuleData 대신
// normalizeElbowModuleData(legacyNormalize.ts, 이 패키지 전용 독립 구현)로 정규화한다.
export function computeElbowCalc(patientData: {
  shared?: Record<string, unknown> & { jobs?: ElbowJobLike[]; diagnoses?: ElbowDiagnosis[]; birthDate?: unknown; injuryDate?: unknown; height?: unknown; weight?: unknown };
  module?: ElbowModuleShape;
  activeModules?: string[];
}): ElbowCalcResult {
  return elbowDerived.computeCalc(patientData);
}

/** 종합소견 완료 여부 판정 — 원본과 동일 로직. CompletionContext로 파라미터 타입 통일(§1-2). */
export function isElbowAssessmentComplete(ctx: CompletionContext): boolean {
  return elbowDerived.isAssessmentComplete(ctx);
}

// ── BK 유형별 그룹화 helper ──

export interface BkDiagnosisGroup {
  bkType: string;
  isGrouped: boolean;
  items: Array<{ diagnosis: ElbowDiagnosis; entry: ElbowDiagnosisEntry | null }>;
}

export function groupDiagnosesByBkType(diagnoses: ElbowDiagnosis[], jobEvaluation: { diagnosisEntries?: ElbowDiagnosisEntry[] }): BkDiagnosisGroup[] {
  return elbowDerived.groupDiagnosesByBkType(diagnoses, jobEvaluation);
}

export interface BkSummaryGroup {
  bkType: string;
  isGrouped: boolean;
  summaries: DiagnosisSummary[];
}

export function groupSummariesByBkType(diagnosisSummaries: DiagnosisSummary[] = []): BkSummaryGroup[] {
  return elbowDerived.groupSummariesByBkType(diagnosisSummaries);
}

export function pickRepresentativeEntry(items: Array<{ entry: ElbowDiagnosisEntry | null }>): ElbowDiagnosisEntry {
  return elbowDerived.pickRepresentativeEntry(items);
}

export function mergeBkGroupSummaries(summaries: DiagnosisSummary[]): DiagnosisSummary {
  return elbowDerived.mergeBkGroupSummaries(summaries);
}
