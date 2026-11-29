#!/usr/bin/env node
/**
 * scripts/ui-capture/capture.mjs — 화면 캡처(REFACTORING_ROADMAP Phase 2 C10 P2-89b, 개발 도구).
 *
 * 스타일을 고치는 PR의 앞뒤 화면을 같은 조건으로 찍어 비교한다. 화면 불변의 판정은 산출 CSS 대조가 하고
 * 캡처는 보조다(웹 로컬 모드에서 열리는 화면만 덮는다 — 통계·관리자·영상·로그인은 서버가 필요해 찍지 않는다).
 * `npm run check`에는 넣지 않는다. 찍은 이미지는 저장소에 넣지 않는다(기본 출력 dist/ui-capture/ — dist/는 무시 대상).
 *
 * 조건: `npm run build:web` 산출물(dist/web)을 `vite preview`로 띄우고 Playwright chromium으로 찍는다.
 *   뷰포트 1366×900·배율 1, 애니메이션 끔(reducedMotion + screenshot animations:'disabled'), 캐럿 숨김,
 *   시각 고정(page.clock.setFixedTime — 타이머는 그대로 돈다), 시간대 Asia/Seoul·로캘 ko-KR,
 *   **외부 요청 차단**(index.html의 CDN 글꼴 — 대체 글꼴로 일정하게. 비교용이지 실제 글꼴 모양을 보려는 것이 아니다).
 * 입력: 기존 합성 환자 픽스처(lib.mjs PATIENT_SOURCES)를 자동저장 키에 넣고 복원 확인창을 수락한다 —
 *   제품 코드에 캡처용 분기는 없다. 화면마다 새 탭을 열어(sessionStorage가 비어 있다) 같은 저장 데이터에서 시작한다.
 * 산출: <out>/<theme>/<번호-이름>.png + <out>/manifest.json(파일별 sha256·뷰포트·커밋).
 *
 * Usage:
 *   npm run build:web && npm run capture:ui                      # → dist/ui-capture/
 *   npm run capture:ui -- --out ../before --themes light         # 다른 폴더·한 테마만
 *   npm run capture:ui -- --url http://localhost:4173/           # 이미 떠 있는 preview 서버 사용
 *   npm run capture:ui -- --only wrist                           # 이름에 'wrist'가 든 화면만
 *   npm run capture:ui -- --compare ../before dist/ui-capture    # 두 캡처 비교(다르면 종료 코드 1)
 */
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import {
  FIXED_TIME, LOCALE, PATIENT_SOURCES, TIMEZONE, VIEWPORT, WORKSPACE_STEPS,
  buildManifest, compareManifests, formatComparison, manifestFileProblems, parseArgs, seedStorage, selectPatients, sha256, shotName,
} from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHROMIUM_ARGS = ['--disable-gpu', '--disable-gpu-rasterization', '--disable-partial-raster', '--force-color-profile=srgb', '--disable-lcd-text', '--font-render-hinting=none'];

// ── 화면 목록 ───────────────────────────────────────────────────────────────────────────────
// 각 항목: { name, label, seeded, viewportOnly?, run(page, shot) } — run 안에서 shot(name, label)을 부르면 한 장씩 찍는다.
// 기본은 전체 페이지. 모달(position: fixed 덮개)은 전체 페이지로 찍으면 덮개가 늘어난 화면 가운데에 그려지므로 뷰포트만 찍는다.
const byText = (page, text) => page.getByRole('button', { name: text, exact: true }).first();

async function openModal(page, buttonText) {
  await byText(page, buttonText).click();
  await settle(page);
}

