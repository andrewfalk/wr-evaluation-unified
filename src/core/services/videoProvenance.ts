// Provenance 저장 및 적용/되돌리기 (§8.11), 6.0-2.
// 기존 입력 필드는 객체로 바꾸지 않고 숫자/원자값을 유지하며(계산 엔진 호환),
// 출처·원제안값·이전값은 data.shared.videoAnalysis.appliedInputs[]에 별도 보존한다.
// 모듈별 write/coerce는 각 모듈 videoMappingConfig가 제공(jobExtras vs tasks, String vs number).
import { getModule } from '../modules/registry';
import { VIDEO_FEATURE_TARGETS } from '@wr/contracts/index';
import { MOCK_BUNDLE } from './videoStepState';
import type { AnalysisRecipe, FeatureKey, FeatureMappingTarget } from '@wr/contracts/index';
import type { AppliedInputEntry, VideoFeatureMap, VideoFeatureValue } from './videoStepTypes';

// ── 타입(P2-75g-ts) — 이 파일이 읽고 쓰는 필드만 적는다. 실행 코드는 그대로다. ──
/** 적용·되돌리기가 만지는 환자 모양(data.shared.videoAnalysis·data.modules). */
/** 모듈 videoMappingConfig.writeField의 결과(매니페스트 타입은 unknown) — 이 파일이 읽는 필드만 적는다. */
interface WriteFieldResult {
  moduleData: unknown;
  previousValue?: unknown;
  targetPath: string;
  applied?: boolean;
}

export interface ProvenancePatient {
  data: {
    shared: { videoAnalysis?: { appliedInputs?: AppliedInputEntry[]; candidateFeatures?: unknown[] } };
    modules: Record<string, unknown>;
  };
}

export interface ModuleSuggestion {
  featureKey: string;
  targetField: string | null;
  unit: FeatureMappingTarget['unit'];
  suggestedValue: VideoFeatureValue['value'];
  confidence: number;
  autoSuggestAllowed: boolean | undefined;
  requiresManualReview: boolean | undefined;
  mode: FeatureMappingTarget['mode'];
}

export interface ModuleCandidate {
  featureKey: string;
  value: VideoFeatureValue['value'];
  reason: string | undefined;
  confidence: number;
}

export type CollectedCandidate = VideoFeatureValue & { featureKey: string; processIds: string[]; clipIds: string[] };

export interface ApplyFeatureOptions {
  moduleId: string;
  /** { sharedJobId } (job-scope) | { taskId } (task-scope) — 모듈의 writeField가 읽는다. */
  ctx: unknown;
  featureKey: string;
  appliedValue?: unknown;
  suggestedValue?: unknown;
  confidence?: number;
  analysisBundleVersion?: string;
  recipe?: AnalysisRecipe | null;
  appliedBy?: string;
  processIds?: string[];
  clipIds?: string[];
  analysisJobIds?: string[];
  editReason?: string;
}

const cloneVideoAnalysis = (patient: ProvenancePatient) => {
  const va = (patient.data.shared.videoAnalysis || {}) as NonNullable<ProvenancePatient['data']['shared']['videoAnalysis']>;
  return {
    ...va,
    appliedInputs: [...(va.appliedInputs || [])],
    candidateFeatures: [...(va.candidateFeatures || [])],
  };
};

const withModuleData = (patient: ProvenancePatient, moduleId: string, moduleData: unknown): ProvenancePatient => ({
  ...patient,
  data: {
    ...patient.data,
    modules: { ...patient.data.modules, [moduleId]: moduleData },
  },
});

const withVideoAnalysis = (patient: ProvenancePatient, videoAnalysis: ReturnType<typeof cloneVideoAnalysis>): ProvenancePatient => ({
  ...patient,
  data: { ...patient.data, shared: { ...patient.data.shared, videoAnalysis } },
});

/**
 * VideoFeatureMap에서 한 모듈이 소비하는 "자동제안 가능" 제안 목록을 만든다(candidate 제외).
 * 모듈/필드/단위는 VIDEO_FEATURE_TARGETS(계약)이 단일 진실.
 * @returns {Array<{featureKey,targetField,unit,suggestedValue,confidence,autoSuggestAllowed,requiresManualReview,mode}>}
 */
