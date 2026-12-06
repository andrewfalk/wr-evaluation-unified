// src/modules/wrist/utils/calculations.js에서 계산 함수를 이동(로직 무변경). narrative
// 생성(generateNarrative 등)도 계산 결과의 일부라 함께 이관한다(elbow와 동일한 범위).
// UI 표시 문구(측 표시·상병 상태·사유)는 core에 있다(src/core/i18n/sideLabels.ts·src/core/assessment/vocabulary.ts, Phase 2 C6).
//
// 계산 로직은 팔꿈치와 같은 한 벌(../upperLimb/derived.ts, REFACTORING_ROADMAP Phase 4 P4-20) — 여기는 손목의 표 · 문구 ·
// BK 분기(필수 필드 · 플래그 · 서술 switch)를 지금 값 그대로 두고 팩토리에 넘겨, 지금 이름 · 시그니처 · 타입 그대로 내보낸다.

import type { CompletionContext } from '../../analyticsRegistry';
import { createUpperLimbDerived, formatList, labelValue } from '../upperLimb/derived';
import { BK_TYPE_LABELS, EXPOSURE_TYPE_LABELS, PRESSURE_SOURCE_LABELS, VIBRATION_TOOL_LABELS, WRIST_BRANCH_FIELDS } from './constants';
import {
  createWristTemporalSequence,
  normalizeWristModuleData,
  type WristDiagnosis,
  type WristDiagnosisEntry,
  type WristJobLike,
  type WristModuleShape,
  type WristTemporalSequence,
} from './legacyNormalize';

export type { WristDiagnosis, WristDiagnosisEntry, WristJobEvaluation, WristJobLike, WristModuleShape, WristTemporalSequence } from './legacyNormalize';
export { createWristTemporalSequence, inferWristBkTypeFromDiagnosis, createWristDiagnosisEntry, isWristDiagnosis, normalizeWristModuleData } from './legacyNormalize';
export * from './constants';

const YES_NO_LABELS: Record<string, string> = { yes: '있음', no: '없음', unclear: '불분명' };

const LOAD_LEVEL_LABELS: Record<string, string> = {
  none: '없음',
  mild: '경도',
  moderate: '중등도',
  high: '고강도',
  occasional: '가끔',
  frequent: '빈번',
  present: '있음',
};

const FIELD_LABELS: Record<string, string> = {
  selectedBkType: 'BK 유형',
  main_task_name: '문제 작업명',
  direct_anatomic_link: '해부학적 연결성',
  exposure_types: '공통 노출 유형',
  repetition_level: '반복 동작 정도',
  daily_exposure_hours: '1일 노출 시간',
  shift_share_percent: '근무시간 비중',
  days_per_week: '주당 근무일수',
  work_pattern: '작업 형태',
  rest_distribution: '휴식 분포',
  force_level: '힘 사용',
  awkward_posture_level: '부자연스러운 자세',
  static_holding_level: '정적 자세 유지',
  direct_pressure_level: '직접 압박/마찰/충격',
  vibration_exposure: '진동 공구 사용',
  recent_task_change: '최근 작업변화',
  task_change_date: '작업변화 시점',
  symptom_onset_interval: '증상 발생까지 기간',
  improves_with_rest: '휴식/업무중단 시 호전',
  bk2113_repetitive_wrist_motion: '반복 손목 굴신',
  bk2101_cycle_seconds: '1회 동작 주기',
  bk2101_repetition_per_hour: '시간당 반복 횟수',
  bk2101_monotony: '단조 반복 여부',
  bk2101_forced_dorsal_extension: '강제 손목 배굴',
  bk2101_prosupination: '반복 회내/회외',
  bk2106_pressure_source: '압박 원인',
  bk2103_vibration_tool_type: '진동 공구 종류',
  bk2103_daily_vibration_hours: '진동 공구 1일 사용 시간',
  bk2103_tool_pressing: '공구를 강하게 쥐거나 누르며 사용',
  bk2103_frequent_high_force_grip: '강한 파지 반복',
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
  'bk2103_pattern_supported',
  'bk2103_transmission_amplifier_present',
  'bk2106_pattern_supported',
  'bk2113_pattern_supported',
  'bk2113_combined_exposure_present',
  'temporal_fit_high',
  'temporal_fit_unclear',
];

const REPETITION_LEVEL_LABELS: Record<string, string> = { none: '없음', occasional: '가끔', frequent: '빈번' };

export interface WristBurdenThresholds {
  highByCount: number;
  noneMax: number;
  mildAt: number;
  moderateMax: number;
}

