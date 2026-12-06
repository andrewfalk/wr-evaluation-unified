// src/modules/wrist/utils/data.js::syncWristModuleData(252-349)의 결정적 부분만 독립적으로
// 새로 옮겨 적은 것(§1-3, elbow와 동일 패턴) — 레거시 엔트리 매핑(buildLegacyEntryMap),
// 신규 엔트리 생성(normalizeDiagnosisEntry), BK유형 자동추론(inferWristBkTypeFromDiagnosis),
// BK군 대표값 자동복사(scoreDiagnosisEntry 기반 donor 선택). `_pendingPreset` 주입과
// `changed` 플래그는 UI 전용 쓰기 트리거라 여기 없다(src/의 원본 syncWristModuleData는
// 그대로 잔류).
//
// 원본 syncWristModuleData는 pendingPreset 적용이 BK 대표값 복사 로직과 같은 루프에
// 인터리브되어 있어 리팩터링(공용 함수 추출) 시 순서를 바꾸면 회귀 위험이 있다 — 그래서
// 코드를 공유하는 대신 이 파일을 원본과 별개로 새로 작성했다. golden characterization
// 테스트(derived.test.ts)가 두 구현의 실제 출력이 일치함을 고정한다.
//
// elbow 이관(2026-09-05) 리뷰에서 잡힌 함정 — jobEvaluations/diagnosisEntries 배열
// 원소가 plain object가 아니거나 exposure_types가 배열이 아니면 예외가 난다 — 을
// 처음부터 반영한다(isPlainObject 필터 + Array.isArray 가드).

import type { DiagnosisLike } from '../../diagnosisMapping';
import { resolveDiagnosisModule } from '../../diagnosisMapping';
import { createUpperLimbNormalizer, createUpperLimbTemporalSequence } from '../upperLimb/legacyNormalize';
import { EXPOSURE_TYPE_OPTIONS } from './constants';

export interface WristDiagnosisEntry {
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
  bk2113_repetitive_wrist_motion?: string;
  bk2101_cycle_seconds?: string | number;
  bk2101_repetition_per_hour?: string | number;
  bk2101_monotony?: string;
  bk2101_forced_dorsal_extension?: string;
  bk2101_prosupination?: string;
  bk2106_pressure_source?: string[];
  bk2103_vibration_tool_type?: string[];
  bk2103_daily_vibration_hours?: string | number;
  bk2103_tool_pressing?: string;
  bk2103_frequent_high_force_grip?: string;
  // normalizeDiagnosisEntry가 다중선택 필드 보정 중 발견한 손상(비배열·null 등) 필드명
  // 목록 — analytics 전용 마커, UI/저장 데이터 모델에는 없는 값이다(§Slice 8c 리뷰 지적).
  _corruptedArrayFields?: string[];
  [key: string]: unknown;
}

export interface WristJobEvaluation {
  sharedJobId?: string;
  diagnosisEntries?: WristDiagnosisEntry[];
  [key: string]: unknown;
}

export interface WristTemporalSequence {
  recent_task_change?: string;
  task_change_date?: string;
  symptom_onset_interval?: string;
  improves_with_rest?: string;
  [key: string]: unknown;
}

export interface WristModuleShape {
  returnConsiderations?: string;
  temporalSequence?: WristTemporalSequence;
  temporalRelation?: WristTemporalSequence; // legacy alias
  jobEvaluations?: WristJobEvaluation[];
  // legacy(구형식): job별이 아니라 진단별로 flat하게 저장되던 시절의 잔재
  diagnosisEvaluations?: Array<WristDiagnosisEntry & { linkedJobId?: string }>;
  [key: string]: unknown;
}

export interface WristDiagnosis extends DiagnosisLike {
  id?: string;
  side?: string;
  confirmedRight?: string;
  confirmedLeft?: string;
  assessmentRight?: string;
  assessmentLeft?: string;
  reasonRight?: unknown[];
  reasonLeft?: unknown[];
}

export interface WristJobLike {
  id?: string;
  jobName?: string;
  [key: string]: unknown;
}

export function createWristTemporalSequence(): WristTemporalSequence {
  return createUpperLimbTemporalSequence();
}

