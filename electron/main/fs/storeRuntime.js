'use strict';
// electron/main/fs/storeRuntime.js — 독립형 저장소의 연결부(REFACTORING_ROADMAP Phase 3 P3-24b, 구간 B 계획 2절 · 3절 · 4절 · 원칙 8)
//
// 창을 만들기 전에(main.js의 F5 자리) prepareStandaloneStore()가 저장소를 준비하고, IPC(fs 16채널 · store 채널)는 getStoreFacade()로
// 같은 파사드를 쓴다. 저장소 연산은 모두 동기다(F2 — 핸들러끼리 끼어들지 않는다). 이 파일만 Electron(app·safeStorage·BrowserWindow)과
// 실제 fs·시계에 닿는다 — 규칙은 storeFacade·storeState·plainMigration에 있다.
//   - 원칙 8 개발 실행 보호: 패키지되지 않은 실행의 userData가 기본 경로(appData\wr-evaluation-unified — 대소문자 무시)이면 저장소를
//     열지 않는다(읽기·쓰기·이전 모두 거부 — locked(dev_default_userdata)). 환경변수로 켜지 않는다.
//   - 재부팅 확인의 두 원천은 createBootClock()만 쓴다(os.uptime·process.hrtime을 여기서 직접 부르지 않는다, process.uptime 금지).
//   - 열쇠가 디스크(Local State의 os_crypt.encrypted_key)에 적힌 것을 본 뒤에만 정본 전환·빈 암호화 저장소 만들기(3절 — 멈춤 ①):
//     없으면 고정 문구 안내 창을 띄우고 기다린다(상한 15초). 넘기면 이번 실행은 평문(forcePlainThisRun).
//   - 평문 합계가 20 MB 이상이면 이전 전에 고정 문구 안내 창(preload·IPC 없음)을 띄우고, 메인 창을 만든 뒤에 닫는다(4절 · F22).
//   - 준비가 예외로 끝나도 창은 띄우고 locked(prepare_failed)로 연다(3절).
const fsReal = require('fs');
const path = require('path');
const { getDataPaths } = require('../../paths');
const { createAtomicFile } = require('./atomicFile');
const { createSecureStore } = require('./secureStore');
const { createPlainStore } = require('./plainStore');
const { createStoreState, defaultMeta } = require('./storeState');
const { createPlainArchive } = require('./plainArchive');
const { createStoreFacade, openStandaloneStore } = require('./storeFacade');
const { createBootClock } = require('./bootClock');
const { lockInfo, chooseGenerationLocked, detachLocked, writeKeyBackupIfChanged, restoreKeyLocked, finishKeyRestore } = require('./storeLocked');

/** 기본 userData 폴더 이름(package.json name — 설치본·개발 실행이 함께 쓰는 자리, F6) */
const DEFAULT_USERDATA_DIRNAME = 'wr-evaluation-unified';
const KEY_WAIT_LIMIT_MS = 15_000;
const KEY_WAIT_POLL_MS = 500;
const BIG_PLAIN_BYTES = 20 * 1024 * 1024;
const DPAPI_PREFIX = 'DPAPI';
const GUIDE_PAINT_MS = 100;

const GUIDE_TEXT = Object.freeze({
  key_wait: '처음 실행을 준비하고 있습니다. 잠시만 기다려 주세요.',
  big_migration: '저장된 데이터를 암호화 저장소로 옮기고 있습니다. 데이터가 많아 시간이 걸릴 수 있습니다. 창을 닫지 마세요.',
});

let current = null; // { facade, startId, env, lock } — 이 프로세스의 저장소(한 곳). env: 잠긴 저장소의 푸는 동작이 쓰는 것 · lock: 잠김 화면 정보
let lastSentStatus = null;
let lastDeps = null; // 다시 준비(잠김 화면의 "다시 시도")에 쓰는 첫 준비의 의존성
let reopening = null; // 다시 준비는 한 번에 하나
/** 주기 작업 간격(6절 — 창을 만든 직후 1회 + 6시간마다) */
const MAINTENANCE_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** 같은 폴더인가(대소문자 무시 · 정규화 — Windows 경로). */
function samePath(a, b) {
  return path.resolve(a).replace(/[\\/]+$/, '').toLowerCase() === path.resolve(b).replace(/[\\/]+$/, '').toLowerCase();
}

