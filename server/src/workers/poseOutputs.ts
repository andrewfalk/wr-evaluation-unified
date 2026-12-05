// pose 스크립트 출력을 서버가 읽는 모양 — 타입 단언 대신 스키마로(REFACTORING_ROADMAP Phase 4, P4-13).
//
// keypoints: 전체 계약(@wr/contracts PoseKeypointsSchema · services/pose-inference/schema/keypoints.schema.json)이
// 아니라 **워커가 읽는 필드만** 담는다. 여분 키는 허용하고, 필수 · 선택 · null 허용은 keypoints.schema.json을
// 따른다(workers/__tests__/poseOutputs.test.ts가 JSON Schema와 대조). 맞지 않으면 기존 추론 오류 경로로 간다.
// probe_device: GPU 감지 결과 두 필드.
import { z } from 'zod';
import { Sha256OrNullSchema } from '@wr/contracts';

const KeypointsPersonSchema = z.object({
  trackId: z.string().nullable(),
  bbox: z.array(z.number()).length(4).nullable(),
}).passthrough();

const KeypointsFrameSchema = z.object({
  timestampMs: z.number().min(0),
  persons: z.array(KeypointsPersonSchema),
}).passthrough();

const KeypointsModelSchema = z.object({
  modelVersion: z.string().min(1),
  detectorSha256: Sha256OrNullSchema,
  poseSha256: Sha256OrNullSchema,
  weightsComplete: z.boolean(),
  preprocessConfigHash: z.string().min(1),
  deviceUsed: z.enum(['cpu', 'cuda']).optional(),
  deviceFallback: z.boolean().optional(),
  fallbackReason: z.string().nullable().optional(),
}).passthrough();

/** 워커가 infer_clip.py 출력(keypoints.json)에서 읽는 부분. */
export const WorkerKeypointsSchema = z.object({
  model: KeypointsModelSchema,
  frames: z.array(KeypointsFrameSchema),
}).passthrough();
export type WorkerKeypoints = z.infer<typeof WorkerKeypointsSchema>;

/** keypoints.json 원문 → 워커가 읽는 모양. 맞지 않으면 코드 없는 오류(작업은 INFERENCE_ERROR로 끝난다). */
export function readKeypointsOutput(raw: string): WorkerKeypoints {
  const parsed = WorkerKeypointsSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) {
    const where = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    throw new Error(`keypoints output does not match the expected shape — ${where}`);
  }
  return parsed.data;
}

/** probe_device.py 출력. */
export const ProbeDeviceOutputSchema = z.object({
  cudaAvailable: z.boolean().optional(),
  providers: z.array(z.string()).optional(),
}).passthrough();

export function parseProbeDeviceOutput(stdout: string): { cudaAvailable: boolean; providers: string[] } {
  const parsed = ProbeDeviceOutputSchema.parse(JSON.parse(stdout));
  return { cudaAvailable: parsed.cudaAvailable === true, providers: parsed.providers ?? [] };
}