const SCENARIOS = [
  { name: 'landing', label: '첫 화면(환자 없음)', seeded: false, run: async (page, shot) => shot() },
  {
    name: 'workspace',
    label: '환자 작업 화면의 단계 전부',
    seeded: true,
    run: async (page, shot) => {
      const steps = page.locator('.wizard-step-compact');
      const labels = (await steps.allInnerTexts()).map((t) => t.replace(/^\S+\s*/, '').trim());
      const expected = WORKSPACE_STEPS.map(([, label]) => label);
      if (JSON.stringify(labels) !== JSON.stringify(expected)) {
        throw new Error(`단계 구성이 다르다 — lib.mjs WORKSPACE_STEPS를 고친다\n  지금: ${labels.join(' · ')}\n  목록: ${expected.join(' · ')}`);
      }
      for (let i = 0; i < WORKSPACE_STEPS.length; i += 1) {
        await steps.nth(i).click();
        await settle(page);
        const [id, label] = WORKSPACE_STEPS[i];
        await shot(`step-${String(i + 1).padStart(2, '0')}-${id}`, `${i + 1}. ${label}${id !== label ? ` (${id})` : ''}`);
        if (id === 'assessment') {
          // 종합소견의 두 번째 탭(개별)
          await page.getByText('종합소견(개별)', { exact: false }).first().click();
          await settle(page);
          await shot(`step-${String(i + 1).padStart(2, '0')}-assessment-individual`, '종합소견(개별) 탭');
        }
      }
    },
  },
  { name: 'dashboard', label: '대시보드', seeded: true, run: async (page, shot) => { await openModal(page, '대시보드'); await shot(); } },
  { name: 'modal-settings', viewportOnly: true, label: '설정', seeded: true, run: async (page, shot) => { await openModal(page, '설정'); await shot(); } },
  { name: 'modal-save', viewportOnly: true, label: '저장', seeded: true, run: async (page, shot) => { await openModal(page, '저장'); await shot(); } },
  { name: 'modal-load', viewportOnly: true, label: '불러오기', seeded: true, run: async (page, shot) => { await openModal(page, '불러오기'); await shot(); } },
  { name: 'modal-batch-import', viewportOnly: true, label: '일괄 가져오기', seeded: true, run: async (page, shot) => { await openModal(page, '일괄'); await shot(); } },
  { name: 'modal-preset-view', viewportOnly: true, label: '프리셋 조회', seeded: true, run: async (page, shot) => { await openModal(page, '프리셋 조회'); await shot(); } },
  { name: 'modal-preset-save', viewportOnly: true, label: '프리셋 저장', seeded: true, run: async (page, shot) => { await openModal(page, '프리셋 저장'); await shot(); } },
  { name: 'export-menu', label: 'Excel(현재) 메뉴', seeded: true, run: async (page, shot) => { await openModal(page, 'Excel(현재) ▾'); await shot(); } },
  {
    name: 'new-patient-wizard',
    label: '신규 환자 마법사',
    seeded: true,
    run: async (page, shot) => {
      await openModal(page, '+ 추가');
      await shot('new-patient-wizard-1', '신규 환자 마법사 1. 기본정보');
      // 필수값 요약은 안내만 하고 이동은 막지 않는다 — 빈 채로 다음 단계를 찍는다.
      await page.getByRole('button', { name: /^다음: 상병 입력/ }).click();
      await settle(page);
      await shot('new-patient-wizard-2', '신규 환자 마법사 2. 상병 입력');
      await page.getByRole('button', { name: /^다음: 모듈 선택/ }).click();
      await settle(page);
      await shot('new-patient-wizard-3', '신규 환자 마법사 3. 모듈 선택');
    },
  },
];

// ── 실행 ───────────────────────────────────────────────────────────────────────────────────
async function settle(page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))));
  await page.waitForTimeout(250);
}