export function getModuleSuggestions(featureMap: VideoFeatureMap | null | undefined, moduleId: string): ModuleSuggestion[] {
  const suggestions: ModuleSuggestion[] = [];
  for (const [featureKey, fv] of Object.entries(featureMap || {})) {
    const target = VIDEO_FEATURE_TARGETS[featureKey as FeatureKey];
    if (!target || target.moduleId !== moduleId) continue;
    if (target.mode === 'candidate') continue; // 모듈 필드 미기입 — candidateFeatures로만
    suggestions.push({
      featureKey,
      targetField: target.targetField,
      unit: target.unit,
      suggestedValue: fv.value,
      confidence: fv.confidence,
      autoSuggestAllowed: fv.autoSuggestAllowed,
      requiresManualReview: fv.requiresManualReview,
      mode: target.mode,
    });
  }
  return suggestions;
}

/**
 * VideoFeatureMap에서 한 모듈의 candidate(관찰값) 목록을 만든다 — getModuleSuggestions의 candidate판.
 * 작업 단위 informational 렌더용(공정별). metric/unit은 반환하지 않는다 — candidate feature 객체엔
 * 없으므로(per-day 변환이 kind/value/reason/confidence/warnings만 생성). 단위/표기는 formatter가
 * featureKey로 분기(필요 시 evidence.intrinsicUnit/intrinsicMetric 참조).
 * @returns {Array<{featureKey,value,reason,confidence}>}
 */
export function getModuleCandidates(featureMap: VideoFeatureMap | null | undefined, moduleId: string): ModuleCandidate[] {
  const out: ModuleCandidate[] = [];
  for (const [featureKey, fv] of Object.entries(featureMap || {})) {
    const target = VIDEO_FEATURE_TARGETS[featureKey as FeatureKey];
    // 계약상 candidate-mode + 실제 값도 candidate kind일 때만(malformed/구캐시 오표시 방어, collectCandidateFeatures와 정합).
    if (!target || target.moduleId !== moduleId || target.mode !== 'candidate' || fv.kind !== 'candidate') continue;
    out.push({ featureKey, value: fv.value, reason: fv.reason, confidence: fv.confidence });
  }
  return out;
}

/**
 * candidate-mode feature들을 candidateFeatures 엔트리로 추출(모듈 필드에 쓰지 않음).
 */
export function collectCandidateFeatures(
  featureMap: VideoFeatureMap | null | undefined,
  { processIds = [], clipIds = [] }: { processIds?: string[]; clipIds?: string[] } = {},
): CollectedCandidate[] {
  const out: CollectedCandidate[] = [];
  for (const [featureKey, fv] of Object.entries(featureMap || {})) {
    if (fv.kind !== 'candidate') continue;
    out.push({ ...fv, featureKey, processIds, clipIds });
  }
  return out;
}

/**
 * 영상 제안값을 모듈 입력에 적용하고 provenance(appliedInputs)를 기록한다.
 * 모듈 필드에는 원자값만 기입(모듈별 coerce). 환자 객체를 새로 만들어 반환(불변).
 * @returns {{patient: object, appliedInput: object}}
 */