export function inferWristBkTypeFromDiagnosis(diagnosis: WristDiagnosis = {}): string {
  const code = String(diagnosis.code || '').trim().toUpperCase();
  const name = String(diagnosis.name || '').trim();

  if (code === 'G56.0' || /수근관|carpal tunnel|cts/i.test(name)) return 'BK2113';

  if (code === 'M65.3' || code === 'M65.4') return 'BK2101';
  if (/방아쇠|trigger finger|trigger thumb|드퀘르벵|de quervain|건초염|tenosynovitis|tendovaginitis/i.test(name)) {
    return 'BK2101';
  }

  if (
    /kienb[oö]ck|월상골|손목.*관절|wrist arthrosis|wrist arthropathy|손가락.*관절|finger arthrosis|finger arthropathy|hand arthropathy|손가락.*관절염|수지.*관절염|수부.*관절염|finger arthritis|hand arthritis|DIP arthritis|PIP arthritis/i.test(
      name,
    )
  ) {
    return 'BK2103';
  }

  if (/guyon|기용관|ulnar neuropathy at wrist|손목.*척골신경/i.test(name)) return 'BK2106';
  if (code === 'G56.2' && /손목|기용관|guyon|wrist/i.test(name)) return 'BK2106';

  return '';
}

export function createWristDiagnosisEntry(diagnosis: WristDiagnosis = {}): WristDiagnosisEntry {
  const inferredBkType = inferWristBkTypeFromDiagnosis(diagnosis);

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
    bk2113_repetitive_wrist_motion: '',
    bk2101_cycle_seconds: '',
    bk2101_repetition_per_hour: '',
    bk2101_monotony: '',
    bk2101_forced_dorsal_extension: '',
    bk2101_prosupination: '',
    bk2106_pressure_source: [],
    bk2103_vibration_tool_type: [],
    bk2103_daily_vibration_hours: '',
    bk2103_tool_pressing: '',
    bk2103_frequent_high_force_grip: '',
  };
}

// 원본과 동일 — resolveDiagnosisModule이 결정하지 못하면(코드/이름 매핑 없음, moduleId
// 미지정) BK유형 자동추론 성공 여부로 wrist 소속을 판단한다(elbow보다 한 단계 더 있음).
export function isWristDiagnosis(diag: WristDiagnosis, activeModules: string[] = []): boolean {
  const resolved = resolveDiagnosisModule(diag, activeModules);
  if (resolved?.moduleId === 'wrist') return true;
  if (diag?.moduleId === '__none__' || resolved) return false;
  return Boolean(inferWristBkTypeFromDiagnosis(diag));
}

// 정규화 본체(레거시 엔트리 매핑 · 엔트리 정규화 · BK군 대표값 자동 복사)는 팔꿈치와 같은 한 벌
// (../upperLimb/legacyNormalize.ts, REFACTORING_ROADMAP Phase 4 P4-19) — 여기는 손목의 값만 넘긴다.
const normalizeWrist = createUpperLimbNormalizer<
  WristDiagnosisEntry,
  WristDiagnosis,
  WristJobLike,
  WristTemporalSequence,
  WristJobEvaluation
>({
  createDiagnosisEntry: createWristDiagnosisEntry,
  inferBkType: inferWristBkTypeFromDiagnosis,
  isDiagnosis: isWristDiagnosis,
  exposureTypeOptions: EXPOSURE_TYPE_OPTIONS,
  // 배열이어야 하는 BK 다중선택 필드 — 순서가 손상 표식(_corruptedArrayFields)의 순서가 된다(손목 2필드 — bk2105_pressure_source는 보정하지 않는다).
  arrayOnlyFields: ['bk2103_vibration_tool_type', 'bk2106_pressure_source'],
  // bk2103_tool_pressing이 비었을 때 'yes'로 채우는 근거(손목은 근거 필드 1개).
  toolPressingSources: ['bk2103_frequent_high_force_grip'],
});

export interface NormalizedWristModuleData {
  wristDiagnoses: WristDiagnosis[];
  moduleData: {
    returnConsiderations: string;
    temporalSequence: WristTemporalSequence;
    jobEvaluations: WristJobEvaluation[];
  };
}

// 원본 syncWristModuleData와 동일한 정규화(대표값 자동복사 포함) — `_pendingPreset` 주입과
// `changed` 플래그(UI 쓰기 트리거)만 제외한다. 이 둘은 계산 결과에 영향을 주지 않는다
// (`_pendingPreset`은 기존 entry가 없을 때만 적용되는데, extractor가 보는 저장된 patient
// 데이터는 항상 클라이언트가 이미 한 번 sync를 거친 뒤의 상태라 이 시점엔 존재하지 않는다).
export function normalizeWristModuleData(
  moduleData: WristModuleShape = {},
  jobs: WristJobLike[] = [],
  diagnoses: WristDiagnosis[] = [],
  activeModules: string[] = [],
): NormalizedWristModuleData {
  const normalized = normalizeWrist(moduleData, jobs, diagnoses, activeModules);
  return {
    wristDiagnoses: normalized.diagnoses,
    moduleData: normalized.moduleData,
  };
}