const DEFAULT_BURDEN_THRESHOLDS: WristBurdenThresholds = {
  highByCount: 5,
  noneMax: 1,
  mildAt: 2,
  moderateMax: 4,
};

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
  'bk2103_pattern_supported',
  'bk2103_transmission_amplifier_present',
  'bk2106_pattern_supported',
  'bk2113_pattern_supported',
  'bk2113_combined_exposure_present',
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
  core_exposure_unclear: { label: '핵심 노출 불분명', description: '직접 연결되는 핵심 노출 근거가 부족합니다.', tone: 'neutral', icon: '❔' },
  daily_share_high: { label: '일일 노출량 높음', description: '하루 노출 비중이 높은 편입니다.', tone: 'positive', icon: '⏱️' },
  daily_share_moderate: { label: '일일 노출량 중간', description: '하루 노출 비중이 중간 수준입니다.', tone: 'info', icon: '🕒' },
  daily_share_low: { label: '일일 노출량 낮음', description: '하루 노출 비중이 낮은 편입니다.', tone: 'neutral', icon: '🫧' },
  rest_unfavorable: { label: '휴식 분포 불리', description: '휴식이 충분하지 않아 회복 여건이 좋지 않습니다.', tone: 'warning', icon: '⚠️' },
  mechanical_load_dominant: { label: '기계적 부담 우세', description: '힘 사용이나 부자연스러운 자세 부담이 두드러집니다.', tone: 'positive', icon: '🦾' },
  pressure_load_dominant: { label: '압박 부담 우세', description: '직접 압박이나 마찰 부담이 두드러집니다.', tone: 'warning', icon: '🧱' },
  vibration_present: { label: '진동 노출 존재', description: '진동 공구 노출이 확인됩니다.', tone: 'info', icon: '📳' },
  bk2101_high_freq_example: { label: 'BK2101 고빈도 반복 예시', description: 'BK2101에서 고빈도 반복 작업 사례가 확인됩니다.', tone: 'info', icon: '🔁' },
  bk2101_pattern_supported: { label: 'BK2101 패턴 지지', description: '반복과 힘 사용 양상이 BK2101과 잘 맞습니다.', tone: 'positive', icon: '🧵' },
  bk2103_pattern_supported: { label: 'BK2103 패턴 지지', description: '진동 공구 노출 양상이 BK2103과 잘 맞습니다.', tone: 'positive', icon: '⚙️' },
  bk2103_transmission_amplifier_present: { label: 'BK2103 전달 증폭 요인', description: '강한 파지나 공구 압박으로 진동 전달이 커질 가능성이 있습니다.', tone: 'warning', icon: '📳' },
  bk2106_pattern_supported: { label: 'BK2106 패턴 지지', description: '손목/손바닥 압박 부담 양상이 BK2106과 잘 맞습니다.', tone: 'positive', icon: '🧠' },
  bk2113_pattern_supported: { label: 'BK2113 패턴 지지', description: '반복, 힘, 진동 노출 조합이 BK2113과 잘 맞습니다.', tone: 'positive', icon: '✋' },
  bk2113_combined_exposure_present: { label: 'BK2113 복합 노출', description: '반복, 힘, 진동 중 두 가지 이상이 함께 확인됩니다.', tone: 'info', icon: '🧩' },
  temporal_fit_high: { label: '시간적 선후관계 지지', description: '작업 변화와 증상 변화의 시간 흐름이 비교적 잘 맞습니다.', tone: 'info', icon: '🕰️' },
  temporal_fit_unclear: { label: '시간적 선후관계 불분명', description: '증상과 작업 변화의 시간 흐름이 선명하지 않습니다.', tone: 'neutral', icon: '❔' },
};

