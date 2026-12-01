// G7-fs(REFACTORING_ROADMAP Phase 3 P3-02) — 독립형 셸의 파일 저장 IPC 16채널을 메인 프로세스 그대로(가짜 electron,
// scripts/lib/mainHarness.cjs) 실행해 반환값과 디스크 내용을 순서대로 얼린다. 지금 동작을 결함까지 그대로 얼린다
// (예: 깨진 index.json은 빈 목록으로 읽힌다 · fs-save-all-patients는 목록에서 빠진 환자 파일을 지우지 않는다 ·
// fs-migrate는 잘못된 id에서 멈추며 그 전까지 쓴 파일을 남긴다).
// main.js를 나누는 PR에서는 바뀌면 안 된다. 의도한 변경(구간 B의 저장 형식)만
// `npx vitest run -u electron/__tests__/mainFs.characterization.test.js` + PR에 diff와 이유.
// 픽스처는 지어낸 값이다(실제 환자 값 없음). 경로는 <userData>로 바꿔 적는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { loadMain } = require('../../scripts/lib/mainHarness.cjs');

const tempDirs = [];
function tempUserData() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-main-fs-'));
  tempDirs.push(dir);
  return path.join(dir, 'userData');
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const patient = (id, name, extra = {}) => ({
  id, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
  data: { shared: { name }, modules: {}, activeModules: [] }, ...extra,
});
const savedItem = (id, savedAt, patients = []) => ({ id, name: `저장본 ${id}`, savedAt, patients });

/** userData 아래 파일 전부: 상대 경로 → 내용(JSON이면 해석한 값, 아니면 글자 그대로). 빈 폴더는 '<dir>'. */
function diskSnapshot(userDataDir) {
  const out = {};
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
    if (entries.length === 0) out[path.relative(userDataDir, dir).replace(/\\/g, '/')] = '<dir>';
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { walk(full); continue; }
      const rel = path.relative(userDataDir, full).replace(/\\/g, '/');
      const text = fs.readFileSync(full, 'utf8');
      try { out[rel] = JSON.parse(text); } catch { out[rel] = { raw: text }; }
    }
  };
  walk(userDataDir);
  return out;
}

async function runScenario(steps, { prepare } = {}) {
  const userDataDir = tempUserData();
  const h = loadMain({ target: 'standalone', userDataDir });
  await h.ready();
  if (prepare) prepare(userDataDir);
  const rows = [];
  let previousDisk = null;
  // 디스크 내용은 앞 단계와 달라졌을 때만 적는다(같으면 '변화 없음').
  const diskAfterStep = () => {
    const disk = JSON.stringify(diskSnapshot(userDataDir));
    const out = disk === previousDisk ? '변화 없음' : JSON.parse(disk);
    previousDisk = disk;
    return out;
  };
  for (const step of steps) {
    if (step.write) {
      const file = path.join(userDataDir, step.write);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, step.content, 'utf8');
      rows.push({ step: `파일 쓰기 ${step.write}`, disk: diskAfterStep() });
      continue;
    }
    const result = await h.invoke(step.channel, step.args ?? []);
    rows.push({ step: step.label ?? step.channel, channel: step.channel, result: h.normalize(result), disk: diskAfterStep() });
  }
  return rows;
}

const goldenJson = (value) => `${JSON.stringify(value, null, 2)}\n`;

