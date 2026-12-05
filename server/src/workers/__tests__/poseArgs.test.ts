// pose 스크립트 인자 배열 고정(REFACTORING_ROADMAP Phase 4, P4-12). 빌더로 옮기기 전과 같은 배열이다.
// infer_clip의 config 노브는 videoAnalysisWorker.test.ts의 buildInferArgs 시험이 고정한다.
import path from 'path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config', async () => ({
  default: (await import('../../testing/configMock.js')).testConfig({
    video: { scriptsDir: '/s', python: '/p', poseTier: 'auto', detIntervalSec: 0 },
  }),
}));

import { buildFeatureCalcArgs, buildInferArgs, buildProbeDeviceArgs, buildSampleDetectArgs } from '../poseArgs';
import { buildInferArgs as workerBuildInferArgs } from '../videoAnalysisWorker';

const s = (name: string) => path.join('/s', name);

describe('pose argument arrays (P4-12)', () => {
  it('infer_clip', () => {
    expect(buildInferArgs('/s', '/c.mp4', '/w/kp.json', 12, 'body', 'cpu', null)).toEqual([
      s('infer_clip.py'), '--input', '/c.mp4', '--output', '/w/kp.json',
      '--fps', '12', '--pose-variant', 'body', '--device', 'cpu', '--pose-tier', 'auto',
    ]);
  });

  it('the worker re-exports the same infer_clip builder (existing imports keep working)', () => {
    expect(workerBuildInferArgs).toBe(buildInferArgs);
  });

  it('feature_calc — with and without a target track', () => {
    expect(buildFeatureCalcArgs('/s', '/w/kp.json', '/w/cf.json', null)).toEqual([
      s('feature_calc.py'), '--keypoints', '/w/kp.json', '--output', '/w/cf.json',
    ]);
    expect(buildFeatureCalcArgs('/s', '/w/kp.json', '/w/cf.json', 'track-3')).toEqual([
      s('feature_calc.py'), '--keypoints', '/w/kp.json', '--output', '/w/cf.json', '--target-track', 'track-3',
    ]);
  });

  it('sample_detect — with and without a thumbnail', () => {
    expect(buildSampleDetectArgs('/s', '/c.mp4', '/w/cand.json')).toEqual([
      s('sample_detect.py'), '--input', '/c.mp4', '--output', '/w/cand.json',
    ]);
    expect(buildSampleDetectArgs('/s', '/c.mp4', '/w/cand.json', '/t/thumb.jpg')).toEqual([
      s('sample_detect.py'), '--input', '/c.mp4', '--output', '/w/cand.json', '--thumbnail', '/t/thumb.jpg',
    ]);
  });

  it('probe_device — the script alone', () => {
    expect(buildProbeDeviceArgs('/s')).toEqual([s('probe_device.py')]);
  });
});
