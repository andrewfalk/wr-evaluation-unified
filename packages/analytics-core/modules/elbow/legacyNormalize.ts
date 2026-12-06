// src/modules/elbow/utils/data.js::syncElbowModuleData(266-362)의 결정적 부분만 독립적으로
// 새로 옮겨 적은 것(§1-3) — 레거시 엔트리 매핑(buildLegacyEntryMap), 신규 엔트리 생성
// (normalizeDiagnosisEntry), BK유형 자동추론(inferElbowBkTypeFromDiagnosis), BK군 대표값
// 자동복사(scoreDiagnosisEntry 기반 donor 선택). `_pendingPreset` 주입과 `changed` 플래그는
// UI 전용 쓰기 트리거라 여기 없다(src/의 원본 syncElbowModuleData는 그대로 잔류).
//
// 원본 syncElbowModuleData는 pendingPreset 적용이 BK 대표값 복사 로직과 같은 루프에
// 인터리브되어 있어 리팩터링(공용 함수 추출) 시 순서를 바꾸면 회귀 위험이 있다 — 그래서
// 코드를 공유하는 대신 이 파일을 원본과 별개로 새로 작성했다. golden characterization
// 테스트(derived.test.ts)가 두 구현의 실제 출력이 일치함을 고정한다.

import type { DiagnosisLike } from '../../diagnosisMapping';
import { resolveDiagnosisModule } from '../../diagnosisMapping';
import { createUpperLimbNormalizer, createUpperLimbTemporalSequence } from '../upperLimb/legacyNormalize';
import { EXPOSURE_TYPE_OPTIONS } from './constants';

export interface ElbowDiagnosisEntry {
  diagnosisId?: string;
  selectedBkType?: string;
  bkSelectionMode?: string;
  bkAutoSyncedFrom?: string;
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
  bk2101_monotony?: string;
  bk2101_forced_dorsal_extension?: string;
  bk2101_prosupination?: string;
  bk2105_elbow_leaning?: string;
  bk2105_repeated_friction_impact?: string;
  bk2105_pressure_source?: string[];
  bk2106_repeated_mechanical_exposure?: string;
  bk2106_noncorrectable_posture?: string;
  bk2106_prolonged_joint_position?: string;
  bk2106_pressure_source?: string[];
  bk2103_vibration_tool_type?: string[];
  bk2103_daily_vibration_hours?: string | number;
  bk2103_handheld_or_guided?: string;
  bk2103_tool_pressing?: string;
  bk2103_frequent_high_force_grip?: string;
  // normalizeDiagnosisEntry가 다중선택 필드 보정 중 발견한 손상(비배열·null 등) 필드명
  // 목록 — analytics 전용 마커, UI/저장 데이터 모델에는 없는 값이다(§Slice 8c 리뷰 지적).
  _corruptedArrayFields?: string[];
  [key: string]: unknown;
}

export interface ElbowJobEvaluation {
  sharedJobId?: string;
  diagnosisEntries?: ElbowDiagnosisEntry[];
  [key: string]: unknown;
}

export interface ElbowTemporalSequence {
  recent_task_change?: string;
  task_change_date?: string;
  symptom_onset_interval?: string;
  improves_with_rest?: string;
  [key: string]: unknown;
}

export interface ElbowModuleShape {
  returnConsiderations?: string;
  temporalSequence?: ElbowTemporalSequence;
  temporalRelation?: ElbowTemporalSequence; // legacy alias
  jobEvaluations?: ElbowJobEvaluation[];
  // legacy(구형식): job별이 아니라 진단별로 flat하게 저장되던 시절의 잔재
  diagnosisEvaluations?: Array<ElbowDiagnosisEntry & { linkedJobId?: string }>;
  [key: string]: unknown;
}

export interface ElbowDiagnosis extends DiagnosisLike {
  id?: string;
  side?: string;
  confirmedRight?: string;
  confirmedLeft?: string;
  assessmentRight?: string;
  assessmentLeft?: string;
  reasonRight?: unknown[];
  reasonLeft?: unknown[];
}

export interface ElbowJobLike {
  id?: string;
  jobName?: string;
  [key: string]: unknown;
}

export function createElbowTemporalSequence(): ElbowTemporalSequence {
  return createUpperLimbTemporalSequence();
}

export function inferElbowBkTypeFromDiagnosis(diagnosis: ElbowDiagnosis = {}): string {
  const code = String(diagnosis.code || '').trim().toUpperCase();
  const name = String(diagnosis.name || '').trim();

  if (/^M77\.0/.test(code) || /^M77\.1/.test(code)) return 'BK2101';
  if (/^T75\.2/.test(code)) return 'BK2103';

  if (/점액낭염/.test(name)) return 'BK2105';
  if (/주관증후군|척골신경|압박성\s*단신경병증|단신경병증/.test(name)) return 'BK2106';
  if (/진동성\s*팔꿈치\s*관절병증|팔꿈치\s*골관절염|박리성\s*골연골염/.test(name)) return 'BK2103';
  if (/외측\s*상과염|내측\s*상과염|상과염|테니스\s*엘보|골프\s*엘보|부착부\s*건병증|삽입건병증/.test(name)) return 'BK2101';

  return '';
}

