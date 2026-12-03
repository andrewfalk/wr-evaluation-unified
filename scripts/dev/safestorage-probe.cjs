#!/usr/bin/env node
'use strict';
// scripts/dev/safestorage-probe.cjs — Phase 3 구간 B S0 실측 도구(일회성 개발 도구, `npm run check` 밖).
//
//   node scripts/dev/safestorage-probe.cjs [all|s1|s2|s3|s4|s5|s6|s7]… [--root <빈 폴더>] [--ia32 <electron.exe>]
//
// 한 파일이 세 역할을 한다.
//   - 일반 node로 부르면 지휘자: 새 임시 폴더를 만들고, 그 아래의 빈 폴더를 `--user-data-dir`로 주어 Electron을 여러 번 띄운다.
//   - Electron 안에서(이 파일이 앱 스크립트) 작업자: 한 번의 실행에서 명령 하나를 재고 결과를 JSON 파일로 남긴다.
//   - `-r`로 실리면(환경변수 S0_HOOK=1) 저장소 앱(`electron .`) 기동 보호 훅: userData가 지정한 임시 폴더인지 확인하고 정해진 시간 뒤 끝낸다.
//
// 데이터 보호: 모든 실행은 지휘자가 만든 임시 폴더(표시 파일 `.s0-probe`가 있는 폴더)만 userData로 쓴다. 작업자와 훅은
// 시작하자마자 `app.getPath('userData')`가 그 폴더인지, 실제 데이터 폴더(appData\wr-evaluation-unified) 아래가 아닌지 확인하고
// 아니면 아무것도 하지 않고 끝낸다. 환경변수(APPDATA)로 격리하지 않는다 — Windows의 Electron은 그것을 따르지 않는다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { spawn, spawnSync } = require('child_process');

const MARKER = '.s0-probe';
const PRODUCT_DIR = 'wr-evaluation-unified';
const REPO = path.resolve(__dirname, '..', '..');

// ─────────────────────────────────────────────────────────────────────────────
// 공통
// ─────────────────────────────────────────────────────────────────────────────
function sha12(text) { return crypto.createHash('sha256').update(text).digest('hex').slice(0, 12); }
function errInfo(e) { return e ? { name: e.name, code: e.code, message: String(e.message || e).slice(0, 300) } : null; }
function nowMs() { return Number(process.hrtime.bigint()) / 1e6; }
function sleepSync(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
function median(xs) { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; }
function round(x, d = 1) { const k = 10 ** d; return Math.round(x * k) / k; }
function isUnder(child, parent) {
  const c = path.resolve(child).toLowerCase();
  const p = path.resolve(parent).toLowerCase();
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
}
function realAppDataProductDir() {
  // 지휘자(일반 node)에서 실제 데이터 폴더 위치를 알기 위한 것 — 읽지 않고 경로 비교에만 쓴다.
  return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), PRODUCT_DIR);
}

function summarizeLocalState(userData) {
  const p = path.join(userData, 'Local State');
  if (!fs.existsSync(p)) return { exists: false };
  const raw = fs.readFileSync(p, 'utf8');
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch { /* 해석 실패도 결과다 */ }
  const key = parsed?.os_crypt?.encrypted_key;
  return { exists: true, bytes: raw.length, parses: !!parsed, hasKey: typeof key === 'string', keyHash: typeof key === 'string' ? sha12(key) : null };
}

