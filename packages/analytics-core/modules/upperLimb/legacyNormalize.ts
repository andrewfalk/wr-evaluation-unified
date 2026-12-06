// 팔꿈치 · 손목 모듈 데이터 정규화의 공통 골격(REFACTORING_ROADMAP Phase 4 K3, P4-19).
// 두 모듈의 legacyNormalize.ts(원본 src/modules/{elbow,wrist}/utils/data.js::sync*ModuleData의 결정적 부분을 옮겨 적은 것)는
// 같은 순서의 같은 로직이었다 — 레거시 엔트리 매핑, 엔트리 정규화(배열 보정 · BK 선택 · 공구 압박 보정), BK군 대표값 자동 복사.
// 여기 한 벌로 두고, 모듈마다 다른 것은 config로 받는다(값은 각 모듈 파일에 지금 값 그대로 적는다):
//   · createDiagnosisEntry — 새 엔트리 팩토리(필드 집합과 **순서**가 모듈마다 다르다)
//   · inferBkType · isDiagnosis — BK 유형 추론(정규식) · 이 모듈 상병인지(손목은 추론으로도 판정)
//   · exposureTypeOptions — 정규화가 남기는 공통 노출 유형
//   · arrayOnlyFields — 배열이어야 하는 BK 다중선택 필드(개수와 **순서** — 손상 표식의 순서가 된다)
//   · toolPressingSources — bk2103_tool_pressing이 비었을 때 'yes'로 채우는 근거 필드(팔꿈치 3개, 손목 1개)
// 클라이언트 쪽 정규화(src/modules/_shared/upperLimb/dataFactories.ts)와는 합치지 않는다 — P4-19는 analytics-core 안의 두 벌을 한 벌로만 줄인다.
// 이 파일은 tsup 엔트리가 아니며 CJS에서는 엔트리마다 한 벌씩 들어가므로 모듈 수준의 변하는 상태를 두지 않는다.

import { isPlainObject } from '../../migration/deterministicMigrate';

/** 엔트리 가운데 공통 골격이 읽고 쓰는 필드. */
export interface UpperLimbEntryBase {
  diagnosisId?: string;
  selectedBkType?: string;
  bkSelectionMode?: string;
  bkAutoSyncedFrom?: string;
  exposure_types?: string[];
  bk2103_tool_pressing?: string;
  _corruptedArrayFields?: string[];
  [key: string]: unknown;
}

export interface UpperLimbDiagnosisBase {
  id?: string;
}

export interface UpperLimbJobBase {
  id?: string;
}

export interface UpperLimbTemporalSequenceBase {
  recent_task_change?: string;
  task_change_date?: string;
  symptom_onset_interval?: string;
  improves_with_rest?: string;
  [key: string]: unknown;
}

export interface UpperLimbJobEvaluationBase<TEntry> {
  sharedJobId?: string;
  diagnosisEntries?: TEntry[];
  [key: string]: unknown;
}

export interface UpperLimbModuleShapeBase<TEntry, TTemporal, TJobEvaluation> {
  returnConsiderations?: string;
  temporalSequence?: TTemporal;
  temporalRelation?: TTemporal;
  jobEvaluations?: TJobEvaluation[];
  diagnosisEvaluations?: Array<TEntry & { linkedJobId?: string }>;
  [key: string]: unknown;
}

export interface UpperLimbNormalizeConfig<TEntry extends UpperLimbEntryBase, TDiag extends UpperLimbDiagnosisBase> {
  createDiagnosisEntry(diagnosis?: TDiag): TEntry;
  inferBkType(diagnosis?: TDiag): string;
  isDiagnosis(diag: TDiag, activeModules?: string[]): boolean;
  exposureTypeOptions: ReadonlyArray<{ value: string }>;
  arrayOnlyFields: ReadonlyArray<keyof TEntry & string>;
  toolPressingSources: readonly string[];
}

/** 시간 순서 입력의 빈 값 — 두 모듈이 같다. */
export function createUpperLimbTemporalSequence(): {
  recent_task_change: string;
  task_change_date: string;
  symptom_onset_interval: string;
  improves_with_rest: string;
} {
  return {
    recent_task_change: '',
    task_change_date: '',
    symptom_onset_interval: '',
    improves_with_rest: '',
  };
}

