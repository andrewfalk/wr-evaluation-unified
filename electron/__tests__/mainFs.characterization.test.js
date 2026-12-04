// G7-fs(REFACTORING_ROADMAP Phase 3 P3-02 · 구간 B P3-24b 갱신) — 독립형 셸의 파일 저장 IPC 16채널을 메인 프로세스 그대로(가짜 electron,
// scripts/lib/mainHarness.cjs) 실행해 반환값과 저장소의 논리 상태를 순서대로 얼린다.
// P3-24b에서 채널이 저장소 파사드(electron/main/fs/storeFacade.js)로 연결되어 골든을 갱신했다(의도한 변경 — 구간 B 계획 2 ~ 5절):
// 암호화 저장소(가짜 safeStorage)와 평문 유지 모드(암호화를 쓸 수 없는 PC) 두 가지, 그리고 옛 평문 데이터가 있는 PC의 첫 실행 이전.
// 디스크를 그대로 적지 않고 논리 상태로 적는다 — 암호문·묶음 이름·기록 시각은 실행마다 다르다:
//   mode·gen·phase(포인터) · items(지금 정본의 항목 — 암호화본은 풀어서) · pending(지연 삭제함의 항목, 묶음 이름 없이) ·
//   legacy(옛 경로에 남은 평문 파일) · archive(보관 목록의 항목) · unresolved(미해결)
// 의도한 변경만 `npx vitest run -u electron/__tests__/mainFs.characterization.test.js` + PR에 diff와 이유.
// 픽스처는 지어낸 값이다(실제 환자 값 없음).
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

const readText = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
const parseOr = (text) => { try { return JSON.parse(text); } catch { return { raw: text }; } };
/** 가짜 safeStorage 봉투를 푼다(scripts/lib/fakeElectron.cjs — 'fake-dpapi:' 앞붙임). */
function openEnvelope(text) {
  try {
    const env = JSON.parse(text);
    const plain = Buffer.from(env.data, 'base64').toString('utf8').replace(/^fake-dpapi:/, '');
    return parseOr(plain);
  } catch {
    return { raw: text };
  }
}
const listFiles = (dir, base = dir) => {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(full, base)); else out.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return out.sort();
};
const itemKeyOf = (rel, ext) => rel.replace(new RegExp(`\\${ext}$`), '').replace(/^custom-presets$/, 'presets');

/** 저장소의 논리 상태(위 머리말). */
function storeSnapshot(userDataDir) {
  const dataDir = path.join(userDataDir, 'wr-eval-data');
  const pointer = parseOr(readText(path.join(dataDir, 'store-pointer.json')) ?? 'null');
  const meta = parseOr(readText(path.join(dataDir, 'store-meta.json')) ?? 'null');
  const out = { mode: pointer?.mode ?? null, gen: pointer?.gen ?? null, phase: pointer?.phase ?? null, items: {}, pending: [], legacy: {}, archive: [], unresolved: meta?.unresolved ?? [] };
  const isData = (rel) => /^(saved|patients)\/[^/]+$/.test(rel) || /^[^/]+$/.test(rel);
  if (pointer?.mode === 'encrypted' && pointer.gen) {
    const genDir = path.join(dataDir, 'secure', `gen-${pointer.gen}`);
    for (const rel of listFiles(genDir)) {
      if (rel.startsWith('pending-delete/')) { out.pending.push(rel.split('/').slice(2).join('/')); continue; }
      if (rel.endsWith('.enc') && isData(rel)) out.items[itemKeyOf(rel, '.enc')] = openEnvelope(readText(path.join(genDir, rel)));
    }
  }
  for (const rel of listFiles(dataDir)) {
    if (/^(secure|plain-archive)\//.test(rel) || /^store-/.test(rel)) continue;
    if (rel.startsWith('pending-delete/')) { out.pending.push(rel.split('/').slice(2).join('/')); continue; }
    const value = parseOr(readText(path.join(dataDir, rel)));
    if (pointer?.mode === 'plain' && rel.endsWith('.json') && isData(rel)) out.items[itemKeyOf(rel, '.json')] = value;
    else out.legacy[rel] = value;
  }
  const manifest = parseOr(readText(path.join(dataDir, 'plain-archive', 'manifest.json')) ?? 'null');
  out.archive = Object.values(manifest?.items ?? {}).map((e) => `${e.srcRel}${e.deletedAt ? ' (지움)' : ''}${e.stray ? ' (stray)' : ''}`).sort();
  out.pending.sort();
  return out;
}

/** 저장소 파일의 자리(모드에 따라 — 깨진 파일 단계용). */
const storeFile = (mode, key) => {
  const [kind, id] = key.split('/');
  const name = kind === 'presets' ? 'custom-presets' : kind;
  if (mode === 'plain') return id ? `wr-eval-data/${name}/${id}.json` : `wr-eval-data/${name}.json`;
  return id ? `wr-eval-data/secure/gen-1/${name}/${id}.enc` : `wr-eval-data/secure/gen-1/${name}.enc`;
};

async function runScenario(steps, { mode = 'encrypted', prepare } = {}) {
  const userDataDir = tempUserData();
  if (prepare) prepare(path.join(userDataDir, 'wr-eval-data'));
  const h = loadMain({ target: 'standalone', userDataDir, encryptionAvailable: () => mode === 'encrypted' });
  await h.ready();
  const rows = [{ step: '시작', snapshot: storeSnapshot(userDataDir) }];
  let previous = JSON.stringify(rows[0].snapshot);
  const snapAfter = () => {
    const now = JSON.stringify(storeSnapshot(userDataDir));
    const out = now === previous ? '변화 없음' : JSON.parse(now);
    previous = now;
    return out;
  };
  for (const step of steps) {
    if (step.write) {
      const file = path.join(userDataDir, storeFile(mode, step.write));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, step.content, 'utf8');
      rows.push({ step: `파일 깨뜨리기 ${step.write}`, snapshot: snapAfter() });
      continue;
    }
    const result = await h.invoke(step.channel, step.args ?? []);
    rows.push({ step: step.label ?? step.channel, channel: step.channel, result: h.normalize(result), snapshot: snapAfter() });
  }
  const pushes = h.log.filter((e) => e.type === 'webContents.send' && e.channel === 'store-status-changed').length;
  return { rows, statusPushes: pushes };
}