function gitCommit() {
  try {
    const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: ROOT, encoding: 'utf8' }).trim();
    return dirty ? `${head}+dirty` : head;
  } catch {
    return 'unknown';
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function isServing(url) {
  try {
    await fetch(url);
    return true;
  } catch {
    return false;
  }
}

async function startPreview(port) {
  if (!existsSync(path.join(ROOT, 'dist', 'web', 'index.html'))) throw new Error('dist/web이 없다 — 먼저 npm run build:web');
  const url = `http://localhost:${port}/`;
  // 다른 서버(다른 빌드)가 이미 이 포트에 있으면 그 응답을 새 preview로 착각한다 — 띄우기 전에 막는다(#508 Codex).
  if (await isServing(url)) throw new Error(`포트 ${port}에 이미 서버가 있다 — --port로 다른 포트를 주거나 --url로 그 서버를 쓴다`);
  // 셸·npx 없이 vite를 직접 띄운다 — 끌 때 이 자식 하나만 끄면 된다(셸을 거치면 POSIX에서 자손이 남는다, #508 Codex).
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [viteBin, 'preview', '--outDir', 'dist/web', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = new Promise((resolve) => { child.once('exit', resolve); });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  const preview = { url, child, exited };
  // 준비 = 이 자식이 이 포트의 주소를 출력했고(바인딩 성공) 그 주소가 응답한다.
  const boundLine = new RegExp(`localhost:${port}/`);
  for (let i = 0; i < 150; i += 1) {
    if (child.exitCode !== null) throw new Error(`vite preview가 끝났다:\n${output.trim()}`);
    if (boundLine.test(output.replace(/\x1b\[[0-9;]*m/g, '')) && await isServing(url)) return preview; // eslint-disable-line no-control-regex
    await sleep(200);
  }
  await stopPreview(preview);
  throw new Error(`vite preview가 뜨지 않았다:\n${output.trim()}`);
}

async function stopPreview(preview) {
  const { child, exited } = preview;
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* 이미 끝남 */ }
  } else {
    child.kill('SIGTERM');
  }
  await Promise.race([exited, sleep(5000)]);
}

async function capture(opts) {
  const patients = selectPatients(PATIENT_SOURCES.map((s) => ({ ids: s.ids, patients: JSON.parse(readFileSync(path.join(ROOT, s.file), 'utf8')) })));
  const outDir = path.resolve(ROOT, opts.out);
  // 이미지를 지우기 전에 옛 manifest부터 없앤다 — 캡처가 중간에 실패해도 옛 해시가 남아 비교를 속이지 않게(#508 Codex).
  rmSync(path.join(outDir, 'manifest.json'), { force: true });
  const preview = opts.url ? { url: opts.url, child: null } : await startPreview(opts.port);
  const origin = new URL(preview.url).origin;
  // 래스터를 소프트웨어·한 경로로 고정한다 — GPU·부분 래스터에서는 둥근 모서리 앤티앨리어싱이 실행마다 ±1 흔들렸다.
  const shots = [];
  let browser = null;
  try {
    browser = await chromium.launch({ args: CHROMIUM_ARGS });
    for (const theme of opts.themes) {
      rmSync(path.join(outDir, theme), { recursive: true, force: true });
      mkdirSync(path.join(outDir, theme), { recursive: true });
      const context = await browser.newContext({
        viewport: VIEWPORT, deviceScaleFactor: 1, reducedMotion: 'reduce', colorScheme: 'light',
        timezoneId: TIMEZONE, locale: LOCALE, serviceWorkers: 'block',
      });
      // 외부 요청(CDN 글꼴 등)은 막는다 — 같은 출처만 통과.
      await context.route('**/*', (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
      let index = 0;
      for (const scenario of SCENARIOS) {
        const page = await context.newPage();
        page.on('dialog', (d) => d.accept()); // 자동저장 복원 확인창(window.confirm)
        await page.clock.setFixedTime(new Date(FIXED_TIME));
        const seed = seedStorage(theme, scenario.seeded ? patients : null);
        // 탭마다 처음 한 번만 넣는다(sessionStorage 표시) — 같은 탭의 다시 읽기는 앱이 쓴 값을 그대로 둔다.
        await page.addInitScript((entries) => {
          if (sessionStorage.getItem('__uiCaptureSeeded')) return;
          localStorage.clear();
          for (const [k, v] of entries) localStorage.setItem(k, v);
          sessionStorage.setItem('__uiCaptureSeeded', '1');
        }, Object.entries(seed));
        await page.goto(preview.url);
        if (scenario.seeded) await page.locator('.wizard-step-compact').first().waitFor();
        await settle(page);
        const shot = async (name = scenario.name, label = scenario.label) => {
          const wanted = !opts.only || name.includes(opts.only);
          const file = shotName(index, name);
          index += 1;
          if (!wanted) return;
          const buf = await page.screenshot({ fullPage: !scenario.viewportOnly, animations: 'disabled', caret: 'hide' });
          writeFileSync(path.join(outDir, theme, file), buf);
          shots.push({ theme, file, sha256: sha256(buf), label });
          console.log(`  ${theme}/${file}  ${label}`);
        };
        try {
          await scenario.run(page, shot);
        } catch (error) {
          throw new Error(`[${theme}] ${scenario.name}: ${error.message}`);
        }
        await page.close();
      }
      await context.close();
    }
  } finally {
    await browser?.close();
    await stopPreview(preview);
  }
  const manifest = buildManifest({ commit: gitCommit(), url: preview.url, shots });
  writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`\nui-capture: ${shots.length}장 → ${path.relative(ROOT, outDir) || '.'} (commit ${manifest.commit})`);
}

function compare([a, b]) {
  // manifest의 해시가 폴더의 지금 파일과 같은지부터 본다 — 다른 캡처가 덮어쓴 폴더를 옛 manifest로 비교하지 않게.
  const read = (dir) => {
    const root = path.resolve(ROOT, dir);
    const manifest = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8'));
    const problems = manifestFileProblems(manifest, (rel) => {
      const file = path.join(root, rel);
      return existsSync(file) ? readFileSync(file) : null;
    });
    if (problems.length) throw new Error(`${dir}의 manifest가 파일과 맞지 않는다 — 다시 찍는다\n  ${problems.join('\n  ')}`);
    return manifest;
  };
  const { lines, code } = formatComparison(compareManifests(read(a), read(b)), a, b);
  for (const l of lines) console.log(l);
  process.exitCode = code;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith(' *')).join('\n'));
    return;
  }
  if (opts.compare) compare(opts.compare);
  else await capture(opts);
}

main().catch((error) => {
  console.error(`ui-capture: ${error.message}`);
  process.exit(1);
});
