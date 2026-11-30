#!/usr/bin/env node
// "이 브라우저에 저장된 데이터 삭제" 실제 브라우저 두 탭 확인(REFACTORING_ROADMAP Phase 2 게이트 D P2-98e) — 서버 없이 `vite preview`로
// 띄운 빌드(dist/web)를 Playwright(헤드리스 Chromium)의 **한 브라우저 컨텍스트**(같은 저장소·같은 Web Locks·같은 BroadcastChannel)에서
// 여러 탭으로 연다. 네이티브 확인창은 잡아 두었다가 나중에 답해 "확인창에 머무는 사이 다른 탭이 삭제" 순서를 만든다.
// `npm run check`에는 넣지 않는다(실제 브라우저·빌드가 필요).
//
// 빌드 두 가지에서 각각 돌린다:
//   기본 빌드:      npm run build:web
//                   node scripts/tier3/local-data-clear-two-tab.mjs
//   인트라넷 빌드:  (PowerShell) $env:VITE_DEFAULT_INTEGRATION_MODE='intranet'; npm run build:web; Remove-Item Env:VITE_DEFAULT_INTEGRATION_MODE
//                   (bash)       VITE_DEFAULT_INTEGRATION_MODE=intranet npm run build:web
//                   node scripts/tier3/local-data-clear-two-tab.mjs --intranet
// 옵션: --port <n>(기본 4181) · --url <주소>(이미 떠 있는 preview를 쓴다) · --wait-ms <n>(시나리오 1에서 자동저장 최대 주기를 넘겨
//       기다리는 시간, 기본 65000) · --only <1,2,3a,…>(일부 시나리오만).
// 시나리오(계획 "실제 두 탭 스크립트의 시나리오"):
//   1  A·B가 같은 환자 목록 → A 삭제 → B가 스스로 새로고침해 빈 화면 · 자동저장 최대 주기를 넘겨도 관리 키가 다시 생기지 않음
//   2  B가 덮어쓰기 확인창을 띄운 채 → A 삭제 → 새 탭 C가 환자를 만들어 저장 → B "확인": 삭제 전 환자가 나타나지 않고 C의 저장본이 남음
//   3a B가 복원 확인창을 띄운 채 → A 삭제 → C의 새 자동저장 → B "확인": 삭제 전 환자가 그려지지 않음 · C의 자동저장 남음
//   3b 같은 순서에서 B "취소": C의 새 자동저장이 남음
//   4  옛 번들 흉내(태그 없이 직접 setItem): 삭제 뒤에 쓴 기록은 다음 부팅에서 복원되지 않음
//   5  삭제 도중 닫힌 흉내(표식과 같은 id의 세대 키 + 설정 남김) → 새 탭: 설정이 지워지고 표식이 없음
//   6  (인트라넷 빌드만) 로컬 모드로 전환해 작업 → 삭제 → 로그인 화면 · 미저장 초안이 있는 낡은 탭도 경고 없이 새로고침
//   측정(실패 조건 아님): 확인창에서 돌아온 직후 다른 탭의 변경이 같은 태스크에서 보이는지, 공유 잠금을 거친 뒤에는 보이는지
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const INTRANET = args.includes('--intranet');
const PORT = Number(opt('--port', '4181'));
const GIVEN_URL = opt('--url', null);
const WAIT_MS = Number(opt('--wait-ms', '65000'));
const ONLY = opt('--only', null)?.split(',') ?? null;
const REPEAT_3A = Number(opt('--repeat-3a', '10'));

const K = {
  autoSave: 'wrEvalUnifiedAutoSave', savedItems: 'wrEvalUnifiedSavedItems', legacy: 'wrEvaluationSavedItems',
  settings: 'wrEvalUnifiedSettings', presets: 'wrEvalUnifiedCustomPresets', session: 'wrEvalUnifiedAuthSession',
  epoch: 'wrEvalUnifiedLocalDataEpoch', pending: 'wrEvalUnifiedLocalDataPending',
};
const MANAGED = [K.autoSave, K.savedItems, K.legacy, K.settings, K.presets, K.session];
const DELETE_BUTTON = '이 브라우저에 저장된 데이터 삭제';
const DONE_TEXT = '이 브라우저에 저장된 데이터를 삭제했습니다. 화면을 새로 고칩니다.';
const LOCK_TIMEOUT_TEXT = '이 브라우저의 다른 탭·창이 응답하지 않아 삭제하지 못했습니다. 다른 탭·창에 떠 있는 확인창을 닫거나 그 탭을 닫은 뒤 다시 시도하세요. 삭제된 것은 없습니다.';
const golden = JSON.parse(readFileSync(path.join(ROOT, 'src', 'core', 'fixtures', 'goldenPatients.json'), 'utf8'));
const [KIM, LEE] = golden;
const KIM_NAME = KIM.data.shared.name;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── preview ───────────────────────────────────────────────────────────────────────────────