const goldenJson = (value) => `${JSON.stringify(value, null, 2)}\n`;

const p1 = patient('p-1', '시험환자1');
const p2 = patient('p-2', '시험환자2');
const p3 = patient('p-3', '시험환자3');
const p4 = patient('p-4', '시험환자4');
const MAIN_STEPS = [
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
  { label: '이전(두 번째 실행): 이미 넘어왔으면 아무것도 하지 않는다', channel: 'fs-migrate', args: [{ savedItems: [savedItem('s-9', '2026-02-09T00:00:00.000Z')], autoSave: null, settings: { theme: 'light' } }] },
  { channel: 'fs-load-all-patients' },
  { label: '새 환자 저장(목록 끝에 더함)', channel: 'fs-save-patient', args: [p3] },
  { label: '기존 환자 저장(목록 자리 그대로 갱신)', channel: 'fs-save-patient', args: [{ ...p1, updatedAt: '2026-03-01T00:00:00.000Z', data: { ...p1.data, shared: { name: '시험환자1-수정' } } }] },
  { channel: 'fs-load-patient', args: ['p-1'] },
  { label: '없는 환자 읽기', channel: 'fs-load-patient', args: ['p-none'] },
  { label: '잘못된 id 읽기', channel: 'fs-load-patient', args: ['../escape'] },
  { label: '잘못된 id 저장', channel: 'fs-save-patient', args: [patient('bad id', '시험환자X')] },
  { label: '환자 삭제(목록을 먼저 고치고 지연 삭제함으로)', channel: 'fs-delete-patient', args: ['p-2'] },
  { label: '없는 환자 삭제', channel: 'fs-delete-patient', args: ['p-none'] },
  { label: '전체 저장(목록에서 빠진 p-3 파일은 남는다)', channel: 'fs-save-all-patients', args: [[p1, p4]] },
  { channel: 'fs-load-all-patients' },
  { label: '전체 저장 중 잘못된 id(아무것도 쓰지 않는다)', channel: 'fs-save-all-patients', args: [[patient('p-5', '시험환자5'), { ...p1, data: { ...p1.data, shared: { name: '시험환자1-바뀜' } } }, patient('bad/id', '시험환자Y')]] },
  { channel: 'fs-save-item', args: [savedItem('s-2', '2026-02-05T00:00:00.000Z', [p4])] },
  { label: '저장 항목 목록(savedAt 내림차순)', channel: 'fs-load-items' },
  { label: '저장 항목 삭제(지연 삭제함으로)', channel: 'fs-delete-item', args: ['s-1'] },
  { label: '없는 저장 항목 삭제', channel: 'fs-delete-item', args: ['s-none'] },
  { channel: 'fs-save-autosave', args: [{ patients: [p4], activeId: 'p-4' }] },
  { channel: 'fs-load-autosave' },
  { label: '자동저장 지우기(지연 삭제함으로)', channel: 'fs-clear-autosave' },
  { label: '자동저장이 없을 때 지우기', channel: 'fs-clear-autosave' },
  { channel: 'fs-load-autosave' },
  { channel: 'fs-save-settings', args: [{ theme: 'light', aiProvider: 'gemini' }] },
  { channel: 'fs-load-settings' },
  { label: '프리셋 저장(배열이 아니면 빈 배열)', channel: 'fs-save-custom-presets', args: [{ not: 'array' }] },
  { channel: 'fs-load-custom-presets' },
  { channel: 'fs-save-custom-presets', args: [[{ id: 'preset-1', name: '시험 프리셋' }]] },
  { channel: 'fs-load-custom-presets' },
  { write: 'saved/broken', content: '{ not json' },
  { label: '읽지 못한 저장 항목은 빼고 미해결로 올린다', channel: 'fs-load-items' },
  { label: '미해결인 저장 항목은 쓰지 않는다', channel: 'fs-save-item', args: [savedItem('broken', '2026-02-06T00:00:00.000Z')] },
  { write: 'index', content: '[{ broken' },
  { label: '읽지 못한 목록 — 빈 목록이 아니라 미해결', channel: 'fs-load-all-patients' },
  { label: '목록이 미해결이면 환자 저장을 하지 않는다', channel: 'fs-save-patient', args: [p3] },
  { channel: 'fs-load-all-patients' },
];

