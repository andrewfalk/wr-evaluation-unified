#!/usr/bin/env node
// scripts/electron-smoke.mjs — 설치본 기동 스모크(REFACTORING_ROADMAP Phase 3 P3-04)
//
// 개발 실행(`electron .`)을 두 타깃으로 띄워 창이 뜨고 화면이 그려지는지, preload가 화면에 내준 키가 G10 골든
// (electron/__tests__/__goldens__/preload-surface.json)과 같은지, 잡히지 않은 오류가 없는지 본다. Playwright의
// Electron 실행(_electron)을 쓴다. `npm run check`에는 넣지 않는다 — main.js를 나누는 PR마다 손으로 돌린다.
//
//   npm run verify:electron-smoke                 # 화면 묶음(dist/electron)을 만든 뒤 두 타깃
//   node scripts/electron-smoke.mjs --target intranet   # 묶음을 이미 만들었을 때 한 타깃만
//
// - userData는 매번 새 임시 폴더(--user-data-dir)다. 이 PC에 깔린 설치본의 userData(장치 파일·감사 대기열·저장본)를
//   읽거나 쓰지 않는다 — 띄운 앱의 app.getPath('userData')가 임시 폴더가 아니면 바로 끝낸다.
// - 인트라넷 타깃은 이 스크립트가 띄운 로컬 정적 서버(127.0.0.1, 임의 포트)를 WR_INTRANET_URL로 준다 — 운영·검증 스택에
//   붙지 않는다. 화면 묶음(dist/electron)을 내주고 /api/*는 404다(로그인 화면까지만 본다).
// - 실패 기준: 창이 안 뜸 · 화면(#root)이 비어 있음 · preload 키가 골든과 다름 · buildTarget이 다름 · 화면의 잡히지 않은
//   오류(pageerror) · 콘솔 오류(인트라넷의 /api 404 응답에서 나는 자원 오류는 뺀다) · 메인 프로세스의 잡히지 않은 오류.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(REPO, 'dist', 'electron');
const GOLDEN = JSON.parse(fs.readFileSync(path.join(REPO, 'electron', '__tests__', '__goldens__', 'preload-surface.json'), 'utf8'));
const PRELOAD_OF = { standalone: 'preload-standalone.js', intranet: 'preload-intranet.js' };

const argTarget = (() => {
  const at = process.argv.indexOf('--target');
  return at >= 0 ? process.argv[at + 1] : 'both';
})();
const targets = argTarget === 'both' ? ['standalone', 'intranet'] : [argTarget];
for (const t of targets) if (!PRELOAD_OF[t]) { console.error(`알 수 없는 타깃: ${t}`); process.exit(2); }
if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/electron/index.html이 없다 — `npm run build:electron`을 먼저 돌린다(npm run verify:electron-smoke는 함께 돌린다).');
  process.exit(2);
}

const CONTENT_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff' };

