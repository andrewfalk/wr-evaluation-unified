// G7-기타: EMR 3채널(REFACTORING_ROADMAP Phase 3 P3-03) — emr-inject · emr-extract-record · emr-extract-consultation을
// 메인 프로세스 그대로(scripts/lib/mainHarness.cjs, 가짜 child_process·가짜 audit) 실행해 얼린다:
// 헬퍼 실행 인자·옵션·표준 입력으로 넘긴 요청(P3-20 — 그 전에는 임시 파일), 결과 모양(성공·실패·시간 초과·파싱 실패·출력 없음·실행 오류·실행 파일 없음),
// 감사 기록 호출(행위자 맥락 포함), emrGate의 출처 검사와 승인 상태별 문구.
// main.js를 나누는 PR에서는 바뀌면 안 된다. 의도한 변경은 EMR 전달 방식(P3-20)의 실행 인자·임시 파일 항목뿐 —
// `npx vitest run -u electron/__tests__/mainEmr.characterization.test.js` + PR에 diff와 이유.
// 픽스처는 지어낸 값이다(실제 환자 값 없음).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { loadMain, TEST_INTRANET_URL } = require('../../scripts/lib/mainHarness.cjs');

const tempDirs = [];
function tempRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-main-emr-'));
  tempDirs.push(dir);
  return dir;
}
beforeEach(() => {
  // 헬퍼 실패 진단 로그(console.warn/error)는 기록하지 않는다 — 화면이 받는 값과 감사 호출만 얼린다.
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const INJECT = { patientNo: 'T-0001', diagnosis: '시험 진단명', assessment: '시험 소견 "따옴표"\n둘째 줄' };
const INJECT_WITH_SOURCE = { ...INJECT, _source: 'edited' }; // 감사 기록용 표식 — 헬퍼에는 넘기지 않는다

const killed = () => Object.assign(new Error('Command failed: timeout'), { killed: true, code: null });
const spawnError = () => Object.assign(new Error('spawn UNKNOWN'), { code: 'UNKNOWN' });
const HELPER_OUTCOMES = {
  success: () => ({ stdout: JSON.stringify({ success: true, message: 'ok', filled: 3 }) }),
  helperFailure: () => ({ stdout: JSON.stringify({ success: false, message: 'EMR 창을 찾지 못했습니다', candidateWindows: ['w1'], debugSummary: 's' }), stderr: 'diag' }),
  timeout: () => ({ error: killed(), stdout: '' }),
  timeoutWithOutput: () => ({ error: killed(), stdout: JSON.stringify({ success: false, message: 'partial' }) }),
  parseError: () => ({ stdout: 'not json', stderr: 'warn line' }),
  startupError: () => ({ error: spawnError(), stdout: '', stderr: 'cannot start' }),
  noOutputWithStderr: () => ({ stdout: '', stderr: 'only stderr' }),
  noOutput: () => ({ stdout: '', stderr: '' }),
};

/**
 * @param {{ target: 'intranet'|'standalone', helper?: boolean, outcome?: keyof HELPER_OUTCOMES, gate?: object, platform?: string }} opts
 */
async function setup({ target, helper = true, outcome = 'success', gate, platform }) {
  const root = tempRoot();
  const resourcesPath = path.join(root, 'resources');
  if (helper) {
    fs.mkdirSync(path.join(resourcesPath, 'emr-helper'), { recursive: true });
    fs.writeFileSync(path.join(resourcesPath, 'emr-helper', 'EmrHelper.exe'), '');
  }
  const h = loadMain({
    target,
    userDataDir: path.join(root, 'userData'),
    isPackaged: true,
    resourcesPath,
    platform,
    execFile: () => HELPER_OUTCOMES[outcome](),
    audit: gate ? { gate } : undefined,
  });
  if (target === 'standalone') await h.ready();
  return h;
}

/** 한 번 부르고: 반환값 + 그 사이의 기록(헬퍼 실행·감사) + 실행 인자로 넘긴 파일이 남았는지. */
async function call(h, channel, args, event) {
  const from = h.log.length;
  const result = await h.invoke(channel, args, event);
  const log = h.log.slice(from).filter((e) => e.type.startsWith('child_process') || e.type.startsWith('audit.'));
  const argFiles = log.flatMap((e) => e.argFiles ?? []);
  return stabilize({
    result: h.normalize(result),
    log,
    ...(argFiles.length ? { argFilesRemainAfterCall: argFiles.map((f) => fs.existsSync(f.path.replace('<tmp>', os.tmpdir()))) } : {}),
  });
}

// 임시 파일 이름의 시각(Date.now)은 PC·실행마다 다르다.
const stabilize = (value) => JSON.parse(JSON.stringify(value).replace(/emr-inject-\d+\.json/g, 'emr-inject-<time>.json'));
const goldenJson = (value) => `${JSON.stringify(value, null, 2)}\n`;

describe('G7-기타 — EMR 3채널(골든)', () => {
  it('인트라넷: 헬퍼 결과 모양별 응답 · 임시 파일 · 감사 기록', async () => {
    const out = {};
    for (const outcome of Object.keys(HELPER_OUTCOMES)) {
      const h = await setup({ target: 'intranet', outcome });
      out[outcome] = {
        inject: await call(h, 'emr-inject', [outcome === 'success' ? INJECT_WITH_SOURCE : INJECT]),
        extractRecord: await call(h, 'emr-extract-record', ['T-0001', '2026-01-15']),
        extractConsultation: await call(h, 'emr-extract-consultation', []),
      };
    }
    {
      const h = await setup({ target: 'intranet', helper: false });
      out.helperMissing = {
        inject: await call(h, 'emr-inject', [INJECT]),
        extractRecord: await call(h, 'emr-extract-record', ['T-0001', undefined]),
        extractConsultation: await call(h, 'emr-extract-consultation', []),
      };
    }
    {
      const h = await setup({ target: 'intranet' });
      out.emptyPatientNo = {
        inject: await call(h, 'emr-inject', [{ diagnosis: '번호 없음' }]),
        extractRecord: await call(h, 'emr-extract-record', ['', '']),
      };
      out.unknownSourceMarker = await call(h, 'emr-inject', [{ ...INJECT, _source: 'something-else' }]);
    }
    {
      const h = await setup({ target: 'intranet', platform: 'linux' });
      out.notWindows = {
        inject: await call(h, 'emr-inject', [INJECT]),
        extractRecord: await call(h, 'emr-extract-record', ['T-0001', '2026-01-15']),
        extractConsultation: await call(h, 'emr-extract-consultation', []),
      };
    }
    await expect(goldenJson(out)).toMatchFileSnapshot('./__goldens__/main-emr-intranet.json');
  });

  it('인트라넷: emrGate — 출처 거부(감사 기록) · 승인 상태별 문구', async () => {
    const out = {};
    {
      // 등록 관문(senderFrame)은 통과하지만 sender 페이지 주소가 다른 출처인 경우 — emrGate가 거부하고 감사를 남긴다.
      const h = await setup({ target: 'intranet' });
      const event = { sender: { getURL: () => 'https://other.test/' }, senderFrame: { url: `${TEST_INTRANET_URL}/` } };
      out.originRejected = {
        inject: await call(h, 'emr-inject', [INJECT], event),
        extractRecord: await call(h, 'emr-extract-record', ['T-0001', '2026-01-15'], event),
        extractConsultation: await call(h, 'emr-extract-consultation', [], event),
      };
      // 등록 관문에서 거부되는 경우(핸들러 본문에 닿지 않는다).
      const foreign = { sender: { getURL: () => 'https://other.test/' }, senderFrame: { url: 'https://other.test/' } };
      out.registrarRejected = await call(h, 'emr-inject', [INJECT], foreign);
    }
    for (const reason of ['pending', 'revoked', 'other_org', 'org_unconfirmed', 'unregistered', 'something_new']) {
      const h = await setup({ target: 'intranet', gate: { allowed: false, reason } });
      out[`gate_${reason}`] = {
        inject: await call(h, 'emr-inject', [INJECT]),
        extractRecord: await call(h, 'emr-extract-record', ['T-0001', '2026-01-15']),
        extractConsultation: await call(h, 'emr-extract-consultation', []),
      };
    }
    await expect(goldenJson(out)).toMatchFileSnapshot('./__goldens__/main-emr-gate.json');
  });

  it('독립형: 같은 헬퍼 실행, 출처 검사·승인·감사 기록 없음', async () => {
    const out = {};
    for (const outcome of ['success', 'timeout', 'parseError']) {
      const h = await setup({ target: 'standalone', outcome });
      out[outcome] = {
        inject: await call(h, 'emr-inject', [INJECT_WITH_SOURCE]),
        extractRecord: await call(h, 'emr-extract-record', ['T-0001', '2026-01-15']),
        extractConsultation: await call(h, 'emr-extract-consultation', []),
      };
    }
    await expect(goldenJson(out)).toMatchFileSnapshot('./__goldens__/main-emr-standalone.json');
  });
});