describe('G7-fs — 독립형 파일 저장 16채널(골든)', () => {
  it('저장 → 읽기 → 삭제, 이전(fs-migrate) 첫 실행·두 번째 실행, 깨진 파일의 지금 동작', async () => {
    const p1 = patient('p-1', '시험환자1');
    const p2 = patient('p-2', '시험환자2');
    const p3 = patient('p-3', '시험환자3');
    const p4 = patient('p-4', '시험환자4');
    const rows = await runScenario([
      { label: '빈 폴더에서 환자 목록', channel: 'fs-load-all-patients' },
      { channel: 'fs-load-items' },
      { channel: 'fs-load-autosave' },
      { channel: 'fs-load-settings' },
      { channel: 'fs-load-custom-presets' },
      {
        label: '이전(첫 실행): 저장 목록 + 자동저장 + 설정',
        channel: 'fs-migrate',
        args: [{ savedItems: [savedItem('s-1', '2026-02-01T00:00:00.000Z', [p1])], autoSave: { patients: [p1, p2], activeId: 'p-1' }, settings: { theme: 'dark' } }],
      },
      { label: '이전(두 번째 실행): index.json이 있으면 아무것도 하지 않는다', channel: 'fs-migrate', args: [{ savedItems: [savedItem('s-9', '2026-02-09T00:00:00.000Z')], autoSave: null, settings: { theme: 'light' } }] },
      { channel: 'fs-load-all-patients' },
      { label: '새 환자 저장(목록 끝에 더함)', channel: 'fs-save-patient', args: [p3] },
      { label: '기존 환자 저장(목록 자리 그대로 갱신)', channel: 'fs-save-patient', args: [{ ...p1, updatedAt: '2026-03-01T00:00:00.000Z', data: { ...p1.data, shared: { name: '시험환자1-수정' } } }] },
      { channel: 'fs-load-patient', args: ['p-1'] },
      { label: '없는 환자 읽기', channel: 'fs-load-patient', args: ['p-none'] },
      { label: '잘못된 id 읽기', channel: 'fs-load-patient', args: ['../escape'] },
      { label: '잘못된 id 저장', channel: 'fs-save-patient', args: [patient('bad id', '시험환자X')] },
      { channel: 'fs-delete-patient', args: ['p-2'] },
      { label: '없는 환자 삭제', channel: 'fs-delete-patient', args: ['p-none'] },
      { label: '전체 저장(목록에서 빠진 p-3 파일은 남는다)', channel: 'fs-save-all-patients', args: [[p1, p4]] },
      { channel: 'fs-load-all-patients' },
      { label: '전체 저장 중 잘못된 id(아무것도 쓰지 않는다)', channel: 'fs-save-all-patients', args: [[patient('p-5', '시험환자5'), { ...p1, data: { ...p1.data, shared: { name: '시험환자1-바뀜' } } }, patient('bad/id', '시험환자Y')]] }, // 앞의 유효 항목(새 환자·바뀐 내용)도 쓰지 않는다
      { channel: 'fs-save-item', args: [savedItem('s-2', '2026-02-05T00:00:00.000Z', [p4])] },
      { label: '저장 항목 목록(savedAt 내림차순)', channel: 'fs-load-items' },
      { channel: 'fs-delete-item', args: ['s-1'] },
      { label: '없는 저장 항목 삭제', channel: 'fs-delete-item', args: ['s-none'] },
      { channel: 'fs-save-autosave', args: [{ patients: [p4], activeId: 'p-4' }] },
      { channel: 'fs-load-autosave' },
      { channel: 'fs-clear-autosave' },
      { label: '자동저장이 없을 때 지우기', channel: 'fs-clear-autosave' },
      { channel: 'fs-load-autosave' },
      { channel: 'fs-save-settings', args: [{ theme: 'light', aiProvider: 'gemini' }] },
      { channel: 'fs-load-settings' },
      { label: '프리셋 저장(배열이 아니면 빈 배열)', channel: 'fs-save-custom-presets', args: [{ not: 'array' }] },
      { channel: 'fs-load-custom-presets' },
      { channel: 'fs-save-custom-presets', args: [[{ id: 'preset-1', name: '시험 프리셋' }]] },
      { channel: 'fs-load-custom-presets' },
      { write: 'wr-eval-data/saved/broken.json', content: '{ not json' },
      { label: '깨진 저장 항목은 건너뛴다', channel: 'fs-load-items' },
      { write: 'wr-eval-data/index.json', content: '[{ broken' },
      { label: '깨진 index.json은 빈 목록', channel: 'fs-load-all-patients' },
      { label: '깨진 index.json 위에 저장하면 그 환자 하나짜리 목록이 된다', channel: 'fs-save-patient', args: [p3] },
      { channel: 'fs-load-all-patients' },
    ]);
    // 독립형에 등록된 fs-* 채널(16개)을 모두 지나간다.
    const registered = loadMain({ target: 'standalone', userDataDir: tempUserData() }).channels().handle.filter((c) => c.startsWith('fs-'));
    expect(registered).toHaveLength(16);
    expect([...new Set(rows.map((r) => r.channel).filter(Boolean))].sort()).toEqual(registered);
    await expect(goldenJson(rows)).toMatchFileSnapshot('./__goldens__/main-fs-standalone.json');
  });

  it('이전(fs-migrate)의 다른 경우 — 자동저장 없음, 저장 목록 없음, 잘못된 id에서 멈춤', async () => {
    const out = {
      noAutoSave: await runScenario([
        { channel: 'fs-migrate', args: [{ savedItems: null, autoSave: null, settings: { theme: 'dark' } }] },
        { channel: 'fs-load-all-patients' },
      ]),
      empty: await runScenario([
        { channel: 'fs-migrate', args: [{}] },
      ]),
      badIdStopsMidway: await runScenario([
        {
          channel: 'fs-migrate',
          args: [{ savedItems: [savedItem('s-1', '2026-02-01T00:00:00.000Z', [patient('p-1', '시험환자1')]), savedItem('bad id', '2026-02-02T00:00:00.000Z')], autoSave: { patients: [patient('p-2', '시험환자2')] }, settings: { theme: 'dark' } }],
        },
        { label: '멈춘 뒤 다시 이전(index.json이 없으므로 다시 시도한다)', channel: 'fs-migrate', args: [{ savedItems: [], autoSave: { patients: [patient('p-2', '시험환자2')] }, settings: null }] },
      ]),
    };
    await expect(goldenJson(out)).toMatchFileSnapshot('./__goldens__/main-fs-migrate.json');
  });
});