export function applyFeatureToModule(patient: ProvenancePatient, {
  moduleId,
  ctx,            // { sharedJobId } (job-scope) | { taskId } (task-scope)
  featureKey,
  appliedValue,   // 전문의 확정값(미지정 시 suggestedValue 사용)
  suggestedValue,
  confidence,
  analysisBundleVersion = MOCK_BUNDLE,
  recipe = null,  // 구조적 recipe(6.0-9, §8.11). 서버 apply 검증 게이트가 대조. 없으면 미기록(하위호환).
  appliedBy = 'unknown',
  processIds = [],
  clipIds = [],
  analysisJobIds = [],   // 이 제안을 만든 원본 분석 job id(서버 실분석 시). 추론 출처 추적(PR D1).
  editReason,
}: ApplyFeatureOptions): { patient: ProvenancePatient; appliedInput: AppliedInputEntry } {
  const mod = getModule(moduleId);
  const cfg = mod?.videoMappingConfig;
  if (!cfg?.writeField) {
    throw new Error(`module '${moduleId}' has no videoMappingConfig.writeField`);
  }
  const target = VIDEO_FEATURE_TARGETS[featureKey as FeatureKey];
  if (!target || target.moduleId !== moduleId) {
    throw new Error(`featureKey '${featureKey}' does not map to module '${moduleId}'`);
  }

  const finalValue = appliedValue ?? suggestedValue;
  const coerced = cfg.coerce ? cfg.coerce(featureKey, finalValue) : finalValue;

  const moduleData = patient.data.modules[moduleId] || ((mod!.createModuleData as (() => unknown) | undefined) ? mod!.createModuleData() : {});
  const { moduleData: nextModuleData, previousValue, targetPath, applied } =
    cfg.writeField(moduleData, ctx, featureKey, coerced) as WriteFieldResult;

  // 적용 대상(task 등)이 없으면 모듈 값이 안 바뀌므로 provenance를 남기지 않는다(빈 적용 방지).
  if (applied === false) {
    throw new Error(`apply target not found: ${targetPath}`);
  }

  const appliedInput = {
    moduleId,
    targetPath,
    suggestedValue: suggestedValue ?? null,
    appliedValue: coerced,
    previousValue: previousValue ?? null,
    ...(editReason ? { editReason } : {}),
    unit: target.unit,
    source: 'video',
    processIds,
    clipIds,
    analysisJobIds,
    confidence: confidence ?? 0,
    analysisBundleVersion,
    ...(recipe ? { recipe } : {}),
    appliedAt: new Date().toISOString(),
    appliedBy,
  };

  const va = cloneVideoAnalysis(patient);
  va.appliedInputs.push(appliedInput);

  let next = withModuleData(patient, moduleId, nextModuleData);
  next = withVideoAnalysis(next, va);
  return { patient: next, appliedInput };
}

/**
 * appliedInputs 엔트리를 되돌린다(previousValue 복원 + 엔트리 제거). 로컬 rollback(M1).
 * @param {object} patient
 * @param {object|number} ref - appliedInput 엔트리 객체 또는 index
 */
export function rollbackAppliedInput(patient: ProvenancePatient, ref: AppliedInputEntry | number): ProvenancePatient {
  const list = patient.data.shared.videoAnalysis?.appliedInputs || [];
  const index = typeof ref === 'number' ? ref : list.indexOf(ref);
  if (index < 0 || index >= list.length) return patient;
  const entry = list[index];

  const mod = getModule(entry.moduleId);
  const cfg = mod?.videoMappingConfig;
  let next = patient;

  if (cfg?.writeField) {
    const featureKey = featureKeyFromTargetPath(entry);
    const moduleData = patient.data.modules[entry.moduleId];
    if (moduleData && featureKey) {
      // previousValue를 그대로(coerce 없이) 복원 — 적용 전 값은 이미 모듈 타입.
      const { moduleData: restored } = cfg.writeField(
        moduleData, ctxFromTargetPath(entry), featureKey, entry.previousValue
      ) as WriteFieldResult;
      next = withModuleData(patient, entry.moduleId, restored);
    }
  }

  const va = cloneVideoAnalysis(next);
  va.appliedInputs.splice(index, 1);
  return withVideoAnalysis(next, va);
}

// targetPath에서 ctx(sharedJobId/taskId) 복원. 형식:
//  modules.<m>.jobExtras[sharedJobId=<id>].<field>  |  modules.<m>.tasks[id=<id>].<field>
function ctxFromTargetPath(entry: AppliedInputEntry) {
  const jm = /jobExtras\[sharedJobId=([^\]]+)\]/.exec(entry.targetPath);
  if (jm) return { sharedJobId: jm[1] };
  const tm = /tasks\[id=([^\]]+)\]/.exec(entry.targetPath);
  if (tm) return { taskId: tm[1] };
  return {};
}

// targetPath의 마지막 필드명 → featureKey 역매핑(VIDEO_FEATURE_TARGETS).
function featureKeyFromTargetPath(entry: AppliedInputEntry): string | null {
  const field = entry.targetPath.split('.').pop();
  const found = Object.entries(VIDEO_FEATURE_TARGETS).find(
    ([, t]) => t.moduleId === entry.moduleId && t.targetField === field
  );
  return found ? found[0] : null;
}
