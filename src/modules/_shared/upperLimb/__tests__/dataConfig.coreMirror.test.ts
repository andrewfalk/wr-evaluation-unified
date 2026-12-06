// 팔꿈치·손목 클라이언트 상수(utils/dataConfig.ts)가 analytics-core의 같은 이름 값과 같은지(P4-21).
// 클라이언트의 옵션 표·분기 필드·BK 추론은 core 엔트리(@wr/analytics-core/modules/{elbow,wrist}/index)를 다시 내보낸다.
// 화면의 선택지 순서가 이 표들의 순회 순서에서 나오므로, 값과 순서를 이 파일 안의 독립된 기대값으로도 고정한다
// (core 쪽 표가 바뀌면 클라이언트도 함께 바뀌므로, core와의 비교만으로는 순서 변화를 못 잡는다).
import { describe, expect, it } from 'vitest';
import * as elbowCore from '@wr/analytics-core/modules/elbow/index';
import * as wristCore from '@wr/analytics-core/modules/wrist/index';
import * as elbowClient from '../../../elbow/utils/dataConfig';
import * as wristClient from '../../../wrist/utils/dataConfig';

type Pair = readonly [string, string];

interface ExpectedTables {
  bkTypeOptions: Pair[];
  exposureTypeOptions: Pair[];
  pressureSourceOptions: Pair[];
  vibrationToolOptions: Pair[];
  branchFields: Array<readonly [string, string[]]>;
}

const ELBOW_EXPECTED: ExpectedTables = {
  bkTypeOptions: [
    ['', '선택'],
    ['BK2101', 'BK2101 상과병변/부착부 건병증'],
    ['BK2103', 'BK2103 팔꿈치 골관절염/박리성 골연골염'],
    ['BK2105', 'BK2105 팔꿈치 점액낭염'],
    ['BK2106', 'BK2106 주관증후군/척골신경병변'],
  ],
  exposureTypeOptions: [
    ['repetition', '반복 동작'],
    ['force', '힘 사용'],
    ['awkward_posture', '비중립 자세'],
  ],
  pressureSourceOptions: [
    ['hard_surface', '딱딱한 표면'],
    ['tool_edge', '공구 모서리'],
    ['ground_contact', '바닥 접촉'],
    ['carrying_contact', '운반 접촉'],
    ['other', '기타'],
  ],
  vibrationToolOptions: [
    ['grinder', '그라인더'],
    ['jackhammer', '착암기'],
    ['demolition_hammer', '파쇄 해머'],
    ['chipping_hammer', '치핑 해머'],
    ['tamping_machine', '탬핑 머신'],
    ['rotary_hammer', '로터리 해머'],
    ['compactor', '컴팩터'],
    ['reciprocating_saw', '왕복톱'],
    ['rivet_hammer', '리벳 해머'],
    ['rust_hammer', '러스트 해머'],
    ['powder_actuated_tool', '화약식 공구'],
    ['forging_hammer', '단조 해머'],
    ['other', '기타'],
  ],
  branchFields: [
    ['BK2101', ['bk2101_cycle_seconds', 'bk2101_monotony', 'static_holding_level', 'bk2101_forced_dorsal_extension', 'bk2101_prosupination']],
    ['BK2105', ['bk2105_elbow_leaning', 'direct_pressure_level', 'bk2105_pressure_source']],
    ['BK2106', ['static_holding_level', 'direct_pressure_level', 'bk2106_pressure_source']],
    ['BK2103', ['vibration_exposure', 'bk2103_vibration_tool_type', 'bk2103_daily_vibration_hours', 'bk2103_tool_pressing']],
  ],
};