function getBranchRequiredFields(entry: WristDiagnosisEntry = {}): string[] {
  switch (entry.selectedBkType) {
    case 'BK2113':
      return WRIST_BRANCH_FIELDS.BK2113 || [];
    case 'BK2101':
      return WRIST_BRANCH_FIELDS.BK2101 || [];
    case 'BK2103': {
      const fields = ['vibration_exposure', 'bk2103_tool_pressing'];
      if (entry.vibration_exposure === 'present') {
        fields.push('bk2103_vibration_tool_type', 'bk2103_daily_vibration_hours');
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

function getBk2101BranchNarrative(entry: WristDiagnosisEntry = {}): string {
  return [
    `주기 ${entry.bk2101_cycle_seconds || '-'}초`,
    `시간당 ${getBk2101RepetitionPerHour(entry) || '-'}회`,
    `단조 반복 ${labelValue(entry.bk2101_monotony, YES_NO_LABELS)}`,
    `강제 배굴 ${labelValue(entry.bk2101_forced_dorsal_extension, YES_NO_LABELS)}`,
    `회내/회외 ${labelValue(entry.bk2101_prosupination, YES_NO_LABELS)}`,
  ].join(', ');
}

function getBranchNarrative(selectedBkType: string | undefined, entry: WristDiagnosisEntry): string {
  switch (selectedBkType) {
    case 'BK2113':
      return [
        `반복 손목 굴신 ${labelValue(entry.bk2113_repetitive_wrist_motion, YES_NO_LABELS)}`,
        `힘 사용 ${labelValue(entry.force_level, LOAD_LEVEL_LABELS)}`,
        `진동 노출 ${labelValue(entry.vibration_exposure, LOAD_LEVEL_LABELS)}`,
      ].join(', ');
    case 'BK2101':
      return getBk2101BranchNarrative(entry);
    case 'BK2106':
      return [
        `직접 압박 ${labelValue(entry.direct_pressure_level, LOAD_LEVEL_LABELS)}`,
        `압박 원인 ${formatList(entry.bk2106_pressure_source, PRESSURE_SOURCE_LABELS)}`,
        `정적 자세 유지 ${labelValue(entry.static_holding_level, LOAD_LEVEL_LABELS)}`,
      ].join(', ');
    case 'BK2103':
      return [
        `진동 공구 ${formatList(entry.bk2103_vibration_tool_type, VIBRATION_TOOL_LABELS)}`,
        `1일 사용 ${entry.bk2103_daily_vibration_hours || '-'}시간`,
        `공구 압박/강한 파지 ${labelValue(entry.bk2103_tool_pressing, YES_NO_LABELS)}`,
      ].join(', ');
    default:
      return '질환별 분기 미입력';
  }
}

// 공통 플래그를 다 매긴 뒤 붙는 BK 분기 플래그(원래 computeDiagnosisFlags 끝의 switch 그대로).
function applyBranchFlags(entry: WristDiagnosisEntry, flags: Record<string, boolean>, repetitionPerHour: number): void {
  const exposureTypes = entry.exposure_types || [];
  switch (entry.selectedBkType) {
    case 'BK2113': {
      const repetitionPresent = exposureTypes.includes('repetition');
      const strongForce = ['moderate', 'high'].includes(String(entry.force_level));
      const vibrationPresent = entry.vibration_exposure === 'present';
      const repetitiveWristMotion = entry.bk2113_repetitive_wrist_motion === 'yes' || repetitionPresent;
      if (repetitiveWristMotion && (strongForce || vibrationPresent)) {
        flags.bk2113_pattern_supported = true;
      }
      if ([repetitionPresent, strongForce, vibrationPresent].filter(Boolean).length >= 2) {
        flags.bk2113_combined_exposure_present = true;
      }
      break;
    }
    case 'BK2101':
      if (repetitionPerHour >= 10000) {
        flags.bk2101_high_freq_example = true;
      }
      if (
        exposureTypes.includes('repetition') &&
        (['moderate', 'high'].includes(String(entry.force_level)) ||
          entry.awkward_posture_level === 'frequent' ||
          entry.static_holding_level === 'frequent' ||
          entry.bk2101_forced_dorsal_extension === 'yes' ||
          entry.bk2101_prosupination === 'yes')
      ) {
        flags.bk2101_pattern_supported = true;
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
  diagnosis: WristDiagnosis;
  entry: WristDiagnosisEntry;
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

export interface WristCalcResult {
  age: number;
  bmi: string | number;
  temporalSequence: WristTemporalSequence;
  temporalFlags: Record<string, boolean>;
  temporalFlagItems: FlagItem[];
  missingCommonFields: string[];
  jobSummaries: JobSummary[];
  diagnosisSummaries: DiagnosisSummary[];
  anyFlagged: boolean;
  /** 직력이 있으나 전부 "신체부담평가 미포함" — 소비처는 평가 결론을 만들지 않는다. */
  noEvaluableJobs: boolean;
}

const wristDerived = createUpperLimbDerived<WristDiagnosisEntry, WristDiagnosis, WristJobLike, WristTemporalSequence, WristModuleShape>({
  normalize: (moduleData, jobs, diagnoses, activeModules) => {
    const normalized = normalizeWristModuleData(moduleData, jobs, diagnoses, activeModules);
    return { moduleData: normalized.moduleData, diagnoses: normalized.wristDiagnoses };
  },
  createTemporalSequence: createWristTemporalSequence,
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
  fallbackFlagIcon: '❔',
  patternFlags: ['bk2101_pattern_supported', 'bk2103_pattern_supported', 'bk2106_pattern_supported', 'bk2113_pattern_supported'],
  // 손목은 getWristBurdenGrade가 임계값을 바꿔 받을 수 있다 — 이것은 기본값.
  burdenThresholds: DEFAULT_BURDEN_THRESHOLDS,
  regionWord: '손목/손',
  awkwardPostureWord: '부자연스러운 자세',
  noLinkNarrativeLines: (linkLabel) => [
    `해부학적 연결성 ${linkLabel}`,
    '직접 연결되는 핵심 작업이 확인되지 않아 추가 노출 평가는 제한적입니다.',
  ],
  narrativeShareWord: '근무시간 비중',
  narrativeExposureHead: '공통 노출',
  narrativeDetailHead: '질환별 노출 항목',
  branchRequiredFields: getBranchRequiredFields,
  applyBranchFlags,
  // 손목은 BK2101 서술도 getBranchNarrative가 getBk2101BranchNarrative에 맡긴다.
  detailNarrative: (entry) => getBranchNarrative(entry.selectedBkType, entry),
});

export function getBk2101RepetitionPerHour(entry: WristDiagnosisEntry = {}): number {
  return wristDerived.getBk2101RepetitionPerHour(entry);
}

export function computeTemporalFlags(temporalSequence: WristTemporalSequence = {}): Record<string, boolean> {
  return wristDerived.computeTemporalFlags(temporalSequence);
}

export function computeDiagnosisFlags(
  entry: WristDiagnosisEntry = {},
  temporalSequence: WristTemporalSequence = {},
): Record<string, boolean> {
  return wristDerived.computeDiagnosisFlags(entry, temporalSequence);
}

export function getWristBurdenGrade(
  riskFactorCount = 0,
  flags: Record<string, boolean> = {},
  thresholds: WristBurdenThresholds = DEFAULT_BURDEN_THRESHOLDS,
): string {
  return wristDerived.getBurdenGrade(riskFactorCount, flags, thresholds);
}

export function formatCommonExposureTypeText(entry: WristDiagnosisEntry = {}): string {
  return wristDerived.formatCommonExposureTypeText(entry);
}

export function generateNarrative({ entry, temporalSequence: _temporalSequence }: { entry: WristDiagnosisEntry; temporalSequence?: WristTemporalSequence }): string {
  return wristDerived.generateNarrative({ entry, temporalSequence: _temporalSequence });
}

// 전체 계산 — 원본과 동일 로직. `patientData.module`은 원본 syncWristModuleData 대신
// normalizeWristModuleData(legacyNormalize.ts, 이 패키지 전용 독립 구현)로 정규화한다.
export function computeWristCalc(patientData: {
  shared?: Record<string, unknown> & { jobs?: WristJobLike[]; diagnoses?: WristDiagnosis[]; birthDate?: unknown; injuryDate?: unknown; height?: unknown; weight?: unknown };
  module?: WristModuleShape;
  activeModules?: string[];
}): WristCalcResult {
  return wristDerived.computeCalc(patientData);
}

/** 종합소견 완료 여부 판정 — 원본과 동일 로직. CompletionContext로 파라미터 타입 통일. */
export function isWristAssessmentComplete(ctx: CompletionContext): boolean {
  return wristDerived.isAssessmentComplete(ctx);
}

// ── BK 유형별 그룹화 helper ──

export interface BkDiagnosisGroup {
  bkType: string;
  isGrouped: boolean;
  items: Array<{ diagnosis: WristDiagnosis; entry: WristDiagnosisEntry | null }>;
}

export function groupDiagnosesByBkType(diagnoses: WristDiagnosis[], jobEvaluation: { diagnosisEntries?: WristDiagnosisEntry[] }): BkDiagnosisGroup[] {
  return wristDerived.groupDiagnosesByBkType(diagnoses, jobEvaluation);
}

export interface BkSummaryGroup {
  bkType: string;
  isGrouped: boolean;
  summaries: DiagnosisSummary[];
}

export function groupSummariesByBkType(diagnosisSummaries: DiagnosisSummary[] = []): BkSummaryGroup[] {
  return wristDerived.groupSummariesByBkType(diagnosisSummaries);
}

export function pickRepresentativeEntry(items: Array<{ entry: WristDiagnosisEntry | null }>): WristDiagnosisEntry {
  return wristDerived.pickRepresentativeEntry(items);
}

export function mergeBkGroupSummaries(summaries: DiagnosisSummary[]): DiagnosisSummary {
  return wristDerived.mergeBkGroupSummaries(summaries);
}