describe('G7-fs — 독립형 파일 저장 16채널(골든)', () => {
  it.each(['encrypted', 'plain'])('저장 → 읽기 → 삭제, 이전(fs-migrate) 첫 실행·두 번째 실행, 읽지 못한 파일 — %s', async (mode) => {
    const out = await runScenario(MAIN_STEPS, { mode });
    // 독립형에 등록된 fs-* 채널(16개)을 모두 지나간다.
    const registered = loadMain({ target: 'standalone', userDataDir: tempUserData() }).channels().handle.filter((c) => c.startsWith('fs-'));
    expect(registered).toHaveLength(16);
    expect([...new Set(out.rows.map((r) => r.channel).filter(Boolean))].sort()).toEqual(registered);
    const file = mode === 'encrypted' ? './__goldens__/main-fs-standalone.json' : './__goldens__/main-fs-standalone-plain.json';
    await expect(goldenJson(out)).toMatchFileSnapshot(file);
  });

  it('이전(fs-migrate)의 다른 경우 — 자동저장 없음, 저장 목록 없음, 잘못된 id는 아무것도 쓰기 전에 거부', async () => {
    const out = {
      noAutoSave: await runScenario([
        { channel: 'fs-migrate', args: [{ savedItems: null, autoSave: null, settings: { theme: 'dark' } }] },
        { channel: 'fs-load-all-patients' },
      ]),
      empty: await runScenario([
        { channel: 'fs-migrate', args: [{}] },
      ]),
      badIdRejectedFirst: await runScenario([
        {
          channel: 'fs-migrate',
          args: [{ savedItems: [savedItem('s-1', '2026-02-01T00:00:00.000Z', [patient('p-1', '시험환자1')]), savedItem('bad id', '2026-02-02T00:00:00.000Z')], autoSave: { patients: [patient('p-2', '시험환자2')] }, settings: { theme: 'dark' } }],
        },
        { label: '거부된 뒤 다시 이전', channel: 'fs-migrate', args: [{ savedItems: [], autoSave: { patients: [patient('p-2', '시험환자2')] }, settings: null }] },
      ]),
    };
    await expect(goldenJson(out)).toMatchFileSnapshot('./__goldens__/main-fs-migrate.json');
  });

  it('옛 평문 데이터가 있는 PC의 첫 실행 — 창을 만들기 전에 암호화 저장소로 옮기고 대조한 원본을 보관한다', async () => {
    const legacy = (dataDir) => {
      const w = (rel, v) => { const f = path.join(dataDir, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2)); };
      w('patients/p-1.json', p1);
      w('patients/p-2.json', p2);
      w('index.json', [{ id: 'p-1', name: '시험환자1', createdAt: '', updatedAt: '' }, { id: 'p-2', name: '시험환자2', createdAt: '', updatedAt: '' }]);
      w('saved/s-1.json', savedItem('s-1', '2026-02-01T00:00:00.000Z', [p1]));
      w('autosave.json', { patients: [p1, p2] });
      w('settings.json', { theme: 'dark' });
      w('custom-presets.json', [{ id: 'preset-1', name: '시험 프리셋' }]);
      fs.writeFileSync(path.join(dataDir, 'saved', 'broken.json'), '{ not json');
    };
    const out = await runScenario([
      { channel: 'fs-load-all-patients' },
      { channel: 'fs-load-items' },
      { label: '미해결(읽지 못한 원본)이 있으면 화면의 localStorage 이전을 막는다', channel: 'fs-migrate', args: [{ savedItems: [savedItem('s-9', '2026-02-09T00:00:00.000Z')] }] },
    ], { prepare: legacy });
    await expect(goldenJson(out)).toMatchFileSnapshot('./__goldens__/main-fs-first-run-migration.json');
  });
});