/** 개발 실행이 기본 userData를 쓰는가(원칙 8 — --user-data-dir로 그 경로를 줘도 같다). */
function isDevRunOnDefaultUserData(app, fs = fsReal) {
  if (app.isPackaged) return false;
  const ud = app.getPath('userData');
  const def = path.join(app.getPath('appData'), DEFAULT_USERDATA_DIRNAME);
  if (samePath(ud, def)) return true;
  // 같은 폴더의 다른 표기(짧은 이름 · 정션 · subst 등) — 둘 다 있으면 실제 경로로도 견준다(멈춤 ② T5 · 원칙 8). 경로만 본다(파일을 읽지 않는다).
  // 어느 쪽이 없으면(ENOENT) 같은 폴더일 수 없다. 그 밖의 이유로 실제 경로를 구하지 못하면 기본 경로로 본다 — 잠근다(U6)
  try { return samePath(fs.realpathSync.native(ud), fs.realpathSync.native(def)); } catch (err) { return err?.code !== 'ENOENT'; }
}

/** 시작 id — 보관 폴더·기록 이름에 쓰므로 파일 이름에 쓸 수 있는 글자만(영숫자·-). */
function makeStartId(now, pid) {
  return `run-${String(now).replace(/[^0-9]/g, '')}-${String(pid).replace(/[^0-9]/g, '')}`;
}

/** DPAPI 공급자 GUID(df9d8cd0-1501-11d1-8c7a-00c04fc297eb)의 바이트 순서 — 보호된 자료(blob)의 5번째 바이트부터 */
const DPAPI_PROVIDER = Buffer.from('d08c9ddf0115d1118c7a00c04fc297eb', 'hex');

/**
 * DPAPI 보호 자료(CryptProtectData 출력)의 구조가 온전한가 — 고정 머리(버전 1 · 공급자 GUID)를 확인하고 길이 칸을 따라가
 * 끝까지 정확히 맞아떨어지는지 본다(잘리거나 덧붙은 값은 거짓). 풀어 보지는 않는다 — 다른 PC의 온전한 자료는 가려내지 못한다.
 */
function isDpapiBlob(b) {
  let o = 0;
  const u32 = () => {
    if (o + 4 > b.length) throw new Error('short');
    const v = b.readUInt32LE(o);
    o += 4;
    return v;
  };
  const skip = (n) => {
    if (n > b.length - o) throw new Error('short');
    o += n;
  };
  try {
    if (u32() !== 1) return false;
    if (b.length < o + 16 || !b.subarray(o, o + 16).equals(DPAPI_PROVIDER)) return false;
    o += 16;
    u32(); skip(16); u32(); // 마스터 키 버전 · 마스터 키 GUID · 플래그
    skip(u32()); // 설명
    u32(); u32(); skip(u32()); skip(u32()); // 암호 알고리즘 · 길이 · 솔트 · HMAC 키
    u32(); u32(); skip(u32()); // 해시 알고리즘 · 길이 · HMAC2 키
    const dataLen = u32();
    skip(dataLen);
    const signLen = u32();
    skip(signLen);
    return dataLen > 0 && signLen > 0 && o === b.length;
  } catch {
    return false;
  }
}

/**
 * 디스크의 Local State에 열쇠 칸이 있는가(S0 1번 — 새 데이터 폴더는 약 10초 뒤에야 적힌다). 읽지 못하면 없음.
 * 값이 DPAPI 형식(base64를 풀면 'DPAPI' 뒤에 구조가 온전한 보호 자료)일 때만 있다고 본다 — 손상·잘린 값이면 바탕 프로그램이
 * 메모리에 새 열쇠를 만들고 나중에야 디스크에 적으므로(S0) 그때까지 기다린다(P3-24b 검토).
 */
function localStateKeyOnDisk(fs, userDataDir) {
  return localStateKeyValue(fs, userDataDir) !== null;
}