// _corruptedArrayFields도 포함 — analytics 전용 마커라 (1) scoreDiagnosisEntry가 "실제
// 입력 데이터"로 세면 손상값만 있고 다른 입력은 없는 entry가 도너 자격을 갖게 되고,
// (2) donor-copy가 이 마커를 그대로 복사하면 도너의 손상 이력이 실제로는 정상 []을
// 물려받은 sibling entry에도 잘못 옮겨붙는다(§Slice 8c 리뷰 지적 수정 중 발견).
const BK_GROUP_META_FIELDS = new Set(['diagnosisId', 'selectedBkType', 'bkSelectionMode', 'bkAutoSyncedFrom', '_corruptedArrayFields']);

function scoreDiagnosisEntry(entry: UpperLimbEntryBase | null | undefined): number {
  if (!entry) return 0;
  return Object.entries(entry).filter(
    ([key, value]) =>
      !BK_GROUP_META_FIELDS.has(key) && value !== '' && value !== null && !(Array.isArray(value) && value.length === 0),
  ).length;
}

export interface UpperLimbNormalized<TDiag, TTemporal, TJobEvaluation> {
  diagnoses: TDiag[];
  moduleData: {
    returnConsiderations: string;
    temporalSequence: TTemporal;
    jobEvaluations: TJobEvaluation[];
  };
}

export function createUpperLimbNormalizer<
  TEntry extends UpperLimbEntryBase,
  TDiag extends UpperLimbDiagnosisBase,
  TJob extends UpperLimbJobBase,
  TTemporal extends UpperLimbTemporalSequenceBase,
  TJobEvaluation extends UpperLimbJobEvaluationBase<TEntry>,
