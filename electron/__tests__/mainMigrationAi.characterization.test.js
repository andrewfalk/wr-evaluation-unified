// G7-기타 보강(REFACTORING_ROADMAP Phase 3 P3-11 첫 커밋) — 나머지 IPC를 옮기기 전에, 아직 스냅샷이 없던 두 핸들러를
// 메인 프로세스 그대로(scripts/lib/mainHarness.cjs) 실행해 얼린다.
//  - migration-load-local-data(인트라넷): 관문 사유(토큰 없음·출처), 확인창 취소·계속, 읽어 온 로컬 데이터
//  - analyze-ai(독립형): 요청 검증 문구, 업체별 요청 모양(주소·방법·헤더·본문 구조), 응답에서 꺼낸 글, 업스트림 실패 문구
// main.js를 나누는 PR에서는 바뀌면 안 된다. 갱신은 의도한 변경에서만:
// `npx vitest run -u electron/__tests__/mainMigrationAi.characterization.test.js` + PR에 diff와 이유.
// 픽스처는 지어낸 값이다(API 키는 시험용 글자).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { loadMain, TEST_INTRANET_URL } = require('../../scripts/lib/mainHarness.cjs');

const tempDirs = [];
function tempUserData() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-main-migai-'));
  tempDirs.push(dir);
  return path.join(dir, 'userData');
}
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const goldenJson = (value) => `${JSON.stringify(value, null, 2)}\n`;
const writeJson = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value), 'utf8'); };

/** 독립형이 남긴 로컬 데이터(이관 리더가 읽는 모양). */
function seedLocalData(userDataDir) {
  const dir = path.join(userDataDir, 'wr-eval-data');
  const patient = (id, name) => ({ id, data: { shared: { name }, modules: {}, activeModules: [] } });
  writeJson(path.join(dir, 'index.json'), [{ id: 'p-1', name: '시험환자1' }, { id: 'p-missing', name: '없는 파일' }]);
  writeJson(path.join(dir, 'patients', 'p-1.json'), patient('p-1', '시험환자1'));
  writeJson(path.join(dir, 'patients', 'p-stale.json'), patient('p-stale', '목록에 없는 파일'));
  writeJson(path.join(dir, 'saved', 's-1.json'), { id: 's-1', savedAt: '2026-01-01T00:00:00.000Z', patients: [] });
  writeJson(path.join(dir, 'autosave.json'), { patients: [patient('p-1', '시험환자1')] });
  writeJson(path.join(dir, 'custom-presets.json'), [{ id: 'preset-1' }]);
}

async function migrationCall(h, event) {
  const from = h.log.length;
  const result = await h.invoke('migration-load-local-data', [], event);
  return {
    result: h.normalize(result),
    dialogs: h.log.slice(from).filter((e) => e.type.startsWith('dialog.')),
  };
}

describe('G7-기타 보강 — migration-load-local-data(인트라넷, 골든)', () => {
  it('관문 사유 · 확인창 취소 · 목록이 가리키는 환자가 없으면 막힘 · 온전하면 로컬 데이터를 읽어 돌려준다', async () => {
    const userDataDir = tempUserData();
    seedLocalData(userDataDir);
    const h = loadMain({ target: 'intranet', userDataDir, dialogResponses: [0, 1, 1] });
    await h.ready();
    const out = {};
    out.noToken = await migrationCall(h);
    // 등록 관문(senderFrame)은 통과하지만 sender 페이지 주소가 다른 출처
    out.foreignSenderPage = await migrationCall(h, { sender: { getURL: () => 'https://other.test/' }, senderFrame: { url: `${TEST_INTRANET_URL}/` } });
    h.emit('set-access-token', ['token-1']);
    out.userCanceled = await migrationCall(h);
    // 이관 리더 형식 2(P3-26a): 엄격하게 읽는다 — 목록이 가리키는 환자 파일이 없으면 일부만 내주지 않고 막는다
    out.proceed = await migrationCall(h);
    writeJson(path.join(userDataDir, 'wr-eval-data', 'index.json'), [{ id: 'p-1', name: '시험환자1' }]);
    out.proceedIntact = await migrationCall(h);
    await expect(goldenJson(out)).toMatchFileSnapshot('./__goldens__/main-migration.json');
  });
});