/** Local State의 열쇠 칸 값 — DPAPI 형식(구조가 온전함)일 때만, 아니면 null(열쇠 사본 · 되돌리기 — P3-24d) */
function localStateKeyValue(fs, userDataDir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(userDataDir, 'Local State'), 'utf8'));
    const v = j?.os_crypt?.encrypted_key;
    if (typeof v !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return null;
    const raw = Buffer.from(v, 'base64');
    if (raw.subarray(0, DPAPI_PREFIX.length).toString('latin1') !== DPAPI_PREFIX) return null;
    return isDpapiBlob(raw.subarray(DPAPI_PREFIX.length)) ? v : null;
  } catch {
    return null;
  }
}

/** safeStorage 왕복 시험(쓸 수 있고, 같은 글자로 돌아오는가). */
function cryptoRoundTrip(safeStorage) {
  try {
    if (!safeStorage.isEncryptionAvailable()) return false;
    const probe = 'wr-store-roundtrip';
    return safeStorage.decryptString(safeStorage.encryptString(probe)) === probe;
  } catch {
    return false;
  }
}

/** 이전이 일어날 수 있는 상태에서 옛 경로 평문의 합계 바이트(안내 창 판단용 — 읽지 못하면 0으로 센다). */
function legacyPlainBytes(fs, dataDir) {
  try {
    const ptr = path.join(dataDir, 'store-pointer.json');
    if (fs.existsSync(ptr)) {
      const p = JSON.parse(fs.readFileSync(ptr, 'utf8'));
      if (p?.everEncrypted) return 0; // 이미 암호화 정본 — 이전 없음
    }
    let total = 0;
    const add = (file) => { try { total += fs.statSync(file).size; } catch { /* 없음 */ } };
    for (const name of ['index.json', 'autosave.json', 'settings.json', 'custom-presets.json']) add(path.join(dataDir, name));
    for (const sub of ['saved', 'patients']) {
      let names = [];
      try { names = fs.readdirSync(path.join(dataDir, sub)); } catch { /* 없음 */ }
      for (const n of names) if (n.endsWith('.json')) add(path.join(dataDir, sub, n));
    }
    return total;
  } catch {
    return 0;
  }
}

