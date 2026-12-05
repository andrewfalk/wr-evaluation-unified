// pose 추론 스크립트(services/pose-inference)를 띄우는 인자 — 한 곳(REFACTORING_ROADMAP Phase 4, P4-12).
//
// 서버가 pose Python을 띄우는 호출은 모두 이 모듈의 빌더로 인자를 만든다(구조 시험
// process/__tests__/poseArgsRatchet.test.ts — 스크립트 파일 이름 문자열은 이 파일에만 있다). 빌더가 내는 플래그와
// 서버가 허용하는 값이 각 스크립트의 argparse 정의(플래그 · required · choices)와 맞는지는
// workers/__tests__/poseArgs.argparse.test.ts가 Python 소스를 읽어 대조한다(Python 실행 없이).
import path from 'path';
import { InferenceDeviceSchema } from '@wr/contracts';
import config from '../config';
import { VIDEO_POSE_TIERS } from '../config/schema';

/** services/pose-inference의 스크립트 파일 이름. */
export const POSE_SCRIPTS = {
  infer: 'infer_clip.py',
  featureCalc: 'feature_calc.py',
  sampleDetect: 'sample_detect.py',
  probeDevice: 'probe_device.py',
} as const;

/** 추론 디바이스(조직 설정) — infer_clip.py `--device`의 choices 안. */
export const POSE_DEVICES = InferenceDeviceSchema.options;
export type PoseDevice = (typeof POSE_DEVICES)[number];

/** 운영에서 허용하는 pose 티어(config VIDEO_POSE_TIER) — infer_clip.py `--pose-tier`의 choices 안('high'는 개발 CLI 전용). */
export const SERVER_POSE_TIERS = VIDEO_POSE_TIERS;

/** pose variant — infer_clip.py `--pose-variant`의 choices(POSE_VARIANTS dict의 키) 안. */
export const POSE_VARIANTS = ['body', 'wholebody'] as const;
export type PoseVariant = (typeof POSE_VARIANTS)[number];

// infer_clip spawn 인자 조립 — 테스트로 고정(config 노브 --pose-tier/--det-interval-sec 전달 누락 방지).
export function buildInferArgs(
  scripts: string, clipPath: string, kpPath: string, fps: number, poseVariant: string, device: string,
  framesDir?: string | null,
): string[] {
  const args = [path.join(scripts, POSE_SCRIPTS.infer), '--input', clipPath, '--output', kpPath,
    '--fps', String(fps), '--pose-variant', poseVariant, '--device', device,
    // pose 티어(6.0-14): standard|auto만 운영 허용(config가 검증). 티어 결정은 python이 device와 함께 해석.
    '--pose-tier', config.video.poseTier];
  // det 빈도 감소(6.0-15): 활성(>0)일 때만 전달 — 미전달이면 python이 feature_config 기본(0=off) 사용.
  if (config.video.detIntervalSec > 0) args.push('--det-interval-sec', String(config.video.detIntervalSec));
  // overlay 검수 게이트(privacy 예외): 샘플 프레임을 frameIndex별 JPEG로 저장(infer_clip best-effort).
  if (framesDir) args.push('--frames-dir', framesDir);
  return args;
}

/** feature_calc: keypoints → clip_features. 선택 박스를 트랙에 매핑했으면 그 트랙만 계산한다. */
export function buildFeatureCalcArgs(scripts: string, kpPath: string, cfPath: string, targetTrack?: string | null): string[] {
  const args = [path.join(scripts, POSE_SCRIPTS.featureCalc), '--keypoints', kpPath, '--output', cfPath];
  if (targetTrack) args.push('--target-track', targetTrack);
  return args;
}

/** sample_detect: 대표 프레임의 사람 박스 후보. 썸네일 경로를 주면 대표 프레임 썸네일도 만든다(부가기능). */
export function buildSampleDetectArgs(scripts: string, clipPath: string, outPath: string, thumbnailPath?: string): string[] {
  const args = [path.join(scripts, POSE_SCRIPTS.sampleDetect), '--input', clipPath, '--output', outPath];
  if (thumbnailPath) args.push('--thumbnail', thumbnailPath);
  return args;
}

/** probe_device: GPU 감지(인자 없음). */
export function buildProbeDeviceArgs(scripts: string): string[] {
  return [path.join(scripts, POSE_SCRIPTS.probeDevice)];
}
