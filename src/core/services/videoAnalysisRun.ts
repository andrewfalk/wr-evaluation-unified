// 서버 분석 실행 오케스트레이터 (6.0-6b, PR D1/D2b). "분석 실행" 단계 — 공정별로 실제 추론 job을
// 돌려(fixture) intrinsic clipFeatures를 받고, 수기 activeMinutesPerDay로 per-day 환산해
// processFeatures를 구성한다. "제안 적용"(videoServerApply)과 분리되어 적용마다 추론이 재실행되지 않는다.
// D2b: 클립에 대상자 선택(detection: serverClipId+selectedId)이 있으면 그 serverClipId로 job을 돌려
// 서버에 보존된 target을 쓴다(새 clip 미생성). 선택 없으면 createClip(fixtureClipName)→job(dominant).
import { analysisCancelledError, createClip, createJob, pollJob } from './videoAnalysisClient';
import { convertClipFeaturesToPerDay, buildRecipeVersion } from './videoPerDayConversion';
import { fuseClipFeatureSetsWithEvidence } from './videoViewpointFusion';
import { REPETITION_BAND_FEATURE_KEYS } from './videoFeatureProfiles';
// 활성 모듈로 매핑되는 featureKey 목록 — 화면과 같은 헬퍼(videoStepState는 영상 서비스를 import하지 않아 순환이 없다, P2-75h).
import { requestedFeaturesForModules } from './videoStepState';
import type { AnalysisRecipe } from '@wr/contracts/index';
import type {
  ContributionEvidence, InferenceDevice, ProcessEvidence, ProcessFeatures, SuppressedCandidate, VideoClip, VideoFeatureMap, VideoProcess,
} from './videoStepTypes';

// ── 타입(P2-75g-ts) — 이 파일이 읽고 쓰는 필드만 적는다. 실행 코드는 그대로다. ──
export interface RunServerAnalysisOptions {
  activeModules?: string[];
  session?: unknown;
  settings?: unknown;
  /** { [clipMetaId]: { serverClipId, selectedId } } — 대상자 선택·업로드 완료 클립은 그 serverClipId 재사용. */
  detections?: Record<string, { serverClipId?: string; selectedId?: string }>;
  serverConfig?: { videoAnalysisQueueWaitMs?: number; videoAnalysisJobDeadlineMs?: number } | null;
  shouldContinue?: () => boolean;
}

export interface ServerRunResult {
  processFeatures: ProcessFeatures[];
  processEvidence: ProcessEvidence[];
  missingActiveTime: Record<string, string[]>;
  bundleVersion: string | null;
  recipesByJobId: Record<string, AnalysisRecipe>;
  errors: Array<{ processId: string; message: string }>;
}

/** 시점 융합 결과(videoViewpointFusion — JS의 JSDoc은 object로만 적혀 있다). */
interface FusionResult {
  fused: object | null;
  evidenceByFeatureKey: Record<string, ContributionEvidence['fusion']> | null;
  suppressedCandidates: SuppressedCandidate[];
}

/** per-day 환산 결과(videoPerDayConversion — JS의 JSDoc은 object로만 적혀 있다). */
interface PerDayResult {
  features: VideoFeatureMap;
  evidenceByFeatureKey?: Record<string, ContributionEvidence>;
  missingActiveTime: string[];
  featureConfigVersion: string;
}

/** 서버 분석 작업 응답(pollJob — 요청 클라이언트는 응답을 unknown으로 돌려준다). 이 파일이 읽는 필드만 적는다. */
interface PolledJob {
  jobId: string;
  status?: string;
  errorCode?: string;
  recipe?: AnalysisRecipe;
  inferenceDeviceUsed?: string;
  inferenceDeviceFallback?: boolean;
  inferenceDeviceFallbackReason?: string | null;
  resultFeatures?: unknown;
}

/** 취소·폴링 시간 초과 오류(analysisCancelledError·pollJob). */
type RunError = Error & { code?: string; timeoutPhase?: string };

// 6.0-16: 어깨 반복 밴드별 시간합(main 2키+Left/Right 4키)은 repetition-upper-limb 공정에서만 요청한다.
// 활성 모듈 기준 requested는 공정 profile과 무관하게 전역 1회 계산되므로, 여기서 공정별로 한 번 더 걸러
// posture-basic/hand-wrist 공정이 6키를 requested로 보내지 않도록 한다(요청 생성 지점의 프로필 게이트).
function requestedFeaturesForProcess(requested: string[], profile: string): string[] {
  if (profile === 'repetition-upper-limb') return requested;
  return requested.filter((k) => !REPETITION_BAND_FEATURE_KEYS.has(k));
}