/** dist/electron을 내주는 로컬 정적 서버. /api/*는 404, 그 밖의 없는 경로는 index.html(화면 라우팅). */
function startStaticServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://local');
    if (url.pathname.startsWith('/api/')) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'smoke: no api' }));
      return;
    }
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    let file = path.resolve(DIST, rel || 'index.html');
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
    res.writeHead(200, { 'content-type': CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function removeTempDir(dir) {
  for (let i = 0; i < 10; i += 1) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch { /* 방금 끝난 프로세스가 파일을 잡고 있을 수 있다 — 잠깐 뒤 다시 */ }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
  }
  console.warn(`  임시 폴더를 지우지 못했다: ${dir}`);
}

async function smoke(target) {
  const problems = [];
  const notes = [];
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-electron-smoke-'));
  const userDataDir = path.join(tempRoot, 'userData');
  const server = target === 'intranet' ? await startStaticServer() : null;
  const intranetUrl = server ? `http://127.0.0.1:${server.address().port}` : null;

  const env = { ...process.env, WR_BUILD_TARGET: target };
  delete env.NODE_ENV; // development면 독립형이 개발 서버(localhost:3000)를 띄운다
  delete env.WR_UPDATE_CHANNEL;
  if (intranetUrl) env.WR_INTRANET_URL = intranetUrl; else delete env.WR_INTRANET_URL;

  let app = null;
  try {
    app = await electron.launch({ args: ['.', `--user-data-dir=${userDataDir}`], cwd: REPO, env, timeout: 60_000 });
    const mainErrors = [];
    app.process().stderr?.on('data', (chunk) => {
      for (const line of String(chunk).split(/\r?\n/)) if (/Uncaught|UnhandledPromiseRejection|TypeError|ReferenceError|SyntaxError/.test(line)) mainErrors.push(line.trim());
    });

    const actualUserData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'));
    if (path.resolve(actualUserData).toLowerCase() !== path.resolve(userDataDir).toLowerCase()) {
      throw new Error(`userData가 임시 폴더가 아니다 — 멈춘다 (${actualUserData})`);
    }

    const win = await app.firstWindow({ timeout: 60_000 });
    const consoleErrors = [];
    const pageErrors = [];
    win.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
    win.on('pageerror', (err) => pageErrors.push(String(err?.message ?? err)));

    await win.waitForLoadState('load', { timeout: 60_000 });
    await win.waitForFunction(() => (document.querySelector('#root')?.children.length ?? 0) > 0, null, { timeout: 30_000 });
    await win.waitForTimeout(3_000); // 늦게 나는 오류까지

    const keys = await win.evaluate(() => Object.keys(window.electron ?? {}).sort());
    const buildTarget = await win.evaluate(() => window.electron?.buildTarget);
    const expectedKeys = Object.keys(GOLDEN[PRELOAD_OF[target]]).sort();
    if (JSON.stringify(keys) !== JSON.stringify(expectedKeys)) {
      problems.push(`preload 키가 골든과 다르다 — 빠짐 [${expectedKeys.filter((k) => !keys.includes(k))}] 더함 [${keys.filter((k) => !expectedKeys.includes(k))}]`);
    }
    if (buildTarget !== target) problems.push(`buildTarget=${buildTarget}`);
    notes.push(`창 제목 "${await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getTitle() ?? '')}"`, `preload 키 ${keys.length}개`, `주소 ${new URL(win.url()).protocol}`);

    // 인트라넷: 이 스크립트의 서버는 /api를 404로 답한다 — 그 응답에서 나는 자원 오류만 뺀다.
    const relevantConsole = consoleErrors.filter((text) => !(target === 'intranet' && /Failed to load resource: the server responded with a status of 404/.test(text)));
    for (const e of pageErrors) problems.push(`화면 오류: ${e}`);
    for (const e of relevantConsole) problems.push(`콘솔 오류: ${e}`);
    for (const e of mainErrors) problems.push(`메인 프로세스 오류: ${e}`);
    if (consoleErrors.length !== relevantConsole.length) notes.push(`/api 404 자원 오류 ${consoleErrors.length - relevantConsole.length}건(예상)`);
  } catch (err) {
    problems.push(`기동 실패: ${err?.message ?? err}`);
  } finally {
    if (app) {
      const closed = app.close().catch(() => {});
      const timeout = new Promise((resolve) => setTimeout(() => resolve('timeout'), 20_000));
      if ((await Promise.race([closed, timeout])) === 'timeout') {
        notes.push('20초 안에 닫히지 않아 프로세스를 끝냈다');
        app.process().kill();
      }
    }
    server?.close();
    removeTempDir(tempRoot);
  }
  return { target, problems, notes };
}

let failed = false;
for (const target of targets) {
  console.log(`▶ ${target}`);
  const { problems, notes } = await smoke(target);
  for (const n of notes) console.log(`  · ${n}`);
  if (problems.length) { failed = true; for (const p of problems) console.log(`  ✗ ${p}`); }
  else console.log('  ✓ 통과');
}
process.exit(failed ? 1 : 0);