>(config: UpperLimbNormalizeConfig<TEntry, TDiag>) {
  const { createDiagnosisEntry, inferBkType, isDiagnosis, exposureTypeOptions, arrayOnlyFields, toolPressingSources } = config;
  type TModule = UpperLimbModuleShapeBase<TEntry, TTemporal, TJobEvaluation>;

  function normalizeTemporalSequence(moduleData: TModule = {}): TTemporal {
    return {
      ...createUpperLimbTemporalSequence(),
      ...(moduleData.temporalSequence || moduleData.temporalRelation || {}),
    } as TTemporal;
  }

  function buildLegacyEntryMap(moduleData: TModule = {}, jobs: TJob[] = [], diagnoses: TDiag[] = []): Map<string, TEntry> {
    const legacyMap = new Map<string, TEntry>();
    const firstJobId = jobs[0]?.id || '';
    // 배열 원소가 plain object가 아니면(레거시/외부 입력의 null 등) legacyEntry.diagnosisId
    // 접근에서 예외가 나므로 걸러낸다(§리뷰 지적 — deterministicMigrate는 이 중첩 구조까지
    // 깊이 검증하지 않는다).
    const legacyDiagnoses = (Array.isArray(moduleData.diagnosisEvaluations) ? moduleData.diagnosisEvaluations : []).filter(
      isPlainObject,
    ) as unknown as Array<TEntry & { linkedJobId?: string }>;

    legacyDiagnoses.forEach((legacyEntry) => {
      const diagnosis = diagnoses.find((item) => item.id === legacyEntry.diagnosisId) || ({ id: legacyEntry.diagnosisId } as TDiag);
      const sharedJobId = legacyEntry.linkedJobId || firstJobId;
      if (!sharedJobId || !legacyEntry.diagnosisId) return;

      const nextEntry: TEntry = {
        ...createDiagnosisEntry(diagnosis),
        ...legacyEntry,
        diagnosisId: legacyEntry.diagnosisId,
        bkSelectionMode: legacyEntry.selectedBkType ? 'manual' : 'auto',
      };
      legacyMap.set(`${sharedJobId}:${legacyEntry.diagnosisId}`, nextEntry);
    });

    return legacyMap;
  }

  function normalizeDiagnosisEntry(existingEntry: TEntry | undefined, diagnosis: TDiag): TEntry {
    const baseEntry: TEntry = {
      ...createDiagnosisEntry(diagnosis),
      ...(existingEntry || {}),
      diagnosisId: diagnosis.id,
    };
    // exposure_types는 배열이어야 하는데 저장 값이 손상됐거나(예: 문자열 하나만 들어간
    // 레거시 입력) 다른 타입이면 배열 메서드 호출에서 예외가 난다(§리뷰 지적) — 배열이
    // 아니면 빈 배열로 취급한다.
    const rawExposureTypes = Array.isArray(baseEntry.exposure_types) ? baseEntry.exposure_types : [];
    (baseEntry as UpperLimbEntryBase).exposure_types = rawExposureTypes.filter((value) =>
      exposureTypeOptions.some((option) => option.value === value),
    );

    // BK 다중선택 필드(arrayOnlyFields)도 배열이어야 한다 — derived.ts의 formatList가 이 값에 .map()을 호출하는데,
    // 손상된 저장값(예: 배열 대신 문자열)이면 "arr.map is not a function"으로 예외가 난다(§리뷰 지적).
    // exposure_types와 달리 원본 코드가 이 필드들을 열거값으로 필터링하지 않으므로(계산 로직 재구현 금지)
    // 배열 여부만 보정하고 값 자체는 손대지 않는다.
    // §다중선택 배열 계약 리뷰 지적(Slice 8c) — 위 보정이 손상값(문자열·null 등)을 조용히 []로
    // 바꿔버려서, extractor가 §다중선택 배열 계약대로 invalid를 매기려 해도 이미 정상
    // 빈 배열만 보게 된다. 보정 직전에 "진짜 undefined가 아닌데 배열도 아니었다"는 사실만
    // 별도 필드에 남긴다(계산값 자체는 그대로 [] — UI/기존 계산 소비자에는 영향 없음,
    // extractor만 이 마커를 읽어 invalid를 매긴다).
    const corruptedArrayFields: string[] = [];
    for (const field of arrayOnlyFields) {
      if (!Array.isArray(baseEntry[field])) {
        if (baseEntry[field] !== undefined) corruptedArrayFields.push(field);
        (baseEntry as UpperLimbEntryBase)[field] = [];
      }
    }
    if (corruptedArrayFields.length > 0) {
      baseEntry._corruptedArrayFields = corruptedArrayFields;
    }

    const inferredBkType = inferBkType(diagnosis);
    const selectionMode = baseEntry.bkSelectionMode === 'manual' ? 'manual' : 'auto';

    if (selectionMode === 'auto') {
      baseEntry.selectedBkType = inferredBkType;
      baseEntry.bkSelectionMode = 'auto';
    } else if (!baseEntry.selectedBkType) {
      baseEntry.selectedBkType = inferredBkType;
      baseEntry.bkSelectionMode = 'auto';
    } else {
      baseEntry.bkSelectionMode = 'manual';
    }

    if (!baseEntry.bk2103_tool_pressing && toolPressingSources.some((field) => baseEntry[field] === 'yes')) {
      baseEntry.bk2103_tool_pressing = 'yes';
    }

    return baseEntry;
  }

  // 원본 sync*ModuleData와 동일한 정규화(대표값 자동복사 포함) — `_pendingPreset` 주입과
  // `changed` 플래그(UI 쓰기 트리거)만 제외한다. 이 둘은 계산 결과에 영향을 주지 않는다
  // (`_pendingPreset`은 기존 entry가 없을 때만 적용되는데, extractor가 보는 저장된 patient
  // 데이터는 항상 클라이언트가 이미 한 번 sync를 거친 뒤의 상태라 이 시점엔 존재하지 않는다).
  return function normalizeUpperLimbModuleData(
    moduleData: TModule = {},
    jobs: TJob[] = [],
    diagnoses: TDiag[] = [],
    activeModules: string[] = [],
  ): UpperLimbNormalized<TDiag, TTemporal, TJobEvaluation> {
    const moduleDiagnoses = (diagnoses || []).filter((diag) => isDiagnosis(diag, activeModules));
    const temporalSequence = normalizeTemporalSequence(moduleData);
    const legacyEntryMap = buildLegacyEntryMap(moduleData, jobs, moduleDiagnoses);
    // 배열 원소가 plain object가 아니면(레거시/외부 입력의 null, 혹은 jobEvaluations 자체가
    // 손상된 경우) sharedJobId/diagnosisEntries 접근에서 예외가 나므로 걸러낸다(§리뷰 지적).
    const rawJobEvaluations = Array.isArray(moduleData.jobEvaluations) ? moduleData.jobEvaluations : [];
    const sanitizedJobEvaluations = rawJobEvaluations.filter(isPlainObject) as unknown as TJobEvaluation[];
    const existingJobMap = new Map(sanitizedJobEvaluations.map((jobEvaluation) => [jobEvaluation.sharedJobId, jobEvaluation]));

    const nextJobEvaluations = (jobs || []).map((job) => {
      const existingJobEvaluation = existingJobMap.get(job.id);
      const rawDiagnosisEntries = Array.isArray(existingJobEvaluation?.diagnosisEntries)
        ? (existingJobEvaluation!.diagnosisEntries as unknown[])
        : [];
      const sanitizedDiagnosisEntries = rawDiagnosisEntries.filter(isPlainObject) as unknown as TEntry[];
      const existingEntryMap = new Map(sanitizedDiagnosisEntries.map((entry) => [entry.diagnosisId, entry]));

      const diagnosisEntries = moduleDiagnoses.map((diagnosis) => {
        const existingEntry = existingEntryMap.get(diagnosis.id) || legacyEntryMap.get(`${job.id}:${diagnosis.id}`);
        const entry = normalizeDiagnosisEntry(existingEntry, diagnosis);
        const bkTypeJustChanged = !!existingEntry && existingEntry.selectedBkType !== entry.selectedBkType;
        return { entry, autoSyncEligible: !existingEntry || bkTypeJustChanged };
      });

      diagnosisEntries.forEach(({ entry, autoSyncEligible }) => {
        if (!autoSyncEligible || !entry.selectedBkType || scoreDiagnosisEntry(entry) > 0) return;
        const donor = diagnosisEntries.reduce<{ entry: TEntry } | null>((best, other) => {
          if (other.entry === entry || other.entry.selectedBkType !== entry.selectedBkType) return best;
          const score = scoreDiagnosisEntry(other.entry);
          if (score === 0) return best;
          if (!best || score > scoreDiagnosisEntry(best.entry)) return other;
          return best;
        }, null);
        if (!donor) return;
        // §리뷰 지적(자동복사 경로) — _corruptedArrayFields를 donor 점수·복사 대상에서
        // 빼는 것만으로는 부족하다: 도너의 손상된 필드값([]로 보정된 값)을 그대로 복사만
        // 하고 손상 표식을 안 옮기면, 물려받은 진단이 "정상 빈 배열"처럼 보인다. 복사되는
        // 필드 각각에 대해 도너가 손상 상태면 수신자도 손상으로 표시하고, 도너가 정상이면
        // 수신자의 (있었을 수도 있는) 이전 손상 표시를 지운다.
        const donorCorrupted = new Set(Array.isArray(donor.entry._corruptedArrayFields) ? donor.entry._corruptedArrayFields : []);
        const nextCorrupted = new Set(Array.isArray(entry._corruptedArrayFields) ? entry._corruptedArrayFields : []);
        Object.entries(donor.entry).forEach(([key, value]) => {
          if (BK_GROUP_META_FIELDS.has(key)) return;
          (entry as UpperLimbEntryBase)[key] = Array.isArray(value) ? [...value] : value;
          if (donorCorrupted.has(key)) {
            nextCorrupted.add(key);
          } else {
            nextCorrupted.delete(key);
          }
        });
        if (nextCorrupted.size > 0) {
          entry._corruptedArrayFields = Array.from(nextCorrupted);
        } else {
          delete entry._corruptedArrayFields;
        }
        entry.bkAutoSyncedFrom = donor.entry.diagnosisId;
      });

      const { _pendingPreset: _unused, ...restJobEval } = (existingJobEvaluation || {}) as UpperLimbJobEvaluationBase<TEntry>;
      return {
        ...restJobEval,
        sharedJobId: job.id,
        diagnosisEntries: diagnosisEntries.map(({ entry }) => entry),
      } as unknown as TJobEvaluation;
    });

    return {
      diagnoses: moduleDiagnoses,
      moduleData: {
        returnConsiderations: moduleData?.returnConsiderations || '',
        temporalSequence,
        jobEvaluations: nextJobEvaluations,
      },
    };
  };
}