const WRIST_EXPECTED: ExpectedTables = {
  bkTypeOptions: [
    ['', '선택'],
    ['BK2113', 'BK2113 수근관증후군'],
    ['BK2101', 'BK2101 건초염/드퀘르벵/방아쇠수지'],
    ['BK2103', 'BK2103 손목/손가락 관절병증'],
    ['BK2106', 'BK2106 Guyon canal 압박성 신경병증'],
  ],
  exposureTypeOptions: [
    ['repetition', '반복 동작'],
    ['force', '힘 사용'],
    ['awkward_posture', '부자연스러운 자세'],
  ],
  pressureSourceOptions: [
    ['hard_surface', '딱딱한 표면'],
    ['tool_edge', '공구 모서리'],
    ['palm_contact', '손바닥 접촉'],
    ['carrying_contact', '운반물 접촉'],
    ['other', '기타'],
  ],
  vibrationToolOptions: [
    ['grinder', '그라인더'],
    ['impact_wrench', '임팩트 렌치'],
    ['hammer_drill', '해머 드릴'],
    ['jackhammer', '착암기'],
    ['polisher', '폴리셔'],
    ['sander', '샌더'],
    ['other', '기타'],
  ],
  branchFields: [
    ['BK2113', ['bk2113_repetitive_wrist_motion']],
    ['BK2101', ['bk2101_cycle_seconds', 'bk2101_monotony', 'static_holding_level', 'bk2101_forced_dorsal_extension', 'bk2101_prosupination']],
    ['BK2103', ['vibration_exposure', 'bk2103_vibration_tool_type', 'bk2103_daily_vibration_hours', 'bk2103_tool_pressing']],
    ['BK2106', ['static_holding_level', 'direct_pressure_level', 'bk2106_pressure_source']],
  ],
};

interface ModuleTables {
  BK_TYPE_OPTIONS: Array<{ value: string; label: string }>;
  BK_TYPE_LABELS: Record<string, string>;
  EXPOSURE_TYPE_OPTIONS: Array<{ value: string; label: string }>;
  EXPOSURE_TYPE_LABELS: Record<string, string>;
  PRESSURE_SOURCE_OPTIONS: Array<{ value: string; label: string }>;
  PRESSURE_SOURCE_LABELS: Record<string, string>;
  VIBRATION_TOOL_OPTIONS: Array<{ value: string; label: string }>;
  VIBRATION_TOOL_LABELS: Record<string, string>;
  branchFields: Record<string, string[]>;
  inferBkType: (diagnosis?: { code?: string; name?: string }) => string;
}

const pick = (
  mod: typeof elbowClient | typeof wristClient | typeof elbowCore | typeof wristCore,
  branchFields: Record<string, string[]>,
  inferBkType: ModuleTables['inferBkType'],
): ModuleTables => ({
  BK_TYPE_OPTIONS: mod.BK_TYPE_OPTIONS,
  BK_TYPE_LABELS: mod.BK_TYPE_LABELS,
  EXPOSURE_TYPE_OPTIONS: mod.EXPOSURE_TYPE_OPTIONS,
  EXPOSURE_TYPE_LABELS: mod.EXPOSURE_TYPE_LABELS,
  PRESSURE_SOURCE_OPTIONS: mod.PRESSURE_SOURCE_OPTIONS,
  PRESSURE_SOURCE_LABELS: mod.PRESSURE_SOURCE_LABELS,
  VIBRATION_TOOL_OPTIONS: mod.VIBRATION_TOOL_OPTIONS,
  VIBRATION_TOOL_LABELS: mod.VIBRATION_TOOL_LABELS,
  branchFields,
  inferBkType,
});

const MODULES = [
  {
    id: 'elbow',
    client: pick(elbowClient, elbowClient.ELBOW_BRANCH_FIELDS, elbowClient.inferElbowBkTypeFromDiagnosis),
    core: pick(elbowCore, elbowCore.ELBOW_BRANCH_FIELDS, elbowCore.inferElbowBkTypeFromDiagnosis),
    expected: ELBOW_EXPECTED,
  },
  {
    id: 'wrist',
    client: pick(wristClient, wristClient.WRIST_BRANCH_FIELDS, wristClient.inferWristBkTypeFromDiagnosis),
    core: pick(wristCore, wristCore.WRIST_BRANCH_FIELDS, wristCore.inferWristBkTypeFromDiagnosis),
    expected: WRIST_EXPECTED,
  },
] as const;