/** 고정 문구 안내 창(preload·IPC 없음 — 저장소에 닿지 않는다). 페이지 로드가 끝나면 풀리는 약속을 함께 돌려준다. */
function openGuideWindow(BrowserWindow, text) {
  const win = new BrowserWindow({
    width: 420,
    height: 160,
    resizable: false,
    minimizable: false,
    maximizable: false,
    show: true,
    title: '준비 중',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const html = `<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;margin:24px;line-height:1.6">${text}</body>`;
  const loaded = Promise.resolve(win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)).catch(() => {});
  return { win, loaded };
}

/**
 * 저장소를 준비한다(독립형만, 창을 만들기 전). 결과는 이 모듈의 한 곳(current)에 둔다.
 * @param {{
 *   app: object, safeStorage: object, BrowserWindow: Function,
 *   fs?: typeof import('fs'), bootClock?: { uptimeMs: () => number, hrMs: () => number },
 *   now?: () => number, sleep?: (ms: number) => Promise<void>, pid?: number,
 *   isPidAlive?: (pid: number) => boolean,
 * }} deps
 * @returns {Promise<{ action: string, closeGuide: () => void }>}
 */
/**
 * 준비 — 어디서 던지든 창은 뜨고 잠긴 저장소(prepare_failed)로 연다(멈춤 ② T6 · 3절).
 * @param {Parameters<typeof prepareInner>[0]} deps
 */
async function prepareStandaloneStore(deps) {
  try {
    return await prepareInner(deps);
  } catch (err) {
    console.error('[store] prepare failed:', err?.code || err?.message || 'error');
    lastDeps = deps;
    const fs = deps.fs ?? fsReal;
    const atomic = createAtomicFile({ fs });
    // 데이터 폴더를 알지 못할 수 있다 — 잠긴 파사드는 상태 파일을 쓰지 않으므로 쓰지 않을 자리를 준다
    const state = createStoreState({ atomic, dataDir: path.join(require('os').tmpdir(), 'wr-store-unavailable') });
    current = {
      startId: 'run-unprepared',
      facade: createStoreFacade({ mode: 'locked', lockedReason: 'prepare_failed', pointer: null, meta: defaultMeta(), state, atomic, fs, now: () => Date.now(), uptimeMs: () => 0, hrMs: () => 0, startId: 'run-unprepared' }),
      env: null,
      lock: { actions: ['retry'], candidates: [], hasArchive: false, keyRestoreFailed: false },
    };
    lastSentStatus = null;
    return { action: 'locked', closeGuide: () => {} };
  }
}

async function prepareInner(deps) {
  lastDeps = deps;
  const { app, safeStorage, BrowserWindow } = deps;
  const fs = deps.fs ?? fsReal;
  const clock = deps.bootClock ?? createBootClock();
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const pid = deps.pid ?? process.pid;
  const isPidAlive = deps.isPidAlive ?? ((p) => { try { process.kill(p, 0); return true; } catch (e) { return e?.code === 'EPERM'; } });
  const guides = [];
  const closeGuide = () => { for (const g of guides.splice(0)) { try { if (!g.win.isDestroyed()) g.win.close(); } catch { /* 이미 닫힘 */ } } };
  const { dataDir } = getDataPaths(app);
  const startId = makeStartId(now(), pid);
  const atomic = createAtomicFile({ fs });
  const state = createStoreState({ atomic, dataDir });
  const env = {
    safeStorage, fs, atomic, state, archive: createPlainArchive({ atomic, fs, dataDir }), now, pid, isPidAlive, uptimeMs: clock.uptimeMs, hrMs: clock.hrMs,
    packaged: !!app.isPackaged,
    ownsUserData: !!(app.isPackaged && typeof app.hasSingleInstanceLock === 'function' && app.hasSingleInstanceLock()),
  };
  /** 잠겼으면 잠김 화면 정보(푸는 동작 · 세대 후보)를 한 번 센다 — 개발 실행 보호는 아무 파일도 읽지 않는다 */
  const lockOf = (facade) => {
    const reason = facade.mode === 'locked' ? facade.status().lockedReason : null;
    if (!reason) return null;
    if (reason === 'dev_default_userdata') return { actions: [], candidates: [], hasArchive: false, keyRestoreFailed: false };
    try {
      return lockInfo({ reason, state, atomic, fs, currentKey: localStateKeyValue(fs, app.getPath('userData')) });
    } catch {
      return { actions: ['retry'], candidates: [], hasArchive: true, keyRestoreFailed: false };
    }
  };
  /** 다시 시작(되돌린 열쇠로 — P3-24d). 시험은 주입한다 */
  const relaunch = deps.relaunch ?? (() => { app.relaunch(); app.exit(0); });
  env.relaunch = relaunch;
  env.userDataDir = app.getPath('userData');
  const locked = (reason) => {
    const facade = createStoreFacade({
      mode: 'locked', lockedReason: reason, pointer: null, meta: defaultMeta(), state, atomic, fs,
      now, uptimeMs: clock.uptimeMs, hrMs: clock.hrMs, startId,
    });
    current = { startId, facade, env, lock: lockOf(facade) };
    lastSentStatus = null;
    return { action: 'locked', closeGuide };
  };

  if (isDevRunOnDefaultUserData(app, fs)) return locked('dev_default_userdata'); // 원칙 8 — 아무 파일도 읽지 않는다

  try {
    const encryptString = (text) => safeStorage.encryptString(text);
    const decryptString = (buf) => safeStorage.decryptString(buf);
    const openGen = (n) => createSecureStore({ atomic, genDir: state.paths.genDir(n), encryptString, decryptString });
    const ctx = {
      atomic, fs, state,
      plain: createPlainStore({ atomic, dataDir }),
      archive: createPlainArchive({ atomic, fs, dataDir }),
      openGen, encryptString, decryptString,
      cryptoRoundTrip: () => cryptoRoundTrip(safeStorage),
      localStateKeyOnDisk: () => localStateKeyOnDisk(fs, app.getPath('userData')),
      isPidAlive, pid, startId, now, uptimeMs: clock.uptimeMs, hrMs: clock.hrMs,
      // 단일 실행 잠금을 쥔 패키지 실행이면 패키지된 실행이 쓴 다른 pid의 저장소 잠금은 남은 것이다(위험 16 — 개발 실행은 단일 실행
      // 잠금에 참여하지 않으므로 개발 실행이 쓴 잠금은 넘겨받지 않는다)
      packaged: env.packaged,
      ownsUserData: env.ownsUserData,
    };
    if (legacyPlainBytes(fs, dataDir) >= BIG_PLAIN_BYTES && cryptoRoundTrip(safeStorage)) {
      // 동기 이전이 이벤트 루프를 묶기 전에 안내 페이지가 다 그려지게 기다린다(P3-24b 검토)
      const g = openGuideWindow(BrowserWindow, GUIDE_TEXT.big_migration);
      guides.push(g);
      await g.loaded;
      await sleep(GUIDE_PAINT_MS);
    }
    let r = openStandaloneStore(ctx);
    if (r.status === 'await_key') {
      guides.push(openGuideWindow(BrowserWindow, GUIDE_TEXT.key_wait));
      // 상한은 단조 시간으로 잰다(벽시계가 바뀌어도 15초 — bootClock의 원천 ②, P3-24b 검토)
      const until = clock.hrMs() + KEY_WAIT_LIMIT_MS;
      while (r.status === 'await_key' && clock.hrMs() < until) {
        await sleep(KEY_WAIT_POLL_MS);
        r = openStandaloneStore(ctx);
      }
      if (r.status === 'await_key') r = openStandaloneStore({ ...ctx, forcePlainThisRun: true });
    }
    // 원래 열쇠로 되돌리기의 끝맺음(P3-24d): 열렸으면 성공, 여전히 key_changed면 남겨 둔 Local State로 되돌리고 다시 시작한다
    const st = r.facade.status();
    // 끝맺음이 던져도 정상으로 열린 저장소를 잠그지 않는다 — 표식은 남아 다음 시작이 다시 본다(멈춤 ② T6)
    let restore = 'left';
    try {
      restore = finishKeyRestore(env, { userDataDir: env.userDataDir, mode: r.facade.mode, lockedReason: st.lockedReason, currentKey: localStateKeyValue(fs, env.userDataDir) });
    } catch (err) {
      console.warn('[store] key restore follow-up:', err?.code || 'error');
    }
    if (r.facade.mode === 'encrypted') {
      // 키 확인이 통과한 시작마다 Local State 열쇠 칸의 사본(3절 — 바뀌었을 때만)
      try { writeKeyBackupIfChanged({ state, atomic, key: localStateKeyValue(fs, env.userDataDir), now }); } catch (err) { console.warn('[store] key backup:', err?.code || 'error'); }
    }
    current = { startId, facade: r.facade, env, lock: lockOf(r.facade) };
    // 키가 든 옛 설정 사본(지연 삭제함 key_cleanup)은 secrets.enc가 읽힐 때만 지운다(P3-25b-2)
    r.facade.setSecretsReadable(() => getAiKeyStore().secretsReadable());
    if (restore === 'failed') relaunch();
    lastSentStatus = null;
    return { action: r.action, closeGuide };
  } catch (err) {
    console.error('[store] prepare failed:', err?.code || err?.message || 'error');
    return locked('prepare_failed');
  }
}

/** 지금 저장소 파사드. 준비 전이면 잠긴 것으로 거부한다(읽기도 하지 않는다). */
function getStoreFacade() {
  if (!current) {
    const err = new Error('STORE_BLOCKED:locked');
    err.code = 'STORE_BLOCKED';
    throw err;
  }
  return current.facade;
}

/** AI API 키 저장소(P3-25a — 지금 저장소의 모드를 따른다). 준비 전이거나 데이터 폴더를 모르면 잠긴 것으로 거부 */
function getAiKeyStore() {
  if (!current?.env) throw Object.assign(new Error('STORE_BLOCKED:locked'), { code: 'STORE_BLOCKED', blockCode: 'locked' });
  const { createAiKeyStore } = require('../secrets/aiKeyStore');
  const { safeStorage, state, atomic } = current.env;
  return createAiKeyStore({
    getFacade: getStoreFacade, state, atomic,
    encryptString: (t) => safeStorage.encryptString(t), decryptString: (b) => safeStorage.decryptString(b),
  });
}

/** 화면에 내주는 상태 값(storeFacade.status() — 잠겼으면 잠김 화면의 푸는 동작 · 세대 후보 · 보관 원본 있음). */
function storeStatus() {
  const s = getStoreFacade().status();
  if (s.mode !== 'locked' || !current?.lock) return s;
  return { ...s, lockActions: current.lock.actions, lockCandidates: current.lock.candidates, lockHasArchive: current.lock.hasArchive, lockKeyRestoreFailed: !!current.lock.keyRestoreFailed };
}

/** 잠긴 저장소의 푸는 동작 — 쓸 수 있는지 보고(지금 잠김 정보 기준) 하고, 되면 저장소를 다시 준비한다 */
async function runLockedAction(action, fn) {
  if (!current || current.facade.mode !== 'locked') return { ok: false, reason: 'not_locked' };
  if (!current.lock?.actions.includes(action)) return { ok: false, reason: 'not_allowed' };
  const r = fn(current.env);
  if (r.ok) await reopenStandaloneStore();
  return r;
}
/** 세대 고르기(store_ambiguous — 5절) */
function chooseGenerationNow(gen) {
  return runLockedAction('choose_generation', (env) => (current.lock.candidates.some((c) => c.gen === gen) ? chooseGenerationLocked(env, gen) : { ok: false, reason: 'not_candidate' }));
}
/**
 * 원래 열쇠로 되돌리기(key_changed — 5절, P3-24d): 지금 Local State를 사본으로 남기고 열쇠 칸을 열쇠 사본으로 되써 넣은 뒤 곧바로 다시
 * 시작한다(relaunch + exit — 실측). 다음 준비가 키 확인으로 성공·실패를 맺는다.
 */
function restoreKeyNow() {
  if (!current || current.facade.mode !== 'locked') return { ok: false, reason: 'not_locked' };
  if (!current.lock?.actions.includes('restore_key')) return { ok: false, reason: 'not_allowed' };
  const r = restoreKeyLocked(current.env, { userDataDir: current.env.userDataDir });
  if (r.ok) current.env.relaunch();
  return r;
}

/** 떼어 두고 새로 시작(그 밖의 잠김 — 5절). remigrate: 보관 원본으로 이전을 다시 */
function detachNow({ remigrate = false } = {}) {
  return runLockedAction('detach', (env) => detachLocked(env, { remigrate }));
}

// ── 세대 전환 뒤 쓰기 관문 열기(8절 2단계 · 멈춤 ② 넘김) ─────────────────────────────────────────────
// 화면이 복원된 설정으로 localStorage 사본을 맞추고 알리면(settingsResynced) 관찰을 켠다. 그 뒤에 **메인 프레임의 새 탐색이 시작되고**
// 그 불러오기가 끝난 것을 셸이 직접 봤을 때만 confirmReloaded()로 쓰기를 연다 — 알리기 전에 시작된 탐색의 끝으로 열지 않는다.
let resyncArmed = false;
/** 화면이 설정을 맞췄다(store-settings-resynced) */
function markSettingsResynced() {
  getStoreFacade().gens.settingsResynced();
  resyncArmed = true;
}
/**
 * 메인 창의 webContents에 다시 불러오기 관찰을 붙인다(독립형 창을 만들 때 한 번).
 * @param {{ on: Function }} webContents
 * @param {() => object|null} getMainWindow
 */
function attachReloadWatcher(webContents, getMainWindow) {
  let reloading = false;
  webContents.on('did-start-navigation', (_e, _url, isInPlace, isMainFrame) => {
    if (resyncArmed && isMainFrame && !isInPlace) reloading = true;
  });
  webContents.on('did-finish-load', () => {
    if (!reloading) return;
    reloading = false;
    resyncArmed = false;
    try { getStoreFacade().gens.confirmReloaded(); } catch (err) { console.warn('[store] confirm reloaded:', err?.code || 'error'); }
    notifyStatusIfChanged(getMainWindow);
  });
}

/** 상태가 바뀌었으면 메인 창에 밀어 준다(store-status-changed). */
function notifyStatusIfChanged(getMainWindow) {
  if (!current) return;
  const status = storeStatus();
  const text = JSON.stringify(status);
  if (text === lastSentStatus) return;
  lastSentStatus = text;
  const win = getMainWindow?.();
  if (win && !win.isDestroyed()) win.webContents.send('store-status-changed', status);
}

/**
 * 잠긴 저장소를 다시 준비한다(잠김 화면의 "다시 시도" — store_busy · key_not_ready · state_unreadable처럼 지나갈 수 있는 잠김). 첫 준비와
 * 같은 길(prepareStandaloneStore)이고, 안내 창은 끝나면 바로 닫는다(메인 창이 이미 있다). 동시에 두 번 부르면 같은 약속을 돌려준다.
 * @returns {Promise<{ action: string }>}
 */
function reopenStandaloneStore() {
  if (!lastDeps) return Promise.resolve({ action: 'not_prepared' });
  if (!reopening) {
    reopening = prepareStandaloneStore(lastDeps)
      .then((r) => { r.closeGuide(); return { action: r.action }; })
      .finally(() => { reopening = null; });
  }
  return reopening;
}

/** 주기 작업 한 번(지금 저장소에) — 실패해도 메인 프로세스를 끊지 않는다. 끝나면 바뀐 상태를 밀어 준다. */
function runStoreMaintenance(getMainWindow) {
  if (!current) return null;
  let out = null;
  try {
    out = current.facade.maintenance();
    // 암호화 모드의 API 키 사본 정리(P3-25b-2 — 정리가 끝났을 때만, 실패해도 다음 주기에 다시)
    if (current.env && current.facade.mode === 'encrypted') out.keyCleanup = getAiKeyStore().runCleanup();
    if (out.errors.length) console.warn('[store] maintenance:', out.errors.join(' '));
  } catch (err) {
    console.error('[store] maintenance failed:', err?.blockCode || err?.code || 'error');
  }
  // 아직 아무것도 보내지 않았으면(창이 막 떠서 화면이 상태를 직접 읽는 중) 보내지도, 기준을 정하지도 않는다 — 주기 작업이 언제 도느냐에
  // 따라 화면의 첫 호출이 보내는 것이 달라지지 않게(P3-24c-1의 경쟁: 기준을 먼저 정하면 첫 호출의 밀어 주기가 빠졌다). 화면의 첫
  // 호출(fs·store 채널)이 기준을 정한 뒤에는 바뀔 때만 민다
  if (lastSentStatus !== null) notifyStatusIfChanged(getMainWindow);
  return out;
}

/**
 * 주기 작업을 시작한다(독립형 — 창을 만든 직후 1회 + 6시간마다, 6절). 첫 번은 다음 차례(setTimeout 0)에 한다 — 창 만들기를 막지 않는다.
 * @param {{ getMainWindow: () => object|null, setTimer?: typeof setTimeout, setRepeat?: typeof setInterval, clearRepeat?: typeof clearInterval }} o
 * @returns {() => void} 멈추기
 */
function startStoreMaintenance({ getMainWindow, setTimer = setTimeout, setRepeat = setInterval, clearRepeat = clearInterval }) {
  setTimer(() => runStoreMaintenance(getMainWindow), 0);
  const h = setRepeat(() => runStoreMaintenance(getMainWindow), MAINTENANCE_INTERVAL_MS);
  return () => clearRepeat(h);
}

/** 시험용 — 모듈의 한 곳을 비운다. */
function resetStoreRuntimeForTests() { current = null; lastSentStatus = null; lastDeps = null; reopening = null; resyncArmed = false; }

module.exports = {
  prepareStandaloneStore, getStoreFacade, storeStatus, notifyStatusIfChanged, resetStoreRuntimeForTests,
  reopenStandaloneStore, runStoreMaintenance, startStoreMaintenance, MAINTENANCE_INTERVAL_MS, chooseGenerationNow, detachNow, restoreKeyNow, getAiKeyStore,
  markSettingsResynced, attachReloadWatcher,
  isDevRunOnDefaultUserData, makeStartId, localStateKeyOnDisk, localStateKeyValue, isDpapiBlob, cryptoRoundTrip, legacyPlainBytes,
  KEY_WAIT_LIMIT_MS, BIG_PLAIN_BYTES, GUIDE_TEXT, DEFAULT_USERDATA_DIRNAME,
};
