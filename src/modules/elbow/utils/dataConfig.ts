// 팔꿈치 모듈 데이터의 고유 값(P2-69b) — 엔트리 필드와 순서·상병 판정·공구 압박 보정 근거를 지금 값 그대로 적고
// (규칙으로 생성하지 않는다), 상수 표·분기 필드·BK 추론은 analytics-core에서 다시 내보낸다(P4-21). 팩토리·sync는 공용(_shared/upperLimb/dataFactories)이고,
// utils/data.ts가 이 값으로 공용 코드를 묶어 옛 이름 그대로 내보낸다. 두 모듈 config의 키 집합은 테스트가 같음을 지킨다.
import { resolveDiagnosisModule } from '../../../core/utils/diagnosisMapping';
import type { UpperLimbDataConfig, UpperLimbDiagnosisLike, UpperLimbEntryFieldKind } from '../../_shared/upperLimb/dataFactories';
import { ELBOW_BRANCH_FIELDS, EXPOSURE_TYPE_OPTIONS, inferElbowBkTypeFromDiagnosis } from '@wr/analytics-core/modules/elbow/index';

// 옵션 표 · 분기 필드 · BK 추론은 analytics-core의 같은 값을 같은 이름으로 다시 내보낸다(P4-21 — 예전엔 여기 따로 적은 거울이었다).
// 값과 순회 순서(화면의 선택지 순서)는 _shared/upperLimb/__tests__/dataConfig.coreMirror.test.ts가 독립 기대값으로 고정한다.
export {
  BK_TYPE_OPTIONS,
  BK_TYPE_LABELS,
  EXPOSURE_TYPE_OPTIONS,
  EXPOSURE_TYPE_LABELS,
  PRESSURE_SOURCE_OPTIONS,
  PRESSURE_SOURCE_LABELS,
  VIBRATION_TOOL_OPTIONS,
  VIBRATION_TOOL_LABELS,
  ELBOW_BRANCH_FIELDS,
  inferElbowBkTypeFromDiagnosis,
} from '@wr/analytics-core/modules/elbow/index';

/** 엔트리 필드(diagnosisId·selectedBkType·bkSelectionMode 다음)와 순서 — 옛 createElbowDiagnosisEntry의 순서 그대로. */
const ELBOW_ENTRY_FIELDS: ReadonlyArray<readonly [string, UpperLimbEntryFieldKind]> = [
  ['main_task_name', 'text'],
  ['direct_anatomic_link', 'text'],
  ['exposure_types', 'list'],
  ['repetition_level', 'text'],
  ['daily_exposure_hours', 'text'],
  ['shift_share_percent', 'text'],
  ['days_per_week', 'text'],
  ['work_pattern', 'text'],
  ['rest_distribution', 'text'],
  ['force_level', 'text'],
  ['awkward_posture_level', 'text'],
  ['static_holding_level', 'text'],
  ['direct_pressure_level', 'text'],
  ['vibration_exposure', 'text'],
  ['bk2101_cycle_seconds', 'text'],
  ['bk2101_repetition_per_hour', 'text'],
  ['bk2101_monotony', 'text'],
  ['bk2101_forced_dorsal_extension', 'text'],
  ['bk2101_prosupination', 'text'],
  ['bk2105_elbow_leaning', 'text'],
  ['bk2105_repeated_friction_impact', 'text'],
  ['bk2105_pressure_source', 'list'],
  ['bk2106_repeated_mechanical_exposure', 'text'],
  ['bk2106_noncorrectable_posture', 'text'],
  ['bk2106_prolonged_joint_position', 'text'],
  ['bk2106_pressure_source', 'list'],
  ['bk2103_vibration_tool_type', 'list'],
  ['bk2103_daily_vibration_hours', 'text'],
  ['bk2103_handheld_or_guided', 'text'],
  ['bk2103_tool_pressing', 'text'],
  ['bk2103_frequent_high_force_grip', 'text'],
];

/** bk2103_tool_pressing이 비었을 때 'yes'로 채우는 근거 필드. */
const ELBOW_TOOL_PRESSING_SOURCES = ['bk2103_frequent_high_force_grip', 'bk2106_tool_pressing', 'bk2106_frequent_high_force_grip'];

export function isElbowDiagnosis(diag: UpperLimbDiagnosisLike, activeModules: string[] = []): boolean {
  return resolveDiagnosisModule(diag, activeModules)?.moduleId === 'elbow';
}

/** 공용 데이터 팩토리(_shared/upperLimb/dataFactories)에 넘기는 이 모듈의 값. */
export const elbowDataConfig = {
  entryFields: ELBOW_ENTRY_FIELDS,
  branchFields: ELBOW_BRANCH_FIELDS,
  exposureTypeOptions: EXPOSURE_TYPE_OPTIONS,
  inferBkType: inferElbowBkTypeFromDiagnosis,
  isDiagnosis: isElbowDiagnosis,
  toolPressingSources: ELBOW_TOOL_PRESSING_SOURCES,
  diagnosesKey: 'elbowDiagnoses',
} satisfies UpperLimbDataConfig<'elbowDiagnoses'>;