export function createElbowDiagnosisEntry(diagnosis: ElbowDiagnosis = {}): ElbowDiagnosisEntry {
  const inferredBkType = inferElbowBkTypeFromDiagnosis(diagnosis);

  return {
    diagnosisId: diagnosis.id || '',
    selectedBkType: inferredBkType,
    bkSelectionMode: 'auto',
    main_task_name: '',
    direct_anatomic_link: '',
    exposure_types: [],
    repetition_level: '',
    daily_exposure_hours: '',
    shift_share_percent: '',
    days_per_week: '',
    work_pattern: '',
    rest_distribution: '',
    force_level: '',
    awkward_posture_level: '',
    static_holding_level: '',
    direct_pressure_level: '',
    vibration_exposure: '',
    bk2101_cycle_seconds: '',
    bk2101_repetition_per_hour: '',
    bk2101_monotony: '',
    bk2101_forced_dorsal_extension: '',
    bk2101_prosupination: '',
    bk2105_elbow_leaning: '',
    bk2105_repeated_friction_impact: '',
    bk2105_pressure_source: [],
    bk2106_repeated_mechanical_exposure: '',
    bk2106_noncorrectable_posture: '',
    bk2106_prolonged_joint_position: '',
    bk2106_pressure_source: [],
    bk2103_vibration_tool_type: [],
    bk2103_daily_vibration_hours: '',
    bk2103_handheld_or_guided: '',
    bk2103_tool_pressing: '',
    bk2103_frequent_high_force_grip: '',
  };
}

export function isElbowDiagnosis(diag: ElbowDiagnosis, activeModules: string[] = []): boolean {
  return resolveDiagnosisModule(diag, activeModules)?.moduleId === 'elbow';
}

// 정규화 본체(레거시 엔트리 매핑 · 엔트리 정규화 · BK군 대표값 자동 복사)는 손목과 같은 한 벌
// (../upperLimb/legacyNormalize.ts, REFACTORING_ROADMAP Phase 4 P4-19) — 여기는 팔꿈치의 값만 넘긴다.
const normalizeElbow = createUpperLimbNormalizer<
  ElbowDiagnosisEntry,
  ElbowDiagnosis,
  ElbowJobLike,
  ElbowTemporalSequence,
  ElbowJobEvaluation
>({
  createDiagnosisEntry: createElbowDiagnosisEntry,
  inferBkType: inferElbowBkTypeFromDiagnosis,
  isDiagnosis: isElbowDiagnosis,
  exposureTypeOptions: EXPOSURE_TYPE_OPTIONS,
  // 배열이어야 하는 BK 다중선택 필드 — 순서가 손상 표식(_corruptedArrayFields)의 순서가 된다(팔꿈치 3필드).
  arrayOnlyFields: ['bk2105_pressure_source', 'bk2106_pressure_source', 'bk2103_vibration_tool_type'],
  // bk2103_tool_pressing이 비었을 때 'yes'로 채우는 근거(팔꿈치는 근거 필드 3개).
  toolPressingSources: ['bk2103_frequent_high_force_grip', 'bk2106_tool_pressing', 'bk2106_frequent_high_force_grip'],
});

export interface NormalizedElbowModuleData {
  elbowDiagnoses: ElbowDiagnosis[];
  moduleData: {
    returnConsiderations: string;
    temporalSequence: ElbowTemporalSequence;
    jobEvaluations: ElbowJobEvaluation[];
  };
}

// 원본 syncElbowModuleData와 동일한 정규화(대표값 자동복사 포함) — `_pendingPreset` 주입과
// `changed` 플래그(UI 쓰기 트리거)만 제외한다. 이 둘은 계산 결과에 영향을 주지 않는다
// (`_pendingPreset`은 기존 entry가 없을 때만 적용되는데, extractor가 보는 저장된 patient
// 데이터는 항상 클라이언트가 이미 한 번 sync를 거친 뒤의 상태라 이 시점엔 존재하지 않는다).
export function normalizeElbowModuleData(
  moduleData: ElbowModuleShape = {},
  jobs: ElbowJobLike[] = [],
  diagnoses: ElbowDiagnosis[] = [],
  activeModules: string[] = [],
): NormalizedElbowModuleData {
  const normalized = normalizeElbow(moduleData, jobs, diagnoses, activeModules);
  return {
    elbowDiagnoses: normalized.diagnoses,
    moduleData: normalized.moduleData,
  };
}
