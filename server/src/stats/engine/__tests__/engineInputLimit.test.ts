// P4-14 — 서버는 그 호출의 입력 바이트 상한(assertLimits가 쓰는 값)을 자식 환경 변수 STATS_ENGINE_MAX_INPUT_BYTES로
// 넘긴다. analyze.py는 표준 입력을 그만큼만 읽는다(services/stats-engine/test_input_limit.py). 여기서는
// 변수 값이 Node 쪽 상한과 같은지, 상한과 정확히 같은 크기의 요청이 그대로 전달되는지를 본다.
import { EventEmitter } from 'events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('child_process', () => ({ spawn: vi.fn() }));
vi.mock('../../../config', async () => ({
  default: (await import('../../../testing/configMock.js')).testConfig({
    stats: {
      python: 'python',
      scriptsDir: '/fake/scripts',
      timeoutMs: 5000,
      killGraceMs: 1000,
      maxConcurrency: 1,
      maxConcurrentAnalyzeRequests: 4,
      stdoutMaxBytes: 4096,
      stderrMaxBytes: 4096,
      // Mutable on this mock: the boundary test sets it to the exact payload size.
      maxInputBytes: 1024 * 1024,
      resultTtlHours: 168,
    },
  }),
}));

import { spawn } from 'child_process';
import config from '../../../config';
import {
  runStatsEngine,
  runPredictionStatsEngine,
  buildPredictionEngineRequest,
  StatsEngineInputTooLargeError,
  __resetStatsEngineForTests,
  type StatsEngineRequest,
} from '..';
import { PREDICTION_MAX_INPUT_BYTES } from '../limits';
import { ENGINE_PROTOCOL_VERSION } from '../protocol';

class FakeChildProcess extends EventEmitter {
  stdin = Object.assign(new EventEmitter(), { end: vi.fn(), write: vi.fn() });
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  kill = vi.fn((_signal?: string) => true);
}

const spawnMock = spawn as unknown as ReturnType<typeof vi.fn>;
const DEFAULT_MAX = 1024 * 1024;
const setMaxInputBytes = (n: number) => { (config.stats as { maxInputBytes: number }).maxInputBytes = n; };

// 한글 값이 든 요청 — 바이트 길이(UTF-8)가 글자 수와 다르다.
const req: StatsEngineRequest = {
  variables: [
    { key: 'v1', kind: 'continuous', values: [1, 2, 3] },
    { key: 'v2', kind: 'categorical', values: ['남', '여', '여'] },
  ],
};
const reqBytes = Buffer.byteLength(JSON.stringify({ protocolVersion: ENGINE_PROTOCOL_VERSION, variables: req.variables }), 'utf8');

let fake: FakeChildProcess;

beforeEach(() => {
  __resetStatsEngineForTests();
  spawnMock.mockReset();
  fake = new FakeChildProcess();
  spawnMock.mockReturnValue(fake);
});

afterEach(() => {
  setMaxInputBytes(DEFAULT_MAX);
});

/** 실행을 실패로 끝내고(결과는 보지 않는다) spawn에 넘긴 환경 변수와 stdin 바이트 수를 돌려준다. */
async function runAndCapture(run: () => Promise<unknown>): Promise<{ env: NodeJS.ProcessEnv; stdinBytes: number }> {
  const promise = run();
  fake.stderr.emit('data', Buffer.from('STATS_ENGINE_ERROR {"code":"COMPUTE_ERROR","detail":"x"}\n'));
  fake.emit('close', 1, null);
  await expect(promise).rejects.toThrow();
  expect(spawnMock).toHaveBeenCalledTimes(1);
  const env = (spawnMock.mock.calls[0]![2] as { env: NodeJS.ProcessEnv }).env;
  const [payload, encoding] = fake.stdin.end.mock.calls[0] as [string, string];
  expect(encoding).toBe('utf8');
  return { env, stdinBytes: Buffer.byteLength(payload, 'utf8') };
}

describe('STATS_ENGINE_MAX_INPUT_BYTES (P4-14)', () => {
  it('descriptive: config.stats.maxInputBytes를 넘긴다', async () => {
    const { env, stdinBytes } = await runAndCapture(() => runStatsEngine(req));
    expect(env.STATS_ENGINE_MAX_INPUT_BYTES).toBe(String(DEFAULT_MAX));
    expect(stdinBytes).toBe(reqBytes);
  });

  it('설정 값이 바뀌면 그 값을 넘긴다', async () => {
    setMaxInputBytes(5000);
    const { env } = await runAndCapture(() => runStatsEngine(req));
    expect(env.STATS_ENGINE_MAX_INPUT_BYTES).toBe('5000');
  });

  it('상한과 정확히 같은 크기의 요청은 그대로 보낸다(보낸 바이트 = 넘긴 상한)', async () => {
    setMaxInputBytes(reqBytes);
    const { env, stdinBytes } = await runAndCapture(() => runStatsEngine(req));
    expect(env.STATS_ENGINE_MAX_INPUT_BYTES).toBe(String(reqBytes));
    expect(stdinBytes).toBe(reqBytes);
  });

  it('상한보다 1바이트 크면 실행하지 않는다(Node 쪽 검사 그대로)', async () => {
    setMaxInputBytes(reqBytes - 1);
    await expect(runStatsEngine(req)).rejects.toBeInstanceOf(StatsEngineInputTooLargeError);
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('prediction: 예측 상한(PREDICTION_MAX_INPUT_BYTES)을 넘긴다 — 일반 설정 값이 아니다', async () => {
    const request = buildPredictionEngineRequest({
      y: [1, 0, 1, 0],
      x: [[1], [2], [3], [4]],
      columnNames: ['x1'],
      groups: ['p1', 'p2', 'p3', 'p4'],
      outerFoldAssignment: new Map([[1, new Map([['p1', 0], ['p2', 1], ['p3', 0], ['p4', 1]])]]),
      outerFoldCount: 2,
    });
    const { env, stdinBytes } = await runAndCapture(() => runPredictionStatsEngine(request));
    expect(env.STATS_ENGINE_MAX_INPUT_BYTES).toBe(String(PREDICTION_MAX_INPUT_BYTES));
    expect(PREDICTION_MAX_INPUT_BYTES).not.toBe(DEFAULT_MAX);
    expect(stdinBytes).toBeLessThanOrEqual(PREDICTION_MAX_INPUT_BYTES);
  });
});
