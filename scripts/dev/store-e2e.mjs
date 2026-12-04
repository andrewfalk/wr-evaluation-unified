#!/usr/bin/env node
// scripts/dev/store-e2e.mjs — 독립형 저장소 연결의 끝에서 끝까지 확인(REFACTORING_ROADMAP Phase 3 P3-24b, 구간 B 계획 "검증").
// `npm run check`에는 넣지 않는다 — 저장소 연결을 바꾸는 PR에서 손으로 돌리고 결과를 PR에 적는다.
//
//   npm run build:electron && node scripts/dev/store-e2e.mjs
//
// 개발 실행(`electron .`, 독립형)을 Playwright로 띄운다. **userData는 매번 새 임시 폴더**다 — 띄운 앱의 app.getPath('userData')가
// 그 임시 폴더가 아니면 바로 멈춘다(이 PC의 설치본 데이터를 읽거나 쓰지 않는다). 옛 데이터는 지어낸 값이다.
//   A 새 프로필 + 옛 형식 평문 → 첫 실행(열쇠가 아직 디스크에 없으면 안내 창 → 이번 실행 평문일 수 있다)
//   B 같은 프로필 다시 실행 → 암호화 저장소로 이전 · 목록이 열림 · 보관 폴더
//   C 열쇠가 있는 프로필 + 큰 평문 → 이전 도중 강제 종료 → 다시 실행 → 잃은 것 없음
//   D 개발 실행이 기본 userData 자리(appData\wr-evaluation-unified)를 쓰면 저장소를 열지 않음(잠김 화면 · 데이터 폴더를 만들지 않음)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { _electron as electron } from 'playwright';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const { writeLegacyFixture } = require('../lib/storeFixture.cjs');
if (!fs.existsSync(path.join(REPO, 'dist', 'electron', 'index.html'))) {
  console.error('dist/electron/index.html이 없다 — `npm run build:electron`을 먼저 돌린다.');
  process.exit(2);
}
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-store-e2e-'));
const results = [];
const problems = [];
const note = (name, data) => { results.push({ name, ...data }); console.log(`· ${name}: ${JSON.stringify(data)}`); };
const check = (ok, msg) => { if (!ok) { problems.push(msg); console.log(`  ✗ ${msg}`); } };

async function mainWindowOf(app, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const w of app.windows()) { const u = w.url(); if (u && !u.startsWith('data:') && u !== 'about:blank') return w; }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('메인 창이 뜨지 않았다');
}

/**
 * main.js보다 먼저 실리는 훅(-r): userData가 넘긴 임시 폴더가 아니면 main.js가 아무것도 하기 전에 끝낸다(이 PC의 데이터 보호).
 * hookAppData가 있으면 그 실행의 appData를 임시 폴더로 바꿔 userData가 "기본 자리"와 같아 보이게 한다(실제 기본 자리는 건드리지 않는다).
 */
function guardHook(userDataDir, hookAppData) {
  const hook = path.join(root, `guard-${Math.random().toString(36).slice(2)}.cjs`);
  const lines = [
    "'use strict';",
    "const path = require('path');",
    "const { app } = require('electron');",
  ];
  if (hookAppData) lines.push(`const orig = app.getPath.bind(app); app.getPath = (n) => (n === 'appData' ? ${JSON.stringify(hookAppData)} : orig(n));`);
  lines.push(`if (path.resolve(app.getPath('userData')).toLowerCase() !== ${JSON.stringify(path.resolve(userDataDir).toLowerCase())}) { console.error('[e2e] userData가 임시 폴더가 아니다'); app.exit(3); }`);
  // 실제 메인 프로세스의 pid를 적는다(Playwright가 잡은 프로세스와 다를 수 있다 — 강제 종료는 이 pid의 프로세스 묶음에)
  lines.push(`require('fs').writeFileSync(${JSON.stringify(`${hook}.pid`)}, String(process.pid));`);
  fs.writeFileSync(hook, `${lines.join('\n')}\n`);
  return hook;
}
/** 실제 메인 프로세스 묶음을 강제 종료한다(Windows taskkill /T /F). */
function killTree(pid) {
  try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* 이미 끝남 */ }
}
const e2eEnv = () => { const env = { ...process.env, WR_BUILD_TARGET: 'standalone' }; delete env.NODE_ENV; delete env.WR_INTRANET_URL; return env; };

