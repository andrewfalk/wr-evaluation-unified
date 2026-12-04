#!/usr/bin/env node
'use strict';
// scripts/dev/keyrestore-probe.cjs — Phase 3 구간 B P3-24d 실측 도구(일회성 개발 도구, `npm run check` 밖).
//
//   node scripts/dev/keyrestore-probe.cjs [--root <빈 폴더>]
//
// "원래 열쇠로 되돌리기"(계획 5절 · 위험 13)가 되는지 먼저 잰다: Local State의 열쇠 칸(os_crypt.encrypted_key)을 열쇠 사본으로 되써 넣은 뒤
// 어떤 방식으로 끝내야 바탕 프로그램(Chromium)이 메모리의 새 열쇠로 다시 덮지 않고, 다음 시작에서 옛 열쇠로 만든 암호문이 풀리는가.
//
// 한 파일이 두 역할을 한다.
//   - 일반 node로 부르면 지휘자: 새 임시 폴더 아래 경우마다 빈 폴더를 `--user-data-dir`로 주어 Electron을 여러 번 띄운다.
//   - Electron 안에서(이 파일이 앱 스크립트) 작업자: 명령 하나를 하고 결과를 JSON 파일로 남긴다.
// 데이터 보호: 작업자는 시작하자마자 userData가 지휘자가 만든 폴더(표시 파일 `.keyrestore-probe`)인지, 실제 데이터 폴더
// (appData\wr-evaluation-unified) 아래가 아닌지 확인하고 아니면 아무것도 하지 않고 끝낸다. 열쇠 값은 결과에 해시 앞 12자만 남긴다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const MARKER = '.keyrestore-probe';
const PRODUCT_DIR = 'wr-evaluation-unified';
const TOKEN = 'keyrestore-probe-token';
const sha12 = (t) => crypto.createHash('sha256').update(t).digest('hex').slice(0, 12);
const isUnder = (child, parent) => {
  const c = path.resolve(child).toLowerCase();
  const p = path.resolve(parent).toLowerCase();
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
};
function readKey(userData) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(userData, 'Local State'), 'utf8'));
    return typeof j?.os_crypt?.encrypted_key === 'string' ? j.os_crypt.encrypted_key : null;
  } catch { return null; }
}
function writeKey(userData, key) {
  const p = path.join(userData, 'Local State');
  let j = {};
  try { j = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { /* 깨졌으면 새로 */ }
  j.os_crypt = { ...(j.os_crypt || {}), encrypted_key: key };
  fs.writeFileSync(p, JSON.stringify(j));
}

// ─────────────────────────────────────────────────────────────────────────────
// 작업자(Electron 안)
// ─────────────────────────────────────────────────────────────────────────────
if (process.versions.electron) {
  const { app, safeStorage } = require('electron');
  const argv = process.argv;
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
  const cmd = arg('--probe-cmd');
  const out = arg('--probe-out');
  const realDir = path.join(app.getPath('appData'), PRODUCT_DIR);
  const ud = app.getPath('userData');
  if (!cmd || !out || !fs.existsSync(path.join(ud, MARKER)) || isUnder(ud, realDir)) {
    console.error('[probe] userData가 지휘자가 만든 폴더가 아니다 — 끝낸다');
    app.exit(3);
  } else {
    // 이른 쓰기(relaunch로 시작한 새 프로세스가 ready 전에 열쇠 칸을 되써 넣는다 — Chromium이 Local State를 읽은 뒤인지 잰다)
    const early = arg('--early-key');
    if (early) writeKey(ud, fs.readFileSync(early, 'utf8'));
    const result = { cmd, keyAtStart: sha12(readKey(ud) || '') };
    const save = () => fs.writeFileSync(out, JSON.stringify(result));
    const waitKeyOnDisk = async (ms) => { const until = Date.now() + ms; while (Date.now() < until) { if (readKey(ud)) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };
    const tryDecrypt = () => {
      try { return safeStorage.decryptString(fs.readFileSync(path.join(ud, 'token.bin'))) === TOKEN; } catch { return false; }
    };
    app.whenReady().then(async () => {
      try {
        result.available = safeStorage.isEncryptionAvailable();
        if (cmd === 'make') {
          // 옛 열쇠(K1)로 암호문을 만든다
          fs.writeFileSync(path.join(ud, 'token.bin'), safeStorage.encryptString(TOKEN));
          result.keyOnDisk = await waitKeyOnDisk(20_000);
          result.key = sha12(readKey(ud) || '');
          save(); app.quit(); return;
        }
        if (cmd === 'check') {
          result.decrypts = tryDecrypt();
          result.keyAfter = sha12(readKey(ud) || '');
          save(); app.quit(); return;
        }
        if (cmd === 'newkey') {
          // 깨진 Local State로 시작 — 새 열쇠(K2)가 디스크에 적힐 때까지 기다린다
          result.decrypts = tryDecrypt();
          safeStorage.encryptString('x'); // 열쇠를 쓰게 한다
          result.keyOnDisk = await waitKeyOnDisk(20_000);
          result.key = sha12(readKey(ud) || '');
          save(); app.quit(); return;
        }
        if (cmd.startsWith('restore-')) {
          // 실행 중(메모리에 K2)에 열쇠 칸을 K1로 되써 넣고 정해진 방식으로 끝낸다
          safeStorage.encryptString('x');
          const k1 = fs.readFileSync(arg('--k1'), 'utf8');
          writeKey(ud, k1);
          result.keyAfterWrite = sha12(readKey(ud) || '');
          const wait = Number(arg('--wait-ms') || 0);
          if (wait) await new Promise((r) => setTimeout(r, wait));
          result.keyBeforeEnd = sha12(readKey(ud) || '');
          save();
          if (cmd === 'restore-quit') app.quit();
          else if (cmd === 'restore-exit') app.exit(0);
          else if (cmd === 'restore-kill') process.kill(process.pid, 'SIGKILL');
          else if (cmd === 'restore-relaunch') {
            // 다시 시작한 새 프로세스가 바로 확인한다(같은 스크립트 · 같은 userData)
            app.relaunch({ args: [argv[1], `--user-data-dir=${ud}`, '--probe-cmd', 'check', '--probe-out', `${out}.relaunch.json`] });
            app.exit(0);
          }
          return;
        }
        result.error = 'unknown cmd'; save(); app.exit(2);
      } catch (e) {
        result.error = String(e?.message || e); save(); app.exit(1);
      }
    });
  }
} else {
  // ───────────────────────────────────────────────────────────────────────────
  // 지휘자(일반 node)
  // ───────────────────────────────────────────────────────────────────────────
  const electronBin = require('electron');
  const rootArg = process.argv.indexOf('--root');
  const root = rootArg >= 0 ? process.argv[rootArg + 1] : fs.mkdtempSync(path.join(os.tmpdir(), 'wr-keyrestore-'));
  const realDir = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), PRODUCT_DIR);
  if (isUnder(root, realDir)) { console.error('root가 실제 데이터 폴더 아래다 — 멈춘다'); process.exit(2); }
  const run = (ud, cmd, extra = []) => {
    const out = path.join(root, `${path.basename(ud)}-${cmd}-${Date.now()}.json`);
    const r = spawnSync(electronBin, [__filename, `--user-data-dir=${ud}`, '--probe-cmd', cmd, '--probe-out', out, ...extra], { stdio: 'inherit', timeout: 90_000 });
    let res = null;
    try { res = JSON.parse(fs.readFileSync(out, 'utf8')); } catch { /* 결과 없음 */ }
    let relaunch = null;
    for (let i = 0; i < 40 && cmd === 'restore-relaunch'; i += 1) {
      try { relaunch = JSON.parse(fs.readFileSync(`${out}.relaunch.json`, 'utf8')); break; } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500); }
    }
    return { status: r.status, res, relaunch };
  };
  /** 한 경우: K1로 암호문 → Local State 깨뜨려 K2 → (방식) → 확인 */
  const scenario = (name, restore) => {
    const ud = path.join(root, name);
    fs.mkdirSync(ud, { recursive: true });
    fs.writeFileSync(path.join(ud, MARKER), '');
    const make = run(ud, 'make');
    const k1 = readKey(ud);
    const k1File = path.join(root, `${name}.k1`);
    fs.writeFileSync(k1File, k1 || '');
    fs.writeFileSync(path.join(ud, 'Local State'), '{ broken'); // 열쇠를 잃는다
    const newkey = run(ud, 'newkey');
    const k2 = readKey(ud);
    const restored = restore({ ud, k1File, k1 });
    const keyNow = readKey(ud);
    const check = run(ud, 'check');
    const keyAfterCheck = readKey(ud);
    return {
      name,
      k1: sha12(k1 || ''), k2: sha12(k2 || ''), keysDiffer: !!k1 && !!k2 && k1 !== k2,
      newkeyDecryptsOld: newkey.res?.decrypts ?? null,
      restore: restored,
      keyAfterRestoreIsK1: keyNow === k1,
      checkDecrypts: check.res?.decrypts ?? null,
      keyAfterCheckIsK1: keyAfterCheck === k1,
      make: make.res,
    };
  };
  const results = [];
  results.push(scenario('offline', ({ ud, k1 }) => { writeKey(ud, k1); return { how: '앱이 꺼진 동안 지휘자가 씀' }; }));
  for (const [how, extra] of [['restore-quit', []], ['restore-exit', []], ['restore-kill', []], ['restore-quit', ['--wait-ms', '12000']], ['restore-relaunch', []]]) {
    const label = `${how}${extra.length ? '-wait12s' : ''}`;
    results.push(scenario(label, ({ ud, k1File }) => {
      const r = run(ud, how, ['--k1', k1File, ...extra]);
      return { how: label, status: r.status, worker: r.res, relaunchCheck: r.relaunch };
    }));
  }
  results.push(scenario('early-write', ({ ud, k1File }) => {
    const r = run(ud, 'check', ['--early-key', k1File]); // 새 프로세스가 ready 전에 되써 넣고 바로 확인
    return { how: 'ready 전 쓰기', status: r.status, worker: r.res };
  }));
  const outFile = path.join(root, 'keyrestore-result.json');
  fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results.map((r) => ({ name: r.name, keysDiffer: r.keysDiffer, newkeyDecryptsOld: r.newkeyDecryptsOld, keyAfterRestoreIsK1: r.keyAfterRestoreIsK1, checkDecrypts: r.checkDecrypts, keyAfterCheckIsK1: r.keyAfterCheckIsK1, relaunch: r.restore?.relaunchCheck?.decrypts ?? null, early: r.restore?.worker?.decrypts ?? null })), null, 1));
  console.log(`결과: ${outFile}`);
}