async function isServing(url) {
  try {
    const res = await fetch(url);
    return res.ok;
  } catch {
    return false;
  }
}

async function startPreview(port) {
  if (!existsSync(path.join(ROOT, 'dist', 'web', 'index.html'))) throw new Error('dist/web이 없다 — 먼저 npm run build:web');
  const url = `http://localhost:${port}/`;
  if (await isServing(url)) throw new Error(`포트 ${port}에 이미 서버가 있다 — --port로 다른 포트를 주거나 --url을 쓴다`);
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [viteBin, 'preview', '--outDir', 'dist/web', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = new Promise((resolve) => { child.once('exit', resolve); });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  for (let i = 0; i < 150; i += 1) {
    if (child.exitCode !== null) throw new Error(`vite preview가 끝났다:\n${output.trim()}`);
    if (await isServing(url)) return { url, child, exited };
    await sleep(200);
  }
  throw new Error(`vite preview가 뜨지 않았다:\n${output.trim()}`);
}

async function stopPreview(preview) {
  if (!preview?.child || preview.child.exitCode !== null) return;
  if (process.platform === 'win32') {
    try { execFileSync('taskkill', ['/pid', String(preview.child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* 이미 끝남 */ }
  } else {
    preview.child.kill('SIGTERM');
  }
  await Promise.race([preview.exited, sleep(5000)]);
}

// ── 탭 ────────────────────────────────────────────────────────────────────────────────────

// 탭 하나 — 네이티브 대화상자를 정책대로 답하거나 잡아 둔다(hold). 본 대화상자·새로고침 횟수·화면에 나타난 글자를 기록한다.
class Tab {
  constructor(name, page) {
    this.name = name;
    this.page = page;
    this.dialogs = [];
    this.held = [];
    this.policy = () => 'accept';
    this.loads = 0;
    this.seen = [];
    page.on('dialog', (dialog) => {
      this.dialogs.push({ type: dialog.type(), message: dialog.message() });
      const decision = this.policy(dialog);
      if (decision === 'hold') this.held.push(dialog);
      else if (decision === 'dismiss') void dialog.dismiss().catch(() => {});
      else void dialog.accept().catch(() => {});
    });
    page.on('load', () => { this.loads += 1; });
    this.errors = [];
    page.on('pageerror', (e) => { this.errors.push(String(e.message).slice(0, 120)); });
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') this.errors.push(`${m.type()}: ${m.text().slice(0, 120)}`); });
  }

  async watchText(text) {
    // 문서마다 시작 시각(performance.timeOrigin)으로 구분한다 — 새로고침 횟수(load 이벤트)는 새 문서가 load 전에 그린 것과 섞인다.
    this.docs = [];
    this.seenText = [];
    await this.page.exposeFunction('__wrSeenText', (doc, around) => { this.seen.push(doc); this.seenText.push(around); });
    await this.page.exposeFunction('__wrDocStart', (doc) => { this.docs.push(doc); });
    await this.page.addInitScript((needle) => {
      window.__wrDocStart?.(performance.timeOrigin);
      const check = () => {
        const text = document.body?.innerText ?? '';
        const at = text.indexOf(needle);
        if (at >= 0) window.__wrSeenText?.(performance.timeOrigin, text.slice(Math.max(0, at - 60), at + 40));
      };
      new MutationObserver(check).observe(document, { subtree: true, childList: true, characterData: true });
    }, text);
  }

  async waitForHeld(match, timeout = 15_000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const dialog = this.held.find((d) => d.message().includes(match));
      if (dialog) return dialog;
      await sleep(50);
    }
    throw new Error(`${this.name}: "${match}" 확인창이 뜨지 않았다`);
  }

  async waitForReloadAfter(loadsBefore, timeout = 15_000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (this.loads > loadsBefore) return;
      await sleep(50);
    }
    throw new Error(`${this.name}: 새로고침되지 않았다`);
  }
}

let openTabs = [];

// 시나리오가 끝났는데 아직 답하지 않은 확인창 — 닫아 둔다(남겨 두면 그 탭이 멈춰 컨텍스트를 닫지 못한다).
async function releaseHeld() {
  for (const tab of openTabs) {
    tab.policy = () => 'dismiss';
    for (const dialog of tab.held.splice(0)) await dialog.dismiss().catch(() => {});
  }
}

// expectDialog: 뜨자마자 확인창을 잡을 탭 — 잡힌 동안 페이지가 멈추므로 첫 화면을 기다리지 않는다(인트라넷 빌드면 로컬 전환만 누른다).
async function openTab(context, name, url, { setup, expectDialog = false } = {}) {
  const page = await context.newPage();
  const tab = new Tab(name, page);
  openTabs.push(tab);
  if (setup) await setup(tab);
  await page.goto(url);
  if (!expectDialog) await enterLocal(tab);
  else if (INTRANET) {
    const toLocal = page.getByRole('button', { name: /로컬 모드로 전환/ });
    await toLocal.waitFor();
    void toLocal.click().catch(() => {});
  }
  return tab;
}

// 첫 화면까지 — 인트라넷 빌드는 첫 화면(로그인 화면, 서버 없이 띄우면 "서버 연결 실패" 화면 — 둘 다 "로컬 모드로 전환" 버튼이
// 있다)에서 로컬 모드로 전환한다(로컬 모드는 메모리에만 있어 새로고침하면 다시 첫 화면).
const intranetEntry = (page) => page.getByRole('button', { name: /로컬 모드로 전환/ });

async function enterLocal(tab) {
  const { page } = tab;
  const login = intranetEntry(page);
  const landing = page.getByRole('button', { name: '+ 새환자' });
  const list = page.getByText(/^환자 목록 \(\d+\)$/);
  await Promise.race([login.waitFor(), landing.waitFor(), list.waitFor()]);
  if (await login.isVisible()) {
    if (!INTRANET) throw new Error('인트라넷 첫 화면이 떴다 — 인트라넷 빌드면 --intranet을 준다');
    await login.click();
    await Promise.race([landing.waitFor(), list.waitFor()]);
  } else if (INTRANET) {
    throw new Error('인트라넷 첫 화면이 아니다 — 기본 빌드면 --intranet을 빼고 돌린다');
  }
}

async function storageOf(tab) {
  return tab.page.evaluate((keys) => Object.fromEntries(keys.map((k) => [k, localStorage.getItem(k)])), Object.values(K));
}

async function managedLeft(tab) {
  return tab.page.evaluate((keys) => keys.filter((k) => localStorage.getItem(k) !== null), MANAGED);
}

async function seed(tab, entries) {
  await tab.page.evaluate((pairs) => { for (const [k, v] of pairs) localStorage.setItem(k, v); }, Object.entries(entries));
}

async function clickDelete(tab) {
  const { page } = tab;
  await page.getByRole('button', { name: '설정', exact: true }).first().click();
  await page.getByRole('button', { name: DELETE_BUTTON }).click();
}

async function loadTestData(tab) {
  await tab.page.getByRole('button', { name: '테스트', exact: true }).click();
  await tab.page.getByText(/^환자 목록 \(27\)$/).waitFor();
}

async function waitFor(fn, message, timeout = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return;
    await sleep(100);
  }
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const settingsSeed = JSON.stringify({ autoSaveInterval: 15, hospitalName: '시험 병원' });
const autoSaveSeed = (patients) => JSON.stringify({ savedAt: new Date().toISOString(), patients });

// ── 시나리오 ───────────────────────────────────────────────────────────────────────────────

async function scenario1(context, url) {
  const a = await openTab(context, 'A', url);
  await seed(a, { [K.settings]: settingsSeed, [K.autoSave]: autoSaveSeed([KIM, LEE]) });
  await a.page.reload();
  await enterLocal(a);
  await a.page.getByText(/^환자 목록 \(2\)$/).waitFor();
  // A가 복원을 수락하면 저장본을 지운다 — A의 자동저장(15초)이 다시 쓴 뒤 B를 연다(B도 같은 목록을 복원).
  await waitFor(async () => (await storageOf(a))[K.autoSave] !== null, 'A: 자동저장이 다시 생기지 않았다', 30_000);
  const b = await openTab(context, 'B', url);
  await b.page.getByText(/^환자 목록 \(2\)$/).waitFor();
  const bLoads = b.loads;
  await clickDelete(a);
  await b.waitForReloadAfter(bLoads);
  assert(a.dialogs.some((d) => d.message === DONE_TEXT), 'A: 완료 안내가 없다');
  // 새로고침 뒤 첫 화면 — 인트라넷 빌드는 첫 화면에 머문다(로컬로 다시 전환하면 그 전환이 기본 설정·로컬 세션을 새로 쓴다).
  if (INTRANET) await intranetEntry(b.page).waitFor();
  else await enterLocal(b);
  assert(await b.page.getByText(/^환자 목록 \(\d+\)$/).count() === 0, 'B: 새로고침 뒤에도 환자 목록이 있다');
  assert((await managedLeft(b)).length === 0, `삭제 직후 관리 키가 남았다: ${await managedLeft(b)}`);
  await sleep(WAIT_MS);
  const left = await managedLeft(b);
  assert(left.length === 0, `자동저장 최대 주기 뒤 관리 키가 다시 생겼다: ${left}`);
}

async function scenario2(context, url) {
  const a = await openTab(context, 'A', url);
  await seed(a, {
    [K.settings]: settingsSeed,
    [K.savedItems]: JSON.stringify([{ id: 's1', name: '삭제 전 저장본', count: 1, savedAt: new Date().toISOString(), patients: [KIM] }]),
  });
  const b = await openTab(context, 'B', url, { setup: (t) => t.watchText(KIM_NAME) });
  b.policy = (d) => (d.message().includes('덮어쓰시겠습니까') ? 'hold' : 'accept');
  await b.page.getByRole('button', { name: '불러오기', exact: true }).click();
  // 클릭이 띄운 확인창을 잡아 두면 클릭 명령도 끝나지 않는다 — 시작만 하고 잡힌 확인창을 기다린다.
  const overwriteClick = b.page.locator('.saved-item', { hasText: '삭제 전 저장본' }).getByRole('button', { name: '덮어쓰기' }).click().catch(() => {});
  const held = await b.waitForHeld('덮어쓰시겠습니까');
  await clickDelete(a);
  await waitFor(async () => a.dialogs.some((d) => d.message === DONE_TEXT), 'A: 완료 안내가 없다');
  const c = await openTab(context, 'C', url);
  await loadTestData(c);
  await c.page.getByRole('button', { name: '저장', exact: true }).first().click();
  await c.page.locator('.save-modal input').first().fill('C의 저장본');
  await c.page.getByRole('button', { name: '새로 저장' }).click();
  await waitFor(async () => c.dialogs.some((d) => d.message.startsWith('저장됨')), 'C: 저장되지 않았다');
  b.seen.length = 0;
  const bLoads = b.loads;
  const bDoc = b.docs.at(-1); // 확인을 누를 문서
  await held.accept();
  await overwriteClick;
  await b.waitForReloadAfter(bLoads);
  assert(!b.seen.includes(bDoc), `B: 확인 뒤 삭제 전 환자가 화면에 그려졌다(문서 ${bDoc}, 본 문서 ${JSON.stringify(b.seen)}, 문서들 ${JSON.stringify(b.docs)}, 글자 ${JSON.stringify(b.seenText.slice(0, 2))})`);
  const d = await openTab(context, 'D', url);
  await d.page.getByRole('button', { name: '불러오기', exact: true }).click();
  await d.page.locator('.saved-item', { hasText: 'C의 저장본' }).waitFor();
  assert(await d.page.locator('.saved-item', { hasText: '삭제 전 저장본' }).count() === 0, 'D: 삭제 전 저장본이 불러오기에 나타났다');
}

async function scenario3(context, url, answer) {
  const a = await openTab(context, 'A', url);
  await seed(a, { [K.settings]: settingsSeed, [K.autoSave]: autoSaveSeed([KIM]) });
  await a.page.reload(); // A는 저장본으로 시작(복원 수락) — 복원은 저장본을 지우므로 A의 자동저장(15초)이 다시 쓴 뒤 B를 연다
  await enterLocal(a);
  await a.page.getByText(/^환자 목록 \(1\)$/).waitFor();
  await waitFor(async () => (await storageOf(a))[K.autoSave] !== null, 'A: 자동저장이 다시 생기지 않았다', 30_000);
  // (B가 확인창을 잡고 있는 동안에는 기존 탭을 다시 띄우지 않는다 — 헤드리스 Chromium에서 새 문서가 멈춘다. 새 탭은 뜬다.)
  const b = await openTab(context, 'B', url, {
    expectDialog: true,
    setup: async (t) => {
      await t.watchText(KIM_NAME);
      if (process.env.WR_DEBUG_EPOCH) {
        t.epochReads = [];
        await t.page.exposeFunction('__wrEpochRead', (v) => { t.epochReads.push(v); });
        await t.page.addInitScript(() => {
          const orig = Storage.prototype.getItem;
          Storage.prototype.getItem = function getItem(k) {
            const v = orig.call(this, k);
            if (k === 'wrEvalUnifiedLocalDataEpoch') window.__wrEpochRead?.(`${Math.round(performance.now())}:${v === null ? 'null' : v.slice(0, 20)}`);
            return v;
          };
          const req = navigator.locks.request.bind(navigator.locks);
          navigator.locks.request = (...a) => { window.__wrEpochRead?.(`${Math.round(performance.now())}:lock ${a[1]?.mode}`); return req(...a); };
        });
      }
      // 걸린 시간 — 확인창이 돌아온 때부터 이 탭이 새 세대를 처음 보는 때까지(탭 안의 시계로).
      t.timings = [];
      await t.page.exposeFunction('__wrTiming', (ms) => { t.timings.push(ms); });
      await t.page.addInitScript(() => {
        const confirmOriginal = window.confirm.bind(window);
        window.confirm = (message) => {
          const answer = confirmOriginal(message);
          // 복원 확인창에서 돌아온 때부터 잰다(인트라넷 빌드는 그 전에 "로컬 모드로 전환" 확인창이 한 번 뜬다)
          if (window.__wrConfirmedAt === undefined && String(message).includes('이전 자동 저장 데이터')) window.__wrConfirmedAt = performance.now();
          return answer;
        };
        const timer = setInterval(() => {
          if (window.__wrConfirmedAt === undefined) return;
          if (localStorage.getItem('wrEvalUnifiedLocalDataEpoch') !== null) {
            clearInterval(timer);
            window.__wrTiming?.(Math.round(performance.now() - window.__wrConfirmedAt));
          }
        }, 5);
      });
      t.policy = (d) => (d.message().includes('이전 자동 저장 데이터') ? 'hold' : 'accept');
    },
  });
  const held = await b.waitForHeld('이전 자동 저장 데이터');
  // 확인창이 떠 있는 동안 이 브라우저의 잠금이 하나도 쥐여 있지 않다(되풀이해 본다 — 계획 개정 3, 창 앞의 기다림)
  for (let i = 0; i < 5; i += 1) {
    const q = await a.page.evaluate(async () => { const r = await navigator.locks.query(); return { held: r.held.length, pending: r.pending.length }; });
    assert(q.held === 0 && q.pending === 0, `B의 확인창이 떠 있는 동안 잠금이 남아 있다: ${JSON.stringify(q)}`);
    await sleep(100);
  }
  await clickDelete(a);
  await waitFor(async () => a.dialogs.some((d) => d.message === DONE_TEXT), 'A: 완료 안내가 없다');
  const c = await openTab(context, 'C', url);
  await loadTestData(c);
  await waitFor(async () => {
    const raw = (await storageOf(c))[K.autoSave];
    return raw !== null && JSON.parse(raw).patients?.length === 27;
  }, 'C: 새 자동저장이 생기지 않았다', 45_000);
  const cAuto = (await storageOf(c))[K.autoSave];
  b.seen.length = 0;
  const bLoads = b.loads;
  const bDoc = b.docs.at(-1);
  if (answer === 'accept') await held.accept();
  else await held.dismiss();
  await b.waitForReloadAfter(bLoads); // 확인창 뒤 낡은 탭 — 새로고침한다
  await sleep(500);
  // 확인을 누른 그 문서(새로고침 전)에서 삭제 전 환자가 그려지지 않았다 — 새로고침 뒤에는 C의 새 자동저장(테스트 데이터에도 같은
  // 이름이 있다)이 복원 대상이 될 수 있어 보지 않는다.
  if (process.env.WR_DEBUG_EPOCH) console.log('  B 세대 읽기:', JSON.stringify(b.epochReads));
  const drawn = b.seen.includes(bDoc);
  // 취소는 화면에 올리는 길이 없다 — 그려지면 실패. 확인(3a)은 그려졌는지를 기록만 한다(개정 2 — 되풀이해 절반 이상이면 실패).
  if (answer !== 'accept') assert(!drawn, `B: 삭제 전 환자가 화면에 그려졌다(${JSON.stringify(b.seenText.slice(0, 1))})`);
  const after = await storageOf(c);
  assert(after[K.autoSave] !== null && JSON.parse(after[K.autoSave]).patients?.length === 27, `C의 새 자동저장이 사라졌다(${answer})`);
  assert(after[K.autoSave] === cAuto || JSON.parse(after[K.autoSave]).epoch === JSON.parse(cAuto).epoch, 'C의 자동저장이 다른 세대로 바뀌었다');
  assert(after[K.savedItems] === null, '삭제 전 저장 목록이 저장소에 남았다');
  return { drawn, ms: b.timings[0] ?? null };
}

// 7 — 다른 탭이 잠금을 쥔 채 멈춘 흉내(그 탭에서 잠금을 직접 쥐고 놓지 않는다) → 삭제가 안내로 끝나고 관리 키가 그대로 →
// 그 탭을 닫으면(잠금이 풀린다) 다시 삭제가 된다(계획 개정 3).
async function scenario7(context, url) {
  const a = await openTab(context, 'A', url);
  await seed(a, { [K.settings]: settingsSeed, [K.presets]: JSON.stringify([{ id: 'c1', jobName: '용접공' }]) });
  const h = await openTab(context, 'H', url);
  await h.page.evaluate(() => { void navigator.locks.request('wr-local-data-lock', { mode: 'exclusive' }, () => new Promise(() => {})); });
  const before = await storageOf(a);
  await clickDelete(a);
  await waitFor(async () => a.dialogs.some((d) => d.message === LOCK_TIMEOUT_TEXT), 'A: 잠금을 얻지 못했다는 안내가 없다', 15_000);
  const after = await storageOf(a);
  for (const key of MANAGED) assert(after[key] === before[key], `안내가 떴는데 ${key}가 바뀌었다`);
  assert(after[K.epoch] === null && after[K.pending] === null, '안내가 떴는데 세대 키·표식이 생겼다');
  assert(!a.dialogs.some((d) => d.message === DONE_TEXT), 'A: 완료 안내가 떴다');
  await h.page.close(); // 잠금이 풀린다
  await a.page.keyboard.press('Escape').catch(() => {});
  await a.page.getByRole('button', { name: DELETE_BUTTON }).click();
  await waitFor(async () => a.dialogs.some((d) => d.message === DONE_TEXT), 'A: 다시 누른 삭제가 끝나지 않았다', 15_000);
  await sleep(1000); // 완료 안내 뒤 새로고침
  const left = await storageOf(a);
  assert(left[K.presets] === null, '다시 누른 삭제 뒤 프리셋이 남았다');
}

async function scenario4(context, url) {
  const a = await openTab(context, 'A', url);
  await seed(a, { [K.settings]: settingsSeed });
  await clickDelete(a);
  await waitFor(async () => a.dialogs.some((d) => d.message === DONE_TEXT), 'A: 완료 안내가 없다');
  await sleep(500);
  await seed(a, { [K.autoSave]: autoSaveSeed([KIM]) }); // 옛 번들 흉내 — 태그 없이
  const e = await openTab(context, 'E', url, { setup: (t) => t.watchText(KIM_NAME) });
  await sleep(1500);
  assert(!e.dialogs.some((d) => d.message.includes('이전 자동 저장 데이터')), 'E: 옛 번들 기록으로 복원 확인창이 떴다');
  assert(e.seen.length === 0, 'E: 옛 번들 기록의 환자가 그려졌다');
  await waitFor(async () => (await storageOf(e))[K.autoSave] === null, 'E: 정리가 옛 번들 기록을 지우지 않았다');
}

async function scenario5(context, url) {
  const a = await openTab(context, 'A', url);
  await seed(a, {
    [K.settings]: settingsSeed,
    [K.presets]: JSON.stringify([{ id: 'c1', jobName: '용접공' }]),
    [K.savedItems]: JSON.stringify([{ id: 's1', name: '남은 저장본', count: 1, savedAt: new Date().toISOString(), patients: [KIM] }]),
    [K.pending]: 'crashed-clear',
    [K.epoch]: JSON.stringify({ id: 'crashed-clear', clearedAt: Date.now() }),
  });
  await a.page.close();
  const f = await openTab(context, 'F', url);
  const s = await storageOf(f);
  assert(s[K.pending] === null, '표식이 남았다');
  // 심어 둔 설정·프리셋·저장 목록이 지워졌다(인트라넷 빌드는 로컬 전환이 기본 설정과 로컬 세션을 새로 쓴다 — 그것은 보지 않는다)
  const leftover = [s[K.settings]?.includes('시험 병원') && 'settings', s[K.presets] !== null && 'presets', s[K.savedItems] !== null && 'savedItems'].filter(Boolean);
  assert(leftover.length === 0, `마무리가 지우지 않았다: ${leftover.join(', ')}`);
}

async function scenario6(context, url) {
  const a = await openTab(context, 'A', url);
  await loadTestData(a);
  const b = await openTab(context, 'B', url);
  await loadTestData(b);
  await b.page.locator('.wizard-step-label', { hasText: '종합소견' }).first().click(); // 단계 탭(버튼이 아니라 div)
  await b.page.getByRole('button', { name: '✏ 직접 편집' }).click(); // 미저장 초안
  const bLoads = b.loads;
  await clickDelete(a);
  await b.waitForReloadAfter(bLoads);
  assert(!b.dialogs.some((d) => d.type === 'beforeunload'), 'B: 미저장 초안 경고가 떴다');
  // 새로고침 뒤 인트라넷 첫 화면(서버가 있으면 로그인 화면, 서버 없이 띄우면 "서버 연결 실패" — 둘 다 로컬 전환 버튼)
  await intranetEntry(a.page).waitFor();
  await intranetEntry(b.page).waitFor();
}

async function measure(context, url) {
  const a = await openTab(context, 'A', url);
  const b = await openTab(context, 'B', url);
  b.policy = (d) => (d.message() === '측정' ? 'hold' : 'accept');
  const result = b.page.evaluate(async (key) => {
    window.confirm('측정');
    const sameTask = localStorage.getItem(key);
    const afterLock = await navigator.locks.request('wr-local-data-lock', { mode: 'shared' }, () => localStorage.getItem(key));
    return { sameTask, afterLock };
  }, 'wrEvalUnifiedMeasureProbe');
  const held = await b.waitForHeld('측정');
  await a.page.evaluate(() => localStorage.setItem('wrEvalUnifiedMeasureProbe', 'changed'));
  await held.accept();
  const r = await result;
  await a.page.evaluate(() => localStorage.removeItem('wrEvalUnifiedMeasureProbe'));
  return { sameTaskSeesChange: r.sameTask === 'changed', afterLockSeesChange: r.afterLock === 'changed' };
}

// ── 실행 ──────────────────────────────────────────────────────────────────────────────────

const SCENARIOS = [
  ['1', scenario1],
  ['2', scenario2],
  ['3a', 'repeat'],
  ['3b', (c, u) => scenario3(c, u, 'dismiss')],
  ['4', scenario4],
  ['5', scenario5],
  ['7', scenario7],
  ...(INTRANET ? [['6', scenario6]] : []),
];

// 시나리오 3a를 REPEAT_3A번 — 매번 새 컨텍스트. 저장소·새로고침 기준은 매번 지켜야 하고, 화면에 그려진 회차는 기록만 한다
// (절반 이상이면 실패). 걸린 시간 = 확인창이 돌아온 때부터 그 탭이 새 세대를 처음 보는 때까지.
async function repeat3a(browser, url) {
  const runs = [];
  for (let i = 1; i <= REPEAT_3A; i += 1) {
    const context = await browser.newContext();
    openTabs = [];
    try {
      const limit = 240_000;
      const r = await Promise.race([scenario3(context, url, 'accept'), sleep(limit).then(() => { throw new Error('240초 안에 끝나지 않았다'); })]);
      runs.push({ ok: true, ...r });
    } catch (error) {
      runs.push({ ok: false, error: error.message.split('\n')[0] });
    } finally {
      await releaseHeld();
      await Promise.race([context.close(), sleep(10_000)]);
    }
    const last = runs.at(-1);
    console.log(`  3a ${i}/${REPEAT_3A}: ${last.ok ? `그려짐=${last.drawn} · 새 세대까지 ${last.ms}ms` : `FAIL ${last.error}`}`);
  }
  const broken = runs.filter((r) => !r.ok).length;
  const drawn = runs.filter((r) => r.ok && r.drawn).length;
  const times = runs.filter((r) => r.ok && r.ms !== null).map((r) => r.ms);
  const pass = broken === 0 && drawn * 2 < REPEAT_3A;
  console.log(`${pass ? 'PASS' : 'FAIL'} 시나리오 3a ×${REPEAT_3A}: 기준 위반 ${broken} · 그려짐 ${drawn} · 새 세대까지 ${times.length ? `${Math.min(...times)}~${Math.max(...times)}ms` : '-'}`);
  return pass;
}

const preview = GIVEN_URL ? null : await startPreview(PORT);
const url = GIVEN_URL ?? preview.url;
// 같은 사이트의 탭을 한 렌더러 프로세스에 묶지 않는다 — 묶이면 한 탭의 네이티브 확인창이 다른 탭까지 멈춘다(실제 사용자의 탭과
// 다르게). 탭마다 프로세스를 따로 둔다.
const browser = await chromium.launch({ args: ['--disable-features=ProcessPerSiteUpToMainFrameThreshold'] });
let failed = 0;
try {
  console.log(`빌드: ${INTRANET ? '인트라넷' : '기본'} · ${url}`);
  for (const [id, run] of SCENARIOS) {
    if (ONLY && !ONLY.includes(id)) continue;
    if (run === 'repeat') {
      if (!(await repeat3a(browser, url))) failed += 1;
      continue;
    }
    const context = await browser.newContext();
    const started = Date.now();
    openTabs = [];
    try {
      const limit = WAIT_MS + 180_000; // 시나리오 하나의 상한 — 멈추면 실패로 보고 다음으로
      await Promise.race([run(context, url), sleep(limit).then(() => { throw new Error(`${Math.round(limit / 1000)}초 안에 끝나지 않았다`); })]);
      console.log(`PASS 시나리오 ${id} (${Math.round((Date.now() - started) / 1000)}초)`);
    } catch (error) {
      failed += 1;
      const at = (String(error.stack).match(/local-data-clear-two-tab\.mjs:\d+/g) || []).join(' ');
      console.log(`FAIL 시나리오 ${id}: ${error.message.split('\n')[0]} @ ${at}`);
      // 잠금 상태(확인창을 잡지 않은 탭에서) — 멈춘 탭이 잠금을 쥐고 있는지 본다
      const free = openTabs.find((t) => t.held.length === 0 && !t.page.isClosed());
      if (free) {
        const q = await Promise.race([free.page.evaluate(async () => {
          const r = await navigator.locks.query();
          return { held: r.held.map((l) => `${l.mode}:${l.clientId.slice(0, 8)}`), pending: r.pending.map((l) => `${l.mode}:${l.clientId.slice(0, 8)}`) };
        }).catch((e) => String(e)), sleep(3000).then(() => '(응답 없음)')]);
        console.log(`  잠금(${free.name}에서 본): ${JSON.stringify(q)}`);
      }
      await releaseHeld(); // 잡아 둔 확인창이 있으면 그 탭은 멈춰 있다 — 진단 전에 닫는다
      for (const tab of openTabs) {
        const read = tab.page.evaluate(() => document.body?.innerText.slice(0, 300)).catch(() => '(읽을 수 없음)');
        const text = await Promise.race([read, sleep(3000).then(() => '(응답 없음)')]);
        console.log(`  탭 ${tab.name}: 대화상자 ${JSON.stringify(tab.dialogs.map((d) => d.message.slice(0, 40)))} · 화면 ${JSON.stringify(text)} · 오류 ${JSON.stringify(tab.errors.slice(-5))} · 새로고침 ${tab.loads}`);
        if (tab.epochReads) console.log(`    ${tab.name} 세대 읽기·잠금: ${JSON.stringify(tab.epochReads)}`);
      }
      const first = openTabs.find((t) => !t.page.isClosed());
      if (first) {
        const keys = await Promise.race([storageOf(first).catch(() => null), sleep(3000).then(() => null)]);
        if (keys) console.log(`  저장소: ${JSON.stringify(Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, v === null ? null : v.slice(0, 60)])))}`);
      }
    } finally {
      await releaseHeld();
      await Promise.race([context.close(), sleep(10_000)]);
    }
  }
  if (!ONLY) {
    const context = await browser.newContext();
    try {
      const m = await measure(context, url);
      console.log(`측정: 확인창 직후 같은 태스크에서 다른 탭의 변경이 보임=${m.sameTaskSeesChange} · 공유 잠금 뒤 보임=${m.afterLockSeesChange}`);
    } catch (error) {
      console.log(`측정 실패(실패 조건 아님): ${error.message}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  await stopPreview(preview);
}
console.log(failed === 0 ? '모두 통과' : `실패 ${failed}건`);
process.exit(failed === 0 ? 0 : 1);