async function launch(userDataDir, { hookAppData } = {}) {
  const args = ['-r', guardHook(userDataDir, hookAppData), '.', `--user-data-dir=${userDataDir}`];
  const app = await electron.launch({ args, cwd: REPO, env: e2eEnv(), timeout: 60_000 });
  const actual = await app.evaluate(({ app: a }) => a.getPath('userData'));
  if (path.resolve(actual).toLowerCase() !== path.resolve(userDataDir).toLowerCase()) {
    await app.close().catch(() => {});
    throw new Error(`userData가 임시 폴더가 아니다 — 멈춘다 (${actual})`);
  }
  return app;
}
const status = (win) => win.evaluate(() => window.electron.storeGetStatus());
const itemIds = (win) => win.evaluate(async () => (await window.electron.fsLoadItems()).map((i) => i.id).sort());
const patientIds = (win) => win.evaluate(async () => (await window.electron.fsLoadAllPatients()).map((p) => p.id).sort());
const legacyLeft = (dataDir) => (fs.existsSync(path.join(dataDir, 'saved')) ? fs.readdirSync(path.join(dataDir, 'saved')).filter((n) => n.endsWith('.json')) : []);

try {
  // ── A · B ────────────────────────────────────────────────────────────────
  const udA = path.join(root, 'A', 'userData');
  const dataA = path.join(udA, 'wr-eval-data');
  writeLegacyFixture(dataA, { patients: 3, items: 2 });
  let app = await launch(udA);
  let win = await mainWindowOf(app);
  const sA = await status(win);
  note('A 첫 실행', { mode: sA.mode, lockedReason: sA.lockedReason, items: await itemIds(win), patients: await patientIds(win), guideWindows: app.windows().length });
  check(['plain', 'encrypted'].includes(sA.mode), `A: 모드 ${sA.mode}`);
  check(JSON.stringify(await itemIds(win)) === JSON.stringify(['item-1', 'item-2']), 'A: 저장 목록');
  await app.close();
  app = await launch(udA);
  win = await mainWindowOf(app);
  const sB = await status(win);
  note('B 다시 실행', { mode: sB.mode, unresolved: sB.unresolved.length, items: await itemIds(win), patients: await patientIds(win), legacyLeft: legacyLeft(dataA), archive: fs.existsSync(path.join(dataA, 'plain-archive', 'manifest.json')) });
  check(sB.mode === 'encrypted', `B: 모드 ${sB.mode}`);
  check(JSON.stringify(await itemIds(win)) === JSON.stringify(['item-1', 'item-2']), 'B: 저장 목록');
  check(JSON.stringify(await patientIds(win)) === JSON.stringify(['p-1', 'p-2', 'p-3']), 'B: 환자 목록');
  check(legacyLeft(dataA).length === 0, 'B: 옛 경로의 저장 항목이 남음');
  check(fs.existsSync(path.join(dataA, 'plain-archive', 'manifest.json')), 'B: 보관 목록 없음');
  await app.close();

  // ── C 이전 도중 강제 종료 ─────────────────────────────────────────────────
  const udC = path.join(root, 'C', 'userData');
  const dataC = path.join(udC, 'wr-eval-data');
  fs.mkdirSync(udC, { recursive: true });
  fs.copyFileSync(path.join(udA, 'Local State'), path.join(udC, 'Local State')); // 열쇠가 이미 디스크에 있는 프로필
  writeLegacyFixture(dataC, { patients: 40, items: 30 });
  for (let i = 0; i < 6; i += 1) fs.writeFileSync(path.join(dataC, 'saved', `big-${i}.json`), JSON.stringify({ id: `big-${i}`, name: `큰 합성 ${i}`, savedAt: '2026-01-01T00:00:00.000Z', blob: 'x'.repeat(5 * 1024 * 1024) }));
  const expectedItems = fs.readdirSync(path.join(dataC, 'saved')).map((n) => n.replace(/\.json$/, '')).sort();
  const killAfterMs = Number(process.env.WR_E2E_KILL_MS ?? 400);
  const hookC = guardHook(udC);
  const launched = electron.launch({ args: ['-r', hookC, '.', `--user-data-dir=${udC}`], cwd: REPO, env: e2eEnv(), timeout: 60_000 }).catch(() => null);
  const pidDeadline = Date.now() + 30_000;
  while (!fs.existsSync(`${hookC}.pid`) && Date.now() < pidDeadline) await new Promise((r) => setTimeout(r, 20));
  const killedPid = Number(fs.readFileSync(`${hookC}.pid`, 'utf8'));
  await new Promise((r) => setTimeout(r, killAfterMs));
  const pointerAtKill = fs.existsSync(path.join(dataC, 'store-pointer.json')) ? JSON.parse(fs.readFileSync(path.join(dataC, 'store-pointer.json'), 'utf8')).phase : '(없음)';
  killTree(killedPid);
  await launched;
  await new Promise((r) => setTimeout(r, 1500));
  const lockFile = path.join(dataC, 'store.lock');
  const lockContent = fs.existsSync(lockFile) ? fs.readFileSync(lockFile, 'utf8') : '(없음)';
  let killedAlive;
  try { process.kill(killedPid, 0); killedAlive = true; } catch (e) { killedAlive = e.code === 'EPERM'; }
  console.log(`  C 종료 뒤 잠금: ${JSON.stringify({ killedPid, lockText: lockContent.slice(0, 40), killedAlive, claims: fs.existsSync(dataC) ? fs.readdirSync(dataC).filter((n) => n.includes('reclaim')) : [] })}`);
  app = await launch(udC);
  win = await mainWindowOf(app);
  const sC = await status(win);
  console.log(`  C 상태: ${JSON.stringify({ mode: sC.mode, lockedReason: sC.lockedReason, unresolved: sC.unresolved })}`);
  const itemsC = await itemIds(win).catch((e) => [`<${e.message}>`]);
  note('C 강제 종료 뒤 다시 실행', { killAfterMs, pointerAtKill, mode: sC.mode, unresolved: sC.unresolved.map((u) => `${u.kind}/${u.id}:${u.reason}`), items: itemsC.length, expected: expectedItems.length });
  check(JSON.stringify(itemsC) === JSON.stringify(expectedItems), 'C: 저장 목록이 원본과 다름(잃음)');
  await app.close();

  // ── D 개발 실행 보호 ──────────────────────────────────────────────────────
  const appDataD = path.join(root, 'D', 'appData');
  const udD = path.join(appDataD, 'wr-evaluation-unified');
  app = await launch(udD, { hookAppData: appDataD });
  win = await mainWindowOf(app);
  const sD = await status(win);
  await win.waitForFunction(() => document.body.innerText.includes('개발 실행이 설치본의 데이터 폴더'), null, { timeout: 30_000 }).catch(() => {});
  const lockText = await win.evaluate(() => document.body.innerText.includes('개발 실행이 설치본의 데이터 폴더'));
  note('D 기본 userData 개발 실행', { mode: sD.mode, lockedReason: sD.lockedReason, lockScreen: lockText, dataDirCreated: fs.existsSync(path.join(udD, 'wr-eval-data')) });
  check(sD.mode === 'locked' && sD.lockedReason === 'dev_default_userdata', 'D: 잠기지 않음');
  check(lockText, 'D: 잠김 화면 문구가 없음');
  check(!fs.existsSync(path.join(udD, 'wr-eval-data')), 'D: 데이터 폴더를 만듦');
  await app.close();
} catch (err) {
  problems.push(String(err?.stack || err));
  console.error(err);
} finally {
  fs.writeFileSync(path.join(os.tmpdir(), 'wr-store-e2e-result.json'), JSON.stringify({ results, problems }, null, 2));
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* 방금 끝난 프로세스가 잡고 있을 수 있다 */ }
}
console.log(problems.length ? `실패 ${problems.length}건` : '모두 통과');
process.exit(problems.length ? 1 : 0);