/** 원칙 4의 쓰기: 임시 파일에 쓰고 fsync → 이름 바꾸기 → 최종 이름으로 다시 열어 fsync. 단계별 시간(ms). */
function atomicWrite(finalPath, data) {
  const tmp = `${finalPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const t0 = nowMs();
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, data); const t1 = nowMs(); fs.fsyncSync(fd); var tWrite = t1 - t0; var tSync1 = nowMs() - t1; } finally { fs.closeSync(fd); }
  const t2 = nowMs();
  fs.renameSync(tmp, finalPath);
  const t3 = nowMs();
  const fd2 = fs.openSync(finalPath, 'r+');
  try { fs.fsyncSync(fd2); } finally { fs.closeSync(fd2); }
  const t4 = nowMs();
  return { write: tWrite, fsyncTmp: tSync1, rename: t3 - t2, fsyncFinal: t4 - t3, total: t4 - t0 };
}

/** 환자 데이터 모양을 흉내 낸 합성 JSON 글자열(실제 값·이름 없음). 크기는 UTF-8 바이트로 센다(한글은 글자당 3바이트). */
function syntheticJson(targetBytes) {
  const rows = [];
  let size = 2;
  let i = 0;
  while (size < targetBytes) {
    const row = { id: `p-${i}`, name: `합성환자${i}`, phase: 'evaluation', memo: '가나다라마바사 abcdefg 0123456789 '.repeat(8), jobs: [{ title: '작업', years: i % 30, tasks: [{ h: 2.5, w: 10 + (i % 7) }] }], n: i * 1.5 };
    const s = JSON.stringify(row);
    rows.push(s);
    size += Buffer.byteLength(s, 'utf8') + 1;
    i += 1;
  }
  return `[${rows.join(',')}]`;
}

/** 이 프로세스가 지금까지 쓴 최고 RSS(MB) — Windows에서는 최고 작업 집합(PeakWorkingSetSize). */
function maxRssMb() { return round(process.resourceUsage().maxRSS / 1024); }

// ─────────────────────────────────────────────────────────────────────────────
// 훅(`-r`, S0_HOOK=1): 저장소 앱을 임시 userData로 띄울 때
// ─────────────────────────────────────────────────────────────────────────────
function runHook() {
  const { app } = require('electron');
  const out = process.env.S0_OUT;
  const expected = process.env.S0_EXPECT_USERDATA;
  const ud = app.getPath('userData');
  const ok = !!expected && path.resolve(ud).toLowerCase() === path.resolve(expected).toLowerCase()
    && fs.existsSync(path.join(ud, MARKER))
    && !isUnder(ud, path.join(app.getPath('appData'), PRODUCT_DIR));
  if (!ok) {
    try { fs.writeFileSync(out, JSON.stringify({ hook: 'refused', userData: ud })); } catch { /* 결과 파일만 */ }
    process.exit(3);
  }
  const quitMs = Number(process.env.S0_QUIT_MS || 8000);
  app.whenReady().then(() => {
    setTimeout(() => {
      try { fs.writeFileSync(out, JSON.stringify({ hook: 'ok', userData: ud, buildTarget: process.env.WR_BUILD_TARGET })); } catch { /* 결과 파일만 */ }
      app.exit(0);
    }, quitMs);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 작업자(Electron 안)
// ─────────────────────────────────────────────────────────────────────────────
function argValue(name) {
  const hit = process.argv.find((a) => a.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : null;
}

function runWorker() {
  const { app } = require('electron');
  const out = argValue('--s0-out');
  const cmd = argValue('--s0-cmd');
  const arg = JSON.parse(Buffer.from(argValue('--s0-arg') || 'e30=', 'base64').toString('utf8'));
  const expected = argValue('--user-data-dir');
  const ud = app.getPath('userData');
  const guardOk = !!expected && path.resolve(ud).toLowerCase() === path.resolve(expected).toLowerCase()
    && fs.existsSync(path.join(ud, MARKER))
    && !isUnder(ud, path.join(app.getPath('appData'), PRODUCT_DIR));
  if (!guardOk || !out) {
    try { if (out) fs.writeFileSync(out, JSON.stringify({ refused: true, userData: ud })); } catch { /* 결과 파일만 */ }
    app.exit(3);
    return;
  }
  const { safeStorage } = require('electron');
  let availBeforeReady;
  try { availBeforeReady = safeStorage.isEncryptionAvailable(); } catch (e) { availBeforeReady = { threw: errInfo(e) }; }

  app.whenReady().then(async () => {
    const result = { cmd, userData: ud, arch: process.arch, electron: process.versions.electron, node: process.versions.node, availBeforeReady };
    try {
      result.availAfterReady = safeStorage.isEncryptionAvailable();
      result.localStateBefore = summarizeLocalState(ud);
      Object.assign(result, await WORKER_COMMANDS[cmd](arg, { app, safeStorage, ud }));
      result.localStateAfter = summarizeLocalState(ud);
      // Local State가 디스크에 나타날 때까지 걸리는 시간(Chromium은 이 파일을 늦게 쓴다)
      if (arg.__pollLocalStateMs) {
        const start = nowMs();
        while (!fs.existsSync(path.join(ud, 'Local State')) && nowMs() - start < arg.__pollLocalStateMs) {
          await new Promise((r) => setTimeout(r, 50));
        }
        result.localStateAppearedAfterMs = fs.existsSync(path.join(ud, 'Local State')) ? round(nowMs() - start) : null;
        result.localStateAfterPoll = summarizeLocalState(ud);
      }
    } catch (e) {
      result.error = errInfo(e);
    }
    fs.writeFileSync(out, JSON.stringify(result, null, 2));
    // 종료 방식: 'quit'(정상 종료 — Chromium이 남은 파일 쓰기를 마친다) · 'exit'(즉시 — 비정상 종료 흉내)
    if (arg.__exit === 'exit') app.exit(0);
    else app.quit();
  });
}

const WORKER_COMMANDS = {
  async info() { return {}; },

  /** 시험 왕복: 암호화 → 복호화가 같은 글자인지(가능 판정 후보). */
  async roundtrip(_arg, { safeStorage }) {
    try {
      const probe = `wr-s0-${crypto.randomBytes(8).toString('hex')}`;
      const back = safeStorage.decryptString(safeStorage.encryptString(probe));
      return { roundtrip: back === probe };
    } catch (e) { return { roundtrip: false, roundtripError: errInfo(e) }; }
  },

  /** 봉투 쓰기 — 키 확인 토큰 흉내. */
  async encrypt({ file, text }, { safeStorage, ud }) {
    const target = path.join(ud, file);
    const cipher = safeStorage.encryptString(text);
    fs.writeFileSync(target, JSON.stringify({ v: 1, enc: 'safeStorage', data: cipher.toString('base64') }));
    return { encrypted: file, cipherPrefix: cipher.subarray(0, 3).toString('latin1'), cipherBytes: cipher.length };
  },

  /** 봉투 또는 장치 키 파일(`enc:` + base64) 읽기. */
  async decrypt({ file, expectText, format }, { safeStorage, ud }) {
    const target = path.join(ud, file);
    if (!fs.existsSync(target)) return { decrypt: 'absent' };
    const raw = fs.readFileSync(target, 'utf8');
    const b64 = format === 'devicekey' ? raw.slice(4) : JSON.parse(raw).data;
    try {
      const plain = safeStorage.decryptString(Buffer.from(b64, 'base64'));
      return { decrypt: 'ok', match: expectText === undefined ? null : plain === expectText, plainBytes: plain.length };
    } catch (e) {
      return { decrypt: 'threw', decryptError: errInfo(e) };
    }
  },

  /** S0 3: 1·5·20 MB 글자열의 암·복호화와 원칙 4의 쓰기. */
  async timing({ sizesMb, reps }, { safeStorage, ud }) {
    const dir = path.join(ud, 'timing');
    fs.mkdirSync(dir, { recursive: true });
    const rows = [];
    for (const mb of sizesMb) {
      const text = syntheticJson(mb * 1024 * 1024);
      const enc = [], dec = [], b64 = [], write = [], read = [];
      let lastWrite = null;
      for (let i = 0; i < reps; i += 1) {
        let t = nowMs(); const cipher = safeStorage.encryptString(text); enc.push(nowMs() - t);
        t = nowMs(); const envelope = JSON.stringify({ v: 1, enc: 'safeStorage', data: cipher.toString('base64') }); b64.push(nowMs() - t);
        lastWrite = atomicWrite(path.join(dir, `item-${mb}.enc`), envelope); write.push(lastWrite.total);
        t = nowMs();
        const back = JSON.parse(fs.readFileSync(path.join(dir, `item-${mb}.enc`), 'utf8'));
        const plain = safeStorage.decryptString(Buffer.from(back.data, 'base64'));
        read.push(nowMs() - t);
        t = nowMs(); safeStorage.decryptString(cipher); dec.push(nowMs() - t);
        if (plain !== text) throw new Error('timing roundtrip mismatch');
      }
      rows.push({ mb, textBytes: Buffer.byteLength(text, 'utf8'), textChars: text.length, encryptMs: round(median(enc)), decryptMs: round(median(dec)), envelopeMs: round(median(b64)), atomicWriteMs: round(median(write)), lastWriteSteps: Object.fromEntries(Object.entries(lastWrite).map(([k, v]) => [k, round(v, 2)])), readDecryptMs: round(median(read)) });
    }
    return { timing: rows };
  },

  /** S0 4: 열린 파일·연속 쓰기 아래의 이름 바꾸기. */
  async rename({ cycles }, { ud }) {
    const dir = path.join(ud, 'rename');
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, 'target.enc');
    fs.writeFileSync(target, 'old');
    const cases = [];
    const hold = async (file, share, holdMs, fn) => {
      const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        "$f=[System.IO.File]::Open($env:S0_HOLD,'Open','Read',$env:S0_SHARE); [Console]::Out.WriteLine('OPEN'); [Console]::Out.Flush(); Start-Sleep -Milliseconds ([int]$env:S0_HOLD_MS); $f.Close()"],
      { env: { ...process.env, S0_HOLD: file, S0_SHARE: share, S0_HOLD_MS: String(holdMs) }, stdio: ['ignore', 'pipe', 'pipe'] });
      await new Promise((resolve, reject) => {
        let buf = '';
        ps.stdout.on('data', (d) => { buf += d; if (buf.includes('OPEN')) resolve(); });
        ps.on('exit', () => reject(new Error('holder exited before OPEN')));
      });
      const r = fn();
      await new Promise((resolve) => ps.on('exit', resolve));
      return r;
    };
    const tryRenameWithRetry = (from, to, budgetMs) => {
      const start = nowMs();
      const errors = {};
      let attempts = 0;
      for (;;) {
        attempts += 1;
        try { fs.renameSync(from, to); return { ok: true, attempts, ms: round(nowMs() - start), errors }; } catch (e) {
          errors[e.code] = (errors[e.code] || 0) + 1;
          if (nowMs() - start > budgetMs) return { ok: false, attempts, ms: round(nowMs() - start), errors };
          sleepSync(10);
        }
      }
    };
    // R1: 다른 프로세스가 대상 파일을 "읽기 공유만" 허용하고 연다 → 대상 위로 이름 바꾸기
    for (const [label, share, which] of [
      ['R1 대상 열림(공유 Read)', 'Read', 'target'],
      ['R2 대상 열림(공유 ReadWrite,Delete)', 'ReadWrite, Delete', 'target'],
      ['R3 원본 임시 파일 열림(공유 Read)', 'Read', 'source'],
    ]) {
      const tmp = path.join(dir, `t-${cases.length}.tmp`);
      fs.writeFileSync(tmp, 'new');
      if (!fs.existsSync(target)) fs.writeFileSync(target, 'old');
      const r = await hold(which === 'target' ? target : tmp, share, 1500, () => tryRenameWithRetry(tmp, target, 3000));
      cases.push({ label, ...r });
      try { fs.unlinkSync(tmp); } catch { /* 옮겨졌으면 없음 */ }
    }
    // R4: 같은 프로세스가 대상을 fs.openSync로 연 채(libuv 공유 플래그) 이름 바꾸기
    {
      const tmp = path.join(dir, 't-self.tmp');
      fs.writeFileSync(tmp, 'new');
      const fd = fs.openSync(target, 'r');
      try { cases.push({ label: 'R4 같은 프로세스가 대상을 열어 둠', ...tryRenameWithRetry(tmp, target, 1000) }); } finally { fs.closeSync(fd); }
    }
    // R5: 연속 쓰기(원칙 4의 쓰기 반복) — 실시간 검사 아래의 일시 실패를 센다
    const errs = {};
    let retried = 0;
    let maxRetryMs = 0;
    const t0 = nowMs();
    for (let i = 0; i < cycles; i += 1) {
      const final = path.join(dir, `cycle-${i % 20}.enc`);
      const tmp = `${final}.${i}.tmp`;
      const fd = fs.openSync(tmp, 'w'); fs.writeSync(fd, `x${i}`.repeat(500)); fs.fsyncSync(fd); fs.closeSync(fd);
      const r = tryRenameWithRetry(tmp, final, 5000);
      if (r.attempts > 1) { retried += 1; maxRetryMs = Math.max(maxRetryMs, r.ms); }
      for (const [k, v] of Object.entries(r.errors)) errs[k] = (errs[k] || 0) + v;
      if (!r.ok) throw new Error(`cycle ${i} rename failed: ${JSON.stringify(r.errors)}`);
      const fd2 = fs.openSync(final, 'r+'); fs.fsyncSync(fd2); fs.closeSync(fd2);
    }
    cases.push({ label: `R5 연속 ${cycles}회`, retried, maxRetryMs, errors: errs, totalMs: round(nowMs() - t0) });
    return { rename: cases };
  },

  /** S0 5: 백업 키 유도(scrypt)와 큰 본문의 압축·암호화. */
  async scrypt({ params, bodiesMb }) {
    const rows = [];
    for (const p of params) {
      const rss0 = process.memoryUsage().rss;
      const t = nowMs();
      try {
        crypto.scryptSync('s0-probe-password', crypto.randomBytes(16), 32, { N: p.N, r: p.r, p: p.p, maxmem: p.maxmem });
        rows.push({ ...p, ms: round(nowMs() - t), rssDeltaMb: round((process.memoryUsage().rss - rss0) / 1048576) });
      } catch (e) { rows.push({ ...p, error: errInfo(e) }); }
    }
    const bodies = [];
    for (const mb of bodiesMb) {
      const row = { mb };
      try {
        let text = syntheticJson(mb * 1024 * 1024);
        const key = crypto.randomBytes(32);
        const iv = crypto.randomBytes(12);
        let t = nowMs();
        const packed = zlib.deflateRawSync(Buffer.from(text, 'utf8'), { level: 6 });
        row.deflateMs = round(nowMs() - t); row.compressedMb = round(packed.length / 1048576, 2);
        t = nowMs();
        const c = crypto.createCipheriv('aes-256-gcm', key, iv);
        const sealed = Buffer.concat([c.update(packed), c.final()]);
        const tag = c.getAuthTag();
        row.gcmEncMs = round(nowMs() - t);
        t = nowMs();
        const d = crypto.createDecipheriv('aes-256-gcm', key, iv); d.setAuthTag(tag);
        const opened = Buffer.concat([d.update(sealed), d.final()]);
        row.gcmDecMs = round(nowMs() - t);
        t = nowMs();
        const unpacked = zlib.inflateRawSync(opened, { maxOutputLength: Math.min(Buffer.byteLength(text, 'utf8') + 1024, require('buffer').constants.MAX_LENGTH) });
        row.inflateMs = round(nowMs() - t);
        row.roundtrip = unpacked.length === Buffer.byteLength(text, 'utf8');
        row.textBytes = Buffer.byteLength(text, 'utf8'); row.textChars = text.length;
        row.rssAfterMb = round(process.memoryUsage().rss / 1048576); row.maxRssSoFarMb = maxRssMb();
        text = null;
      } catch (e) { row.error = errInfo(e); row.rssAfterMb = round(process.memoryUsage().rss / 1048576); row.maxRssSoFarMb = maxRssMb(); }
      bodies.push(row);
      if (global.gc) global.gc();
    }
    return { scrypt: rows, bodies, heapLimitMb: round(require('v8').getHeapStatistics().heap_size_limit / 1048576) };
  },

  /** S0 6: 저장·열기 창이 개발 실행에서 뜨는지 — 창을 찾아 닫기(WM_CLOSE = 취소)로 확인한다. */
  async dialog(_arg, { ud }) {
    const { BrowserWindow, dialog } = require('electron');
    const win = new BrowserWindow({ width: 400, height: 300, show: true, webPreferences: { sandbox: true, contextIsolation: true } });
    const rows = [];
    for (const kind of ['save', 'open']) {
      const title = `WR-S0-PROBE-${kind.toUpperCase()}-${process.pid}`;
      const pending = kind === 'save'
        ? dialog.showSaveDialog(win, { title, defaultPath: path.join(ud, 's0.wrbackup'), filters: [{ name: 'WR backup', extensions: ['wrbackup'] }] })
        : dialog.showOpenDialog(win, { title, defaultPath: ud, properties: ['openFile'], filters: [{ name: 'WR backup', extensions: ['wrbackup'] }] });
      const closerDone = closeWindowByTitle(title, process.pid);
      const timeout = new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), 15000));
      const settled = await Promise.race([pending, timeout]);
      const closer = await Promise.race([closerDone, new Promise((resolve) => setTimeout(() => resolve({ found: null, detail: 'closer timeout' }), 15000))]);
      rows.push({ kind, foundWindow: closer.found, closer: closer.detail, settled: settled.timeout ? 'timeout' : { canceled: settled.canceled } });
      if (settled.timeout) break;
    }
    win.destroy();
    return { dialog: rows };
  },
};

/**
 * 이 프로세스의 최상위 창 가운데 제목이 title인 것을 찾아 WM_CLOSE를 보낸다(대화상자의 "취소"와 같다).
 * 창이 뜰 때까지 최대 10초 기다리고, 못 찾으면 그 프로세스의 보이는 최상위 창 제목·클래스를 적는다.
 * 돌려주는 Promise는 찾기 프로세스가 끝나고 출력이 다 모인 뒤 { found, detail }로 풀린다.
 */
function closeWindowByTitle(title, pid) {
  const ps = `
Add-Type -TypeDefinition @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class S0W {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static List<string> Seen = new List<string>();
  public static IntPtr Find(uint want, string title) {
    IntPtr hit = IntPtr.Zero; Seen.Clear();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      uint p; GetWindowThreadProcessId(h, out p); if (p != want || !IsWindowVisible(h)) return true;
      StringBuilder t = new StringBuilder(512); GetWindowText(h, t, 512); StringBuilder c = new StringBuilder(256); GetClassName(h, c, 256);
      Seen.Add(c.ToString() + ":" + t.ToString()); if (t.ToString() == title) { hit = h; return false; } return true; }, IntPtr.Zero);
    return hit; } }