/**
 * 서버 모드에서 공정별 실분석을 수행한다.
 * @param {object} patient - synced 환자(서버 createClip에 serverId 필요)
 * @param {object} va - videoAnalysis 데이터(processes/clips)
 * @param {object} opts - { activeModules, session, settings, detections }
 *   detections: { [clipMetaId]: { serverClipId, selectedId } } — 대상자 선택된 클립은 그 serverClipId 재사용.
 * @returns {Promise<{ processFeatures: Array, processEvidence: Array, missingActiveTime: object, bundleVersion: string|null, errors: Array }>}
 *   processFeatures: [{ processId, jobId, features }]
 *   processEvidence: [{ processId, analysisJobIds, evidenceByFeatureKey }] — "왜 이 값?" 근거(영속화 안 함)
 *   missingActiveTime: { [processId]: featureKey[] } — 활동시간 누락으로 못 만든 per-day feature
 *   errors: [{ processId, message }]
 */
// shouldContinue(선택): 공정·클립마다, 그리고 폴링마다 확인 — false면 ANALYSIS_CANCELLED로 멈춘다(계정 전환 수정 AS-4).
export async function runServerAnalysis(
  patient: unknown, va: { processes?: VideoProcess[]; clips?: Array<VideoClip & { serverClipId?: string }> },
  { activeModules = [], session, settings, detections = {}, serverConfig = null, shouldContinue }: RunServerAnalysisOptions = {},
): Promise<ServerRunResult> {
  const ensureContinue = () => { if (shouldContinue && !shouldContinue()) throw analysisCancelledError(); };
  // 6.0-12: 폴링 상한을 서버 deadline에서 파생(공개 config). 미전달 시 pollJob 기본값(안전 600s)으로 폴백.
  const pollOpts = {
    ...(shouldContinue ? { shouldContinue } : {}),
    ...(serverConfig?.videoAnalysisQueueWaitMs ? { queueWaitMs: serverConfig.videoAnalysisQueueWaitMs } : {}),
    ...(serverConfig?.videoAnalysisJobDeadlineMs ? { processingDeadlineMs: serverConfig.videoAnalysisJobDeadlineMs } : {}),
  };
  const requested = requestedFeaturesForModules(activeModules);
  const processFeatures: ProcessFeatures[] = [];
  const processEvidence: ProcessEvidence[] = []; // [{ processId, analysisJobIds, evidenceByFeatureKey }] — 영속화 안 함(렌더 lookup)
  const missingActiveTime: Record<string, string[]> = {};
  const errors: ServerRunResult['errors'] = [];
  let bundleVersion: string | null = null;
  // jobId → 서버 산출 recipe(§8.11). 적용 시 buildAppliedRecipe로 entry recipe를 만든다(서버 검증 대조).
  const recipesByJobId: Record<string, AnalysisRecipe> = {};

  for (const p of va.processes || []) {
    ensureContinue();
    // 공정에 연결된 분석 가능 클립(들). D3b: 공정당 다중 시점 클립 허용(시점 융합).
    // 분석 가능 = fixture 파일명 보유(dev) 또는 실 업로드 완료(serverClipId 보유, M3-7a).
    const clipMetas = (va.clips || []).filter(
      (c) => c.processId === p.id && (c.fixtureClipName || c.serverClipId || detections[c.id]?.serverClipId),
    );
    if (clipMetas.length === 0) {
      errors.push({ processId: p.id, message: `공정 "${p.name}"에 분석 가능한 클립이 없습니다. 영상을 업로드하거나 시험용 영상 파일명을 입력하세요.` });
      continue;
    }
    // 6.0-16: 공정 profile 기준으로 어깨 반복 밴드별 시간합 6키를 요청/환산 대상에서 제외(posture-basic·
    // hand-wrist 공정은 요청하지 않음 — Nyquist gate는 이 게이트의 대체가 아니다).
    const requestedForProcess = requestedFeaturesForProcess(requested, p.analysisProfile);
    try {
      // 클립별 추론(시점별) → fusionEntries. 하나라도 실패하면 공정 전체 실패 처리.
      const fusionEntries = [];
      const jobIds: string[] = [];
      let failed = false;
      // 6.0-12: 실제 실행 디바이스(검토 UI 배지). 공정 내 클립은 동일 org 설정 → fallback은 하나라도 있으면 true.
      let inferenceDevice: InferenceDevice | null = null;
      for (const clipMeta of clipMetas) {
        ensureContinue();
        // 업로드 완료/대상자 선택 클립은 기존 serverClipId 재사용. 없으면(fixture만) 새 clip 생성.
        const det = detections[clipMeta.id];
        let serverClipId = det?.serverClipId || clipMeta.serverClipId;
        if (!serverClipId) {
          const clip = (await createClip(patient, { processId: p.id, purpose: 'fixture', fixtureClipName: clipMeta.fixtureClipName, session, settings })) as { clipId: string };
          serverClipId = clip.clipId;
        }
        ensureContinue(); // 클립 생성을 기다리는 사이 취소됐으면 분석 작업을 만들지 않는다
        const job = (await createJob(
          { clipId: serverClipId, processId: p.id, analysisProfile: p.analysisProfile, requestedFeatures: requestedForProcess },
          { session, settings }
        )) as { jobId: string };
        const done = (await pollJob(job.jobId, { session, settings }, pollOpts)) as PolledJob | null;
        if (!done || done.status !== 'review_pending') {
          errors.push({ processId: p.id, message: `분석 실패(${done?.status || 'no-response'}${done?.errorCode ? `: ${done.errorCode}` : ''}).` });
          failed = true;
          break;
        }
        jobIds.push(done.jobId);
        if (done.recipe) recipesByJobId[done.jobId] = done.recipe; // 서버 source-of-truth recipe 보존.
        if (done.inferenceDeviceUsed) {
          inferenceDevice = {
            used: done.inferenceDeviceUsed,
            fallback: ((inferenceDevice as InferenceDevice | null)?.fallback || done.inferenceDeviceFallback === true),
            reason: done.inferenceDeviceFallbackReason || (inferenceDevice as InferenceDevice | null)?.reason || null,
          };
        }
        // 융합 evidence가 채택/탈락 클립을 참조할 수 있도록 식별자를 함께 운반(clipMetaId/serverClipId/jobId).
        fusionEntries.push({
          viewpoint: clipMeta.viewpoint,
          clipMetaId: clipMeta.id,
          serverClipId,
          jobId: done.jobId,
          clipFeatureSet: done.resultFeatures,
        });
      }
      if (failed) continue;
      // 시점 융합(§8.6.1, intrinsic 단계) → per-day 1회 환산(공정의 다중 시점 클립은 동일 activeMinutesPerDay).
      const { fused, evidenceByFeatureKey: fusionEvidence, suppressedCandidates } = fuseClipFeatureSetsWithEvidence(fusionEntries) as FusionResult;
      const conv = convertClipFeaturesToPerDay(fused as object, p.activeMinutesPerDay, { allowedFeatureKeys: requestedForProcess }) as PerDayResult;
      // analysisJobIds[]로 provenance 운반(D3b — 융합 시 복수 job). jobId는 하위호환(첫 job).
      processFeatures.push({ processId: p.id, jobId: jobIds[0], analysisJobIds: jobIds, features: conv.features });
      // 근거: 환산 evidence(산출식·breakdown·segments) + 융합 evidence(채택/탈락 클립·시점) 병합.
      const evidenceByFeatureKey: Record<string, ContributionEvidence> = {};
      for (const [key, ev] of Object.entries(conv.evidenceByFeatureKey || {})) {
        evidenceByFeatureKey[key] = fusionEvidence && fusionEvidence[key] ? { ...ev, fusion: fusionEvidence[key] } : ev;
      }
      // suppressedCandidates: 시점 하드 게이트로 드롭된 손목 각도(process-level 안내, 6.0-10). transient — 영속 안 함.
      processEvidence.push({ processId: p.id, analysisJobIds: jobIds, evidenceByFeatureKey, suppressedCandidates, inferenceDevice });
      if (conv.missingActiveTime.length > 0) missingActiveTime[p.id] = conv.missingActiveTime;
      bundleVersion = buildRecipeVersion(conv.featureConfigVersion);
    } catch (e) {
      // 취소는 공정 오류로 바꾸지 않고 그대로 던진다(다음 공정으로 넘어가지 않는다).
      if ((e as RunError)?.code === 'ANALYSIS_CANCELLED') throw e;
      // 6.0-12: 폴링 타임아웃은 status로 뭉개지 않고 phase별 명확한 메시지로 안내(서버는 계속 처리 중일 수 있음).
      if ((e as RunError)?.code === 'POLL_TIMEOUT') {
        const msg = (e as RunError).timeoutPhase === 'queued'
          ? `공정 "${p.name}" 대기열 적체 — 분석이 큐에서 대기 중입니다. 잠시 후 다시 시도하세요.`
          : `공정 "${p.name}" 분석 시간 초과 — 서버 처리가 지연되고 있습니다(영상이 길거나 부하). 잠시 후 다시 시도하세요.`;
        errors.push({ processId: p.id, message: msg });
      } else {
        errors.push({ processId: p.id, message: (e as RunError)?.message || '분석 중 오류가 발생했습니다.' });
      }
    }
  }

  return { processFeatures, processEvidence, missingActiveTime, bundleVersion, recipesByJobId, errors };
}