const INPUT = {
  schemaVersion: 1,
  demographics: { ageYears: 52, gender: 'male', heightCm: 170, weightKg: 70, bmi: 24.2, hypertension: false, diabetes: false },
  diagnoses: [],
  jobs: [],
  modules: {},
};
const TEST_KEY = 'k'; // 시험용 글자(실제 키 아님)

/** 업체 요청의 모양(본문은 구조만 — 프롬프트 글은 공유 계약이 정한다). */
function requestShape(req) {
  const body = JSON.parse(req.body.toString('utf8'));
  const structure = (v) => (Array.isArray(v) ? v.map(structure) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, structure(x)])) : typeof v);
  return { url: req.url, method: req.method, headers: req.headers, body: structure(body) };
}

describe('G7-기타 보강 — analyze-ai(독립형, 골든)', () => {
  it('요청 검증 문구 · 업체별 요청 모양 · 응답의 글 · 업스트림 실패 문구', async () => {
    const requests = [];
    let respond = null;
    const h = loadMain({
      target: 'standalone',
      userDataDir: tempUserData(),
      send: async (req) => { requests.push(requestShape(req)); return respond(); },
    });
    await h.ready();
    const call = async (envelope, response) => {
      respond = response ?? (() => { throw new Error('no network expected'); });
      requests.length = 0;
      const result = await h.invoke('analyze-ai', [envelope]);
      return { result, requests: [...requests] };
    };
    const ok = (body) => () => ({ status: 200, body: JSON.stringify(body) });
    // 키는 봉투가 아니라 셸의 저장소에서(P3-25b) — 키를 정하기 전 사례 → 저장소에 정한 뒤 사례
    const out = {
      notObject: await call(null),
      oldShape: await call({ prompt: 'x', systemPrompt: 'y' }),
      disallowedModel: await call({ input: INPUT, model: 'gpt-4o' }),
      noKeyGemini: await call({ input: INPUT, model: 'gemini-2.5-flash' }),
      noKeyDefaultModel: await call({ input: INPUT }),
    };
    for (const provider of ['gemini', 'claude']) expect(await h.invoke('ai-key-set', [{ provider, key: TEST_KEY }])).toMatchObject({ value: { ok: true } });
    Object.assign(out, {
      geminiOk: await call({ input: INPUT, model: 'gemini-2.5-flash' }, ok({ candidates: [{ content: { parts: [{ text: '생각', thought: true }, { text: '분석 ' }, { text: '결과' }] } }] })),
      claudeOk: await call({ input: INPUT, model: 'claude-haiku-4-5-20251001' }, ok({ content: [{ type: 'text', text: '클로드 결과' }] })),
      upstream500: await call({ input: INPUT, model: 'gemini-2.5-flash' }, () => ({ status: 500, body: '{"error":"upstream detail"}' })),
      upstream429: await call({ input: INPUT, model: 'claude-haiku-4-5-20251001' }, () => ({ status: 429, body: '' })),
      shapeError: await call({ input: INPUT, model: 'gemini-2.5-flash' }, ok({ candidates: [] })),
      networkError: await call({ input: INPUT, model: 'gemini-2.5-flash' }, () => { throw new Error('ECONNRESET'); }),
      // 화면이 키를 실어 보내면 저장소에 키가 있어도 거부한다(P3-25b)
      rendererKey: await call({ input: INPUT, model: 'gemini-2.5-flash', apiKey: TEST_KEY }),
    });
    await expect(goldenJson(out)).toMatchFileSnapshot('./__goldens__/main-analyze-ai.json');
  });
});