"@
for ($i = 0; $i -lt 100; $i++) { $h = [S0W]::Find([uint32]$env:S0_PID, $env:S0_TITLE); if ($h -ne [IntPtr]::Zero) { [void][S0W]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero); "FOUND $i"; exit 0 }; Start-Sleep -Milliseconds 100 }
"NOTFOUND " + ([S0W]::Seen -join ' | ')`;
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { env: { ...process.env, S0_TITLE: title, S0_PID: String(pid) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let buf = '';
  let errBuf = '';
  child.stdout.on('data', (d) => { buf += d; });
  child.stderr.on('data', (d) => { errBuf += d; });
  // 'close'는 출력 흐름까지 닫힌 뒤에 온다 — 결과는 그때 확정한다
  return new Promise((resolve) => {
    child.on('close', () => resolve({ found: /^FOUND /m.test(buf), detail: `${buf.trim()}${errBuf ? ` / stderr: ${errBuf.trim().slice(0, 300)}` : ''}` }));
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 지휘자(일반 node)
// ─────────────────────────────────────────────────────────────────────────────
function makeRoot(rootArg) {
  const root = rootArg ? path.resolve(rootArg) : fs.mkdtempSync(path.join(os.tmpdir(), 'wr-s0-'));
  if (isUnder(root, realAppDataProductDir()) || isUnder(realAppDataProductDir(), root)) throw new Error(`root가 실제 데이터 폴더와 겹친다: ${root}`);
  fs.mkdirSync(root, { recursive: true });
  if (fs.readdirSync(root).some((n) => n !== MARKER)) throw new Error(`root가 비어 있지 않다: ${root}`);
  fs.writeFileSync(path.join(root, MARKER), 'S0 probe root\n');
  return root;
}

function newUserData(root, name) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, MARKER), 'S0 probe userData\n');
  return dir;
}

function electronBinary(arch, ctx) {
  if (arch === 'ia32') {
    if (!ctx.ia32) throw new Error('ia32 실행 파일이 없다(--ia32 <electron.exe>)');
    return ctx.ia32;
  }
  return require(path.join(REPO, 'node_modules', 'electron')); // 실행 파일 경로
}

let runSeq = 0;
function worker(ctx, userData, cmd, arg = {}, { arch = 'x64', extraArgs = [] } = {}) {
  runSeq += 1;
  const out = path.join(ctx.root, `run-${String(runSeq).padStart(3, '0')}-${cmd}.json`);
  const argB64 = Buffer.from(JSON.stringify(arg)).toString('base64');
  const r = spawnSync(electronBinary(arch, ctx), [...extraArgs, __filename, `--user-data-dir=${userData}`, `--s0-cmd=${cmd}`, `--s0-arg=${argB64}`, `--s0-out=${out}`], { encoding: 'utf8', timeout: 180000, windowsHide: true });
  if (!fs.existsSync(out)) return { cmd, exit: r.status, signal: r.signal, stderr: (r.stderr || '').slice(-600), missing: true };
  const res = JSON.parse(fs.readFileSync(out, 'utf8'));
  if (res.refused) throw new Error(`작업자가 userData 확인에서 거부했다: ${res.userData}`);
  res.localStateOnDiskAfterProcess = summarizeLocalState(userData); // 프로세스가 끝난 뒤 디스크에 남은 것
  return res;
}

function appRun(ctx, userData, target, quitMs = 8000) {
  runSeq += 1;
  const out = path.join(ctx.root, `run-${String(runSeq).padStart(3, '0')}-app-${target}.json`);
  const env = { ...process.env, S0_HOOK: '1', S0_OUT: out, S0_EXPECT_USERDATA: userData, S0_QUIT_MS: String(quitMs), WR_BUILD_TARGET: target };
  if (target === 'intranet') env.WR_INTRANET_URL = 'http://127.0.0.1:9'; // 닿지 않는 주소 — 서버에 접속하지 않는다
  else delete env.WR_INTRANET_URL;
  const r = spawnSync(electronBinary('x64', ctx), ['-r', __filename, '.', `--user-data-dir=${userData}`], { cwd: REPO, env, encoding: 'utf8', timeout: 60000, windowsHide: true });
  const res = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : { missing: true, exit: r.status, stderr: (r.stderr || '').slice(-600) };
  if (res.hook === 'refused') throw new Error(`앱 훅이 userData 확인에서 거부했다: ${res.userData}`);
  return { ...res, exit: r.status, files: fs.readdirSync(userData).filter((n) => !['Cache', 'Code Cache', 'GPUCache', 'blob_storage', 'Session Storage', 'Local Storage', 'Network', 'Crashpad', 'DawnCache', 'shared_proto_db', 'VideoDecodeStats', 'WebStorage', 'Service Worker', 'IndexedDB'].includes(n)) };
}

const KEYCHECK = { file: 'keycheck.enc', text: 'wr-keycheck-v1' };

const SCENARIOS = {
  /** S0 1: Local State 의존 — 지움·바꿈·깨짐·키 칸 없음. */
  s1(ctx) {
    const steps = [];
    // 1-0 키가 디스크에 남는 시점: 첫 암호화 직후 즉시 종료 / 기다리기 / 정상 종료
    const P1 = newUserData(ctx.root, 's1-P1');
    steps.push(['1-0a 첫 암호화 직후 즉시 종료(app.exit)', worker(ctx, P1, 'encrypt', { ...KEYCHECK, __exit: 'exit' })]);
    steps.push(['1-0a 그 뒤 다시 켜서 복호화', worker(ctx, P1, 'decrypt', { file: KEYCHECK.file, expectText: KEYCHECK.text })]);
    const P2 = newUserData(ctx.root, 's1-P2');
    steps.push(['1-0b 첫 암호화 뒤 Local State가 나타날 때까지 기다림(최대 60초)', worker(ctx, P2, 'encrypt', { ...KEYCHECK, __exit: 'exit', __pollLocalStateMs: 60000 })]);
    const P3 = newUserData(ctx.root, 's1-P3');
    steps.push(['1-0c 첫 암호화 뒤 정상 종료(app.quit)', worker(ctx, P3, 'encrypt', KEYCHECK)]);
    steps.push(['1-0c 그 뒤 다시 켜서 복호화', worker(ctx, P3, 'decrypt', { file: KEYCHECK.file, expectText: KEYCHECK.text })]);
    const P4 = newUserData(ctx.root, 's1-P4');
    steps.push(['1-0d 암호화 없이 시험 왕복만 하고 즉시 종료', worker(ctx, P4, 'roundtrip', { __exit: 'exit' })]);

    const A = newUserData(ctx.root, 's1-A');
    const B = newUserData(ctx.root, 's1-B');
    steps.push(['A info(첫 실행, Local State 없음)', worker(ctx, A, 'info')]);
    steps.push(['A 암호화 keycheck', worker(ctx, A, 'encrypt', KEYCHECK)]);
    steps.push(['A 같은 상태로 복호화', worker(ctx, A, 'decrypt', { file: KEYCHECK.file, expectText: KEYCHECK.text })]);
    steps.push(['B 암호화 keycheck(다른 키)', worker(ctx, B, 'encrypt', KEYCHECK)]);
    const lsA = path.join(A, 'Local State');
    const saveA = fs.readFileSync(lsA);
    // 1-a Local State 지움
    fs.unlinkSync(lsA);
    steps.push(['1-a Local State 지운 뒤 복호화', worker(ctx, A, 'decrypt', { file: KEYCHECK.file, expectText: KEYCHECK.text })]);
    steps.push(['1-a 그 뒤 시험 왕복', worker(ctx, A, 'roundtrip')]);
    // 원래 Local State로 되돌리면 다시 풀리는지(새 키가 덮어썼는지)
    fs.writeFileSync(lsA, saveA);
    steps.push(['1-a′ 원래 Local State로 되돌린 뒤 복호화', worker(ctx, A, 'decrypt', { file: KEYCHECK.file, expectText: KEYCHECK.text })]);
    // 1-b 다른 userData의 Local State로 바꿈
    fs.copyFileSync(path.join(B, 'Local State'), lsA);
    steps.push(['1-b B의 Local State로 바꾼 뒤 복호화', worker(ctx, A, 'decrypt', { file: KEYCHECK.file, expectText: KEYCHECK.text })]);
    fs.writeFileSync(lsA, saveA);
    // 1-c 깨진 Local State
    fs.writeFileSync(lsA, '{ this is not json');
    steps.push(['1-c 깨진 Local State로 복호화', worker(ctx, A, 'decrypt', { file: KEYCHECK.file, expectText: KEYCHECK.text })]);
    fs.writeFileSync(lsA, saveA);
    // 1-d 키 칸만 없는 Local State
    const parsed = JSON.parse(saveA.toString('utf8'));
    delete parsed.os_crypt.encrypted_key;
    fs.writeFileSync(lsA, JSON.stringify(parsed));
    steps.push(['1-d 키 칸 없는 Local State로 복호화', worker(ctx, A, 'decrypt', { file: KEYCHECK.file, expectText: KEYCHECK.text })]);
    fs.writeFileSync(lsA, saveA);
    // 1-e 읽기 전용 Local State(덮어쓰기가 막힐 때)
    fs.unlinkSync(lsA);
    fs.writeFileSync(lsA, '{ broken');
    fs.chmodSync(lsA, 0o444);
    steps.push(['1-e 깨진 + 읽기 전용 Local State로 복호화', worker(ctx, A, 'decrypt', { file: KEYCHECK.file, expectText: KEYCHECK.text })]);
    fs.chmodSync(lsA, 0o666);
    fs.writeFileSync(lsA, saveA);
    steps.push(['되돌린 뒤 복호화', worker(ctx, A, 'decrypt', { file: KEYCHECK.file, expectText: KEYCHECK.text })]);
    return steps;
  },

  /** S0 2: 같은 userData에서 작업자(개발 Electron) · 독립형 앱 · 인트라넷 앱 사이 교차 복호화. */
  s2(ctx) {
    const steps = [];
    const A = newUserData(ctx.root, 's2-A');
    steps.push(['작업자 암호화 keycheck', worker(ctx, A, 'encrypt', KEYCHECK)]);
    steps.push(['독립형 앱 개발 실행(같은 userData)', appRun(ctx, A, 'standalone')]);
    steps.push(['작업자 복호화(독립형 실행 뒤)', worker(ctx, A, 'decrypt', { file: KEYCHECK.file, expectText: KEYCHECK.text })]);
    steps.push(['인트라넷 앱 개발 실행(같은 userData, 닿지 않는 서버 주소) — 장치 키를 safeStorage로 쓴다', appRun(ctx, A, 'intranet')]);
    steps.push(['작업자가 인트라넷 앱이 쓴 장치 키를 복호화', worker(ctx, A, 'decrypt', { file: 'wr-device-key.enc', format: 'devicekey' })]);
    steps.push(['작업자 복호화 keycheck(인트라넷 실행 뒤)', worker(ctx, A, 'decrypt', { file: KEYCHECK.file, expectText: KEYCHECK.text })]);
    steps.push(['인트라넷 앱 두 번째 실행(자기 장치 키를 다시 읽는다)', appRun(ctx, A, 'intranet')]);
    steps.push(['작업자 복호화 장치 키(두 번째 실행 뒤 — 바뀌지 않았는지)', worker(ctx, A, 'decrypt', { file: 'wr-device-key.enc', format: 'devicekey' })]);
    if (ctx.ia32) {
      steps.push(['ia32 작업자가 x64가 쓴 keycheck 복호화', worker(ctx, A, 'decrypt', { file: KEYCHECK.file, expectText: KEYCHECK.text }, { arch: 'ia32' })]);
    }
    return steps;
  },

  /** S0 3: 크기별 시간. */
  s3(ctx) {
    const steps = [];
    for (const arch of ctx.ia32 ? ['x64', 'ia32'] : ['x64']) {
      const A = newUserData(ctx.root, `s3-${arch}`);
      steps.push([`${arch} 1·5·20 MB(중앙값 5회)`, worker(ctx, A, 'timing', { sizesMb: [0.05, 1, 5, 20], reps: 5 }, { arch })]);
    }
    return steps;
  },

  /** S0 4: 이름 바꾸기 실패 양상. */
  s4(ctx) {
    const A = newUserData(ctx.root, 's4');
    return [['열린 파일·연속 쓰기', worker(ctx, A, 'rename', { cycles: 2000 })]];
  },

  /** S0 5: scrypt·큰 본문(x64·ia32). */
  s5(ctx) {
    const steps = [];
    const params = [
      { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 },
    ];
    for (const arch of ctx.ia32 ? ['x64', 'ia32'] : ['x64']) {
      const A = newUserData(ctx.root, `s5-${arch}`);
      steps.push([`${arch} scrypt + 본문 압축·암호화`, worker(ctx, A, 'scrypt', { params, bodiesMb: [10, 50, 100, 200, 300] }, { arch, extraArgs: ['--js-flags=--expose-gc'] })]);
    }
    return steps;
  },

  /** S0 6: 저장·열기 창(개발 실행). */
  s6(ctx) {
    const A = newUserData(ctx.root, 's6');
    return [['저장·열기 창', worker(ctx, A, 'dialog')]];
  },

  /** S0 7: 저장소 볼륨의 파일 시스템 판별 방법 후보(새 외부 패키지 없이). 임시 폴더의 볼륨으로만 잰다. */
  s7(ctx) {
    const target = ctx.root;
    const rows = [];
    const run = (label, file, args, env = {}) => {
      const t = nowMs();
      const r = spawnSync(file, args, { encoding: 'utf8', timeout: 30000, windowsHide: true, env: { ...process.env, ...env } });
      rows.push({ label, ms: round(nowMs() - t), exit: r.status, error: r.error ? errInfo(r.error) : null, out: (r.stdout || '').trim().slice(0, 300), err: (r.stderr || '').trim().slice(0, 200) });
    };
    run('Electron의 Node에 fs.statfs가 있는지', electronBinary('x64', ctx), ['-e', "console.log(process.versions.node, typeof require('fs').statfs)"], { ELECTRON_RUN_AS_NODE: '1' });
    run('PowerShell DriveInfo(드라이브 문자)', 'powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "([System.IO.DriveInfo]([System.IO.Path]::GetPathRoot($env:S0_PATH))).DriveFormat + ' ' + ([System.IO.DriveInfo]([System.IO.Path]::GetPathRoot($env:S0_PATH))).DriveType"], { S0_PATH: target });
    run('PowerShell P/Invoke GetVolumePathNameW + GetVolumeInformationW', 'powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
Add-Type -TypeDefinition @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class S0V {
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool GetVolumePathNameW(string p, StringBuilder v, uint n);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool GetVolumeInformationW(string r, StringBuilder n, uint nn, out uint s, out uint m, out uint f, StringBuilder fs, uint fsn);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] public static extern uint GetDriveTypeW(string r);
}
"@
$v = New-Object System.Text.StringBuilder 1024; if (-not [S0V]::GetVolumePathNameW($env:S0_PATH, $v, 1024)) { "ERR path"; exit 2 }
$n = New-Object System.Text.StringBuilder 261; $f = New-Object System.Text.StringBuilder 261; $s=0; $m=0; $fl=0
if (-not [S0V]::GetVolumeInformationW($v.ToString(), $n, 261, [ref]$s, [ref]$m, [ref]$fl, $f, 261)) { "ERR info"; exit 3 }
$v.ToString() + ' ' + $f.ToString() + ' type=' + [S0V]::GetDriveTypeW($v.ToString()) + ' flags=0x' + $fl.ToString('x')`], { S0_PATH: target });
    run('wmic logicaldisk', 'wmic', ['logicaldisk', 'where', `DeviceID='${path.parse(target).root.slice(0, 2)}'`, 'get', 'FileSystem,DriveType', '/value']);
    run('fsutil fsinfo volumeinfo(관리자 아님)', 'fsutil', ['fsinfo', 'volumeinfo', path.parse(target).root.slice(0, 2)]);
    rows.push({ label: '임시 폴더 실제 경로', realpath: fs.realpathSync.native(target), root: path.parse(fs.realpathSync.native(target)).root });
    return [['파일 시스템 판별', { s7: rows }]];
  },
};

async function runOrchestrator() {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
  const ctx = { root: makeRoot(opt('--root')), ia32: opt('--ia32') };
  const wanted = args.length === 0 || args.includes('all') ? Object.keys(SCENARIOS) : args;
  const report = { at: new Date().toISOString(), os: `${os.type()} ${os.release()} ${os.arch()}`, cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model, root: ctx.root, ia32: !!ctx.ia32, results: {} };
  for (const name of wanted) {
    if (!SCENARIOS[name]) throw new Error(`모르는 시나리오: ${name}`);
    process.stderr.write(`[s0] ${name}…\n`);
    report.results[name] = SCENARIOS[name](ctx).map(([label, r]) => ({ label, ...r }));
  }
  const outFile = path.join(ctx.root, 'report.json');
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
  process.stdout.write(`${outFile}\n`);
}

if (process.env.S0_HOOK === '1' && process.versions.electron) runHook();
else if (process.versions.electron) runWorker();
else runOrchestrator().catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exit(1); });