const pairs = (options: Array<{ value: string; label: string }>) => options.map((o) => [o.value, o.label]);
const entries = (table: Record<string, unknown>) => Object.entries(table);

// 합성 상병(코드·이름) — 규칙의 각 갈래와 빈 값 · 대소문자 · 앞뒤 공백을 지난다.
const BK_PROBES: Record<'elbow' | 'wrist', Array<readonly [{ code?: string; name?: string }, string]>> = {
  elbow: [
    [{}, ''],
    [{ code: 'M77.1' }, 'BK2101'],
    [{ code: ' m77.0 ' }, 'BK2101'],
    [{ code: 'T75.2' }, 'BK2103'],
    [{ name: '팔꿈치 점액낭염' }, 'BK2105'],
    [{ name: '주관증후군' }, 'BK2106'],
    [{ name: '압박성 단신경병증' }, 'BK2106'],
    [{ name: '박리성 골연골염' }, 'BK2103'],
    [{ name: '테니스 엘보' }, 'BK2101'],
    [{ name: '내측상과염' }, 'BK2101'],
    [{ code: 'M75.1', name: '회전근개 증후군' }, ''],
  ],
  wrist: [
    [{}, ''],
    [{ code: 'G56.0' }, 'BK2113'],
    [{ name: 'Carpal Tunnel Syndrome' }, 'BK2113'],
    [{ code: 'm65.4' }, 'BK2101'],
    [{ name: '드퀘르벵 건초염' }, 'BK2101'],
    [{ name: 'Kienböck disease' }, 'BK2103'],
    [{ name: '수지 관절염' }, 'BK2103'],
    [{ name: 'Guyon canal syndrome' }, 'BK2106'],
    [{ code: 'G56.2', name: 'wrist ulnar' }, 'BK2106'],
    [{ code: 'G56.2', name: '팔꿈치 척골' }, ''],
    [{ code: 'M75.1', name: '회전근개 증후군' }, ''],
  ],
};

describe.each(MODULES)('$id: 클라이언트 상수와 core', ({ id, client, core, expected }) => {
  it('옵션 표 4종은 값과 원소 순서가 독립 기대값과 같다', () => {
    expect(pairs(client.BK_TYPE_OPTIONS)).toEqual(expected.bkTypeOptions);
    expect(pairs(client.EXPOSURE_TYPE_OPTIONS)).toEqual(expected.exposureTypeOptions);
    expect(pairs(client.PRESSURE_SOURCE_OPTIONS)).toEqual(expected.pressureSourceOptions);
    expect(pairs(client.VIBRATION_TOOL_OPTIONS)).toEqual(expected.vibrationToolOptions);
  });

  it('라벨 표 4종은 키 순서와 값이 독립 기대값과 같다(BK 라벨은 빈 선택지를 뺀다)', () => {
    expect(entries(client.BK_TYPE_LABELS)).toEqual(expected.bkTypeOptions.filter(([value]) => value));
    expect(entries(client.EXPOSURE_TYPE_LABELS)).toEqual(expected.exposureTypeOptions);
    expect(entries(client.PRESSURE_SOURCE_LABELS)).toEqual(expected.pressureSourceOptions);
    expect(entries(client.VIBRATION_TOOL_LABELS)).toEqual(expected.vibrationToolOptions);
  });

  it('분기 필드는 BK 키 순서와 필드 목록 순서가 독립 기대값과 같다', () => {
    expect(entries(client.branchFields)).toEqual(expected.branchFields);
  });

  it('표 10종은 core의 같은 이름 값과 깊게 같다', () => {
    const { inferBkType: _clientInfer, ...clientTables } = client;
    const { inferBkType: _coreInfer, ...coreTables } = core;
    expect(clientTables).toStrictEqual(coreTables);
  });

  it('BK 추론은 합성 상병마다 독립 기대값과 같고 core와 같다', () => {
    for (const [diagnosis, bkType] of BK_PROBES[id]) {
      expect(client.inferBkType(diagnosis)).toBe(bkType);
      expect(core.inferBkType(diagnosis)).toBe(bkType);
    }
    expect(client.inferBkType()).toBe('');
  });
});
