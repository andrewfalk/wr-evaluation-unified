'use strict';
// scripts/lib/mainHarness.cjs
// 설치본 메인 프로세스(electron/main.js와 그것이 부르는 electron/main/**)를 Electron 없이 Node에서 통째로 불러
// 등록된 IPC 핸들러·창·메뉴·대화상자를 가짜로 기록하는 시험용 하네스(REFACTORING_ROADMAP Phase 3 P3-01).
// 채널 집합 골든과 G7 스냅샷(electron/__tests__/main*.characterization.test.js)이 쓴다. 시험용이다.
//
// - require('electron')        → 가짜(app 수명주기·ipcMain·BrowserWindow·Menu·dialog·session + fakeElectron.cjs의 net·safeStorage)
// - require('electron-updater') → 가짜 autoUpdater(EventEmitter)
// - electron/ 아래 코드의 require('child_process') → 넘긴 execFile 대본(옵션)
// - electron/audit.js          → 호출을 기록하는 가짜(옵션 audit로 승인 상태를 정한다)
// - 타깃은 환경변수(WR_BUILD_TARGET·WR_INTRANET_URL)로 고른다 — 개발 PC에 남은 electron/build-target.json은 읽히지 않는다.
// - 불러오는 동안만 require를 가로챈다(loadShellModule과 같은 방식). 불러올 때마다 electron/ 아래 모듈 캐시를 비운다.
//
// 기록(h.log)에는 PC마다 다른 값이 들어가지 않게 경로를 바꿔 적는다(normalize: 저장소 → <repo>, userData → <userData> 등).
const Module = require('module');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { createFakeElectron } = require('./fakeElectron.cjs');
const { fakeLocalStateKey } = require('./fakeDpapiKey.cjs');

const REPO_DIR = path.resolve(__dirname, '..', '..');
const ELECTRON_DIR = path.join(REPO_DIR, 'electron');
const AUDIT_FILE = path.join(ELECTRON_DIR, 'audit.js');
const MAIN_FILE = path.join(ELECTRON_DIR, 'main.js');
const PACKAGE_JSON = path.join(REPO_DIR, 'package.json');
const TEST_INTRANET_URL = 'https://wr.test:8443';

const flushAsync = () => new Promise((resolve) => setImmediate(resolve));
let environmentBusy = false; // 모든 하네스 인스턴스가 함께 쓰는 표식(applyEnvironment)

function createNormalizer(dirs) {
  // 긴 경로부터 바꾼다(임시 폴더 아래의 userData가 <tmp>보다 먼저).
  const pairs = Object.entries(dirs)
    .filter(([, dir]) => dir)
    .map(([label, dir]) => [path.resolve(dir), `<${label}>`])
    .sort((a, b) => b[0].length - a[0].length);
  const labels = pairs.map(([, label]) => label.replace(/[<>]/g, '')).join('|');
  // 바꾼 경로 뒤에 이어지는 경로 조각의 구분자만 '/'로(글자 내용의 역슬래시 — JSON의 \" 등 — 는 건드리지 않는다).
  // 경로에는 빈칸이 있을 수 있다(예: 'Local Storage') — 줄바꿈·따옴표·구분 기호에서 멈춘다.
  const pathTail = new RegExp(`<(?:${labels})>[^\\r\\n\\t"'|,;()]*`, 'g');
  const normalizeString = (s) => {
    let out = s;
    for (const [dir, label] of pairs) {
      // 같은 경로가 구분자만 다르게 나올 수 있어(Windows) 둘 다 바꾼다.
      for (const variant of new Set([dir, dir.replace(/\\/g, '/')])) out = out.split(variant).join(label);
    }
    return labels ? out.replace(pathTail, (m) => m.replace(/\\/g, '/')) : out;
  };
  const normalize = (value) => {
    if (typeof value === 'string') return normalizeString(value);
    if (Array.isArray(value)) return value.map(normalize);
    if (value && typeof value === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(value)) out[k] = normalize(v);
      return out;
    }
    return value;
  };
  return normalize;
}

/**
 * @param {{
 *   target: 'standalone' | 'intranet',
 *   userDataDir: string,
 *   appDataDir?: string,
 *   intranetUrl?: string,               WR_INTRANET_URL(기본 TEST_INTRANET_URL). 항상 넣는다 — 셸의 기본 주소로 넘어가지 않게.
 *                                       공백(' ')이면 셸이 trim한 뒤 '주소 없음'이 된다.
 *   isPackaged?: boolean,
 *   resourcesPath?: string,             process.resourcesPath(패키지된 앱의 헬퍼 위치)
 *   env?: Record<string, string>,       불러오는 동안 더할 환경변수
 *   execFile?: (call) => { error?, stdout?, stderr? } | Promise<…>,  가짜 child_process.execFile의 대본
 *   stdinError?: string,                가짜 자식의 표준 입력이 끝난 뒤 낼 쓰기 오류 코드(예: EPIPE)
 *   realChildProcess?: boolean,         electron/ 코드에 진짜 child_process를 준다(개발 PC에서 실제 헬퍼로 확인할 때)
 *   audit?: { gate?: { allowed: boolean, reason?: string } },
 *   packageBuildTarget?: string | null,  패키지 메타의 buildTarget(기본 = target, null이면 메타 없음)
 *   singleInstanceLock?: boolean,       app.requestSingleInstanceLock()의 결과(기본 true)
 *   dialogResponses?: Array<number | ((opts: object) => number)>,  showMessageBox가 차례로 돌려줄 response(없으면 0). 함수면 창이 떠 있는
 *                                       동안 부른다(창이 닫히기 전에 상태를 바꾸는 시험용)
 *   saveDialogResults?: Array<{ canceled: boolean, filePath?: string }>,     showSaveDialog가 차례로 돌려줄 값(없으면 취소)
 *   openDialogResults?: Array<{ canceled: boolean, filePaths?: string[] }>,  showOpenDialog가 차례로 돌려줄 값(없으면 취소)
 *   encryptionAvailable?: () => boolean, safeStorage.isEncryptionAvailable()의 결과(기본 true)
 *   safeStorage?: object,               가짜 safeStorage 옵션(fakeElectron.cjs createFakeSafeStorage — 열쇠 바뀜·예외)
 *   send?: Function,                    net.request 대본(fakeElectron.cjs와 같은 모양)
 * }} options
 */
function loadMain(options) {
  const target = options.target;
  const userDataDir = options.userDataDir;
  const appDataDir = options.appDataDir ?? path.join(userDataDir, '..', 'appData');
  // 독립형: 바탕 프로그램이 이미 열쇠를 디스크(Local State)에 적어 둔 프로필로 시작한다(구간 B — 열쇠 대기 없이). 새 프로필(열쇠가 아직
  // 디스크에 없음)을 흉내 내려면 options.localStateKey = false. 지어낸 값이다(실제 열쇠 아님).
  if (target === 'standalone' && options.localStateKey !== false) {
    fs.mkdirSync(userDataDir, { recursive: true });
    const localState = path.join(userDataDir, 'Local State');
    if (!fs.existsSync(localState)) fs.writeFileSync(localState, JSON.stringify({ os_crypt: { encrypted_key: fakeLocalStateKey() } }));
  }
  const intranetUrl = options.intranetUrl ?? TEST_INTRANET_URL;
  const normalize = createNormalizer({
    repo: REPO_DIR, userData: userDataDir, appData: appDataDir, tmp: os.tmpdir(), resources: options.resourcesPath,
  });
  const log = [];
  const record = (type, data = {}) => { log.push(normalize({ type, ...data })); };

  // ── app ───────────────────────────────────────────────────────────────────
  let readyCallback = null;
  const appEvents = new EventEmitter();
  let singleInstanceHeld = false;
  const app = {
    isPackaged: !!options.isPackaged,
    getPath(name) {
      if (name === 'userData') return userDataDir;
      if (name === 'appData') return appDataDir;
      throw new Error(`main harness: app.getPath('${name}') is not supported`);
    },
    getVersion: () => '0.0.0-harness',
    whenReady() {
      // main은 app.whenReady().then(cb)로 시작부를 건다 — 콜백을 잡아 두고 h.ready()가 부른다.
      return { then(cb) { readyCallback = cb; return Promise.resolve(); } };
    },
    on(event, fn) { record('app.on', { event }); appEvents.on(event, fn); return app; },
    quit() { record('app.quit'); },
    exit(code) { record('app.exit', { code }); },
    // 단일 실행 잠금(P3-18) — options.singleInstanceLock(기본 true)이 결과
    requestSingleInstanceLock() { record('app.requestSingleInstanceLock'); singleInstanceHeld = options.singleInstanceLock ?? true; return singleInstanceHeld; },
    // 잠금을 쥐고 있는가(저장소 잠금 넘겨받기 — 위험 16). 기록하지 않는다(부르는 쪽의 판단 재료일 뿐)
    hasSingleInstanceLock() { return singleInstanceHeld; },
    commandLine: { appendSwitch(name, value) { record('app.commandLine.appendSwitch', { name, ...(value !== undefined ? { value } : {}) }); } },
  };

  // ── ipcMain ───────────────────────────────────────────────────────────────
  const handlers = new Map();
  const listeners = new Map();
  const ipcMain = {
    handle(channel, fn) {
      if (handlers.has(channel)) throw new Error(`Attempted to register a second handler for '${channel}'`);
      handlers.set(channel, fn);
    },
    on(channel, fn) {
      if (!listeners.has(channel)) listeners.set(channel, []);
      listeners.get(channel).push(fn);
      return ipcMain;
    },
    removeListener(channel, fn) {
      const list = listeners.get(channel) ?? [];
      const at = list.indexOf(fn);
      if (at >= 0) list.splice(at, 1);
      if (list.length === 0) listeners.delete(channel);
      return ipcMain;
    },
  };

  // ── 창 ────────────────────────────────────────────────────────────────────
  const windows = [];
  let windowSeq = 0;
  class FakeWebContents extends EventEmitter {
    constructor(win) {
      super();
      this.win = win;
      this.zoomLevel = 0;
      this.url = '';
      this.mainFrame = { url: '' };
      this.windowOpenHandler = null;
    }
    send(channel, ...args) { record('webContents.send', { window: this.win.id, channel, args }); }
    reload() { record('webContents.reload', { window: this.win.id }); }
    setWindowOpenHandler(fn) { this.windowOpenHandler = fn; record('webContents.setWindowOpenHandler', { window: this.win.id }); }
    openDevTools() { record('webContents.openDevTools', { window: this.win.id }); }
    isDestroyed() { return this.win.destroyed; }
    getURL() { return this.url; }
    getZoomLevel() { return this.zoomLevel; }
    setZoomLevel(level) { this.zoomLevel = level; record('webContents.setZoomLevel', { window: this.win.id, level }); }
    on(event, fn) { record('webContents.on', { window: this.win.id, event }); return super.on(event, fn); }
  }
  class FakeBrowserWindow extends EventEmitter {
    constructor(opts) {
      super();
      windowSeq += 1;
      this.id = windowSeq;
      this.destroyed = false;
      this.fullScreen = false;
      this.webContents = new FakeWebContents(this);
      windows.push(this);
      record('BrowserWindow.new', { window: this.id, options: opts });
    }
    static fromWebContents(wc) { return windows.find((w) => w.webContents === wc) ?? null; }
    loadURL(url) {
      this.webContents.url = url;
      this.webContents.mainFrame.url = url;
      record('window.loadURL', { window: this.id, url });
      return Promise.resolve();
    }
    loadFile(file) {
      const url = `file:///${String(file).replace(/\\/g, '/')}`;
      this.webContents.url = url;
      this.webContents.mainFrame.url = url;
      record('window.loadFile', { window: this.id, file });
      return Promise.resolve();
    }
    reload() { record('window.reload', { window: this.id }); }
    isDestroyed() { return this.destroyed; }
    setFullScreen(v) { this.fullScreen = !!v; record('window.setFullScreen', { window: this.id, value: !!v }); }
    isFullScreen() { return this.fullScreen; }
    isMinimized() { return !!this.minimized; }
    minimize() { this.minimized = true; record('window.minimize', { window: this.id }); }
    restore() { this.minimized = false; record('window.restore', { window: this.id }); }
    show() { record('window.show', { window: this.id }); }
    focus() { record('window.focus', { window: this.id }); }
    close() {
      record('window.close', { window: this.id });
      if (this.destroyed) return;
      let prevented = false;
      this.emit('close', { preventDefault() { prevented = true; } });
      if (prevented) { record('window.close.prevented', { window: this.id }); return; }
      this.destroyed = true;
      this.emit('closed');
    }
  }

  // ── 메뉴 · 대화상자 · 세션 ──────────────────────────────────────────────────
  let applicationMenu = null;
  const Menu = {
    buildFromTemplate(template) { return { template }; },
    setApplicationMenu(menu) { applicationMenu = menu; record('Menu.setApplicationMenu'); },
  };
  const dialogResponses = [...(options.dialogResponses ?? [])];
  const saveDialogResults = [...(options.saveDialogResults ?? [])];
  const openDialogResults = [...(options.openDialogResults ?? [])];
  const dialog = {
    showMessageBox(win, opts) {
      const next = dialogResponses.length ? dialogResponses.shift() : 0;
      const response = typeof next === 'function' ? next(opts) : next;
      record('dialog.showMessageBox', { window: win?.id ?? null, options: opts, response });
      return Promise.resolve({ response });
    },
    showErrorBox(title, content) { record('dialog.showErrorBox', { title, content }); },
    // 저장·열기 창(구간 B 백업) — 대본이 없으면 취소. 창을 띄운 창의 id와 옵션을 기록한다.
    showSaveDialog(win, opts) {
      const result = saveDialogResults.length ? saveDialogResults.shift() : { canceled: true };
      record('dialog.showSaveDialog', { window: win?.id ?? null, options: opts, result });
      return Promise.resolve({ canceled: !!result.canceled, filePath: result.filePath });
    },
    showOpenDialog(win, opts) {
      const result = openDialogResults.length ? openDialogResults.shift() : { canceled: true };
      record('dialog.showOpenDialog', { window: win?.id ?? null, options: opts, result });
      return Promise.resolve({ canceled: !!result.canceled, filePaths: result.filePaths ?? [] });
    },
  };
  const cookies = [];
  const session = {
    defaultSession: {
      setProxy(config) { record('session.setProxy', { config }); return Promise.resolve(); },
      setPermissionRequestHandler(fn) { session.permissionRequestHandler = fn; record('session.setPermissionRequestHandler'); },
      setPermissionCheckHandler(fn) { session.permissionCheckHandler = fn; record('session.setPermissionCheckHandler'); },
      cookies: {
        get(filter) { record('cookies.get', { filter }); return Promise.resolve(cookies.filter((c) => !filter.name || c.name === filter.name)); },
        remove(url, name) { record('cookies.remove', { url, name }); return Promise.resolve(); },
      },
    },
  };

  const base = createFakeElectron({
    userDataDir,
    send: options.send ?? (() => Promise.reject(new Error('main harness: no network'))),
    encryptionAvailable: options.encryptionAvailable,
    safeStorage: options.safeStorage,
  });
  const fakeElectron = { app, ipcMain, BrowserWindow: FakeBrowserWindow, Menu, dialog, session, net: base.net, safeStorage: base.safeStorage };

  // ── electron-updater ──────────────────────────────────────────────────────
  const autoUpdater = new EventEmitter();
  Object.assign(autoUpdater, {
    autoInstallOnAppQuit: true,
    autoDownload: true,
    netSession: { setProxy: (config) => { record('autoUpdater.netSession.setProxy', { config }); return Promise.resolve(); } },
    setFeedURL(feed) { record('autoUpdater.setFeedURL', { feed }); },
    checkForUpdates() { record('autoUpdater.checkForUpdates'); return Promise.resolve(null); },
    downloadUpdate() { record('autoUpdater.downloadUpdate'); return Promise.resolve([]); },
    quitAndInstall() { record('autoUpdater.quitAndInstall'); },
  });

  // ── child_process(EMR 헬퍼 실행) ───────────────────────────────────────────
  const fakeChildProcess = {
    execFile(file, args, opts, cb) {
      const call = { file, args: [...args], options: { ...opts } };
      // 실행 인자로 넘긴 임시 파일은 실행 시점의 내용을 기록한다(실행 뒤 삭제되는지도 h.log로 본다).
      const tempFiles = args.filter((a) => typeof a === 'string' && path.isAbsolute(a) && fs.existsSync(a));
      const entry = { file, args, options: opts };
      if (tempFiles.length) entry.argFiles = tempFiles.map((f) => ({ path: f, content: fs.readFileSync(f, 'utf8') }));
      const child = new EventEmitter();
      child.stdinWrites = [];
      child.stdin = Object.assign(new EventEmitter(), {
        write(chunk) { child.stdinWrites.push(String(chunk)); return true; },
        end(chunk) {
          if (chunk !== undefined) child.stdinWrites.push(String(chunk));
          entry.stdin = child.stdinWrites.join('');
          record('child_process.stdin.end', { stdin: entry.stdin });
          // 헬퍼가 입력을 읽기 전에 끝난 경우(파이프 쓰기 오류)를 흉내 낸다 — 처리기가 없으면 EventEmitter가 던진다
          if (options.stdinError) setImmediate(() => child.stdin.emit('error', Object.assign(new Error(`write ${options.stdinError}`), { code: options.stdinError })));
        },
      });
      record('child_process.execFile', entry);
      Promise.resolve()
        .then(() => (options.execFile ? options.execFile(call) : { error: Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }) }))
        .then((r) => setImmediate(() => cb(r.error ?? null, r.stdout ?? '', r.stderr ?? '')));
      return child;
    },
  };

  // ── 패키지 메타(패키지된 앱의 빌드 타깃 — P3-14) ────────────────────────────
  // electron/ 코드가 require하는 package.json에 buildTarget을 넣는다(packageBuildTarget이 null이면 넣지 않는다 — 메타 없는 설치본).
  const packageJson = { ...JSON.parse(fs.readFileSync(PACKAGE_JSON, 'utf8')) };
  delete packageJson.buildTarget;
  const packageBuildTarget = options.packageBuildTarget === undefined ? target : options.packageBuildTarget;
  if (packageBuildTarget !== null) packageJson.buildTarget = packageBuildTarget;

  // ── 가짜 audit ────────────────────────────────────────────────────────────
  let contextSeq = 0;
  const auditGate = { allowed: true, ...(options.audit?.gate ?? {}) };
  const fakeAudit = {
    initAudit(opts) { record('audit.initAudit', { apiBaseUrl: opts?.apiBaseUrl, hasGetAccessToken: typeof opts?.getAccessToken === 'function' }); return Promise.resolve(); },
    getDeviceStatus() { return 'approved'; },
    getEmrGate() { record('audit.getEmrGate'); return { ...auditGate }; },
    tryRegister() { record('audit.tryRegister'); return Promise.resolve(); },
    captureAuditContext() { contextSeq += 1; record('audit.captureAuditContext', { context: contextSeq }); return { harnessContext: contextSeq }; },
    recordAudit(entry, context) { record('audit.recordAudit', { entry, context: context ?? null }); return Promise.resolve(); },
    flushQueue() { record('audit.flushQueue'); return Promise.resolve(); },
  };

  // ── 불러오기 ──────────────────────────────────────────────────────────────
  // 불러올 때·시작부·핸들러 실행 때 같은 환경을 쓴다(NODE_ENV처럼 실행 시점에 읽는 값이 있다). 끝나면 되돌린다.
  // 전역(process.env·platform·setInterval)을 바꾸므로 하네스 작업은 한 번에 하나만 — 겹치면 복원이 꼬이므로 거부한다.
  function applyEnvironment() {
    if (environmentBusy) throw new Error('main harness: 다른 하네스 작업이 진행 중이다(ready·invoke를 동시에 부르지 않는다)');
    environmentBusy = true;
    const envBefore = { ...process.env };
    const resourcesBefore = Object.getOwnPropertyDescriptor(process, 'resourcesPath');
    const platformBefore = Object.getOwnPropertyDescriptor(process, 'platform');
    process.env.WR_BUILD_TARGET = target;
    process.env.WR_INTRANET_URL = intranetUrl;
    delete process.env.WR_UPDATE_CHANNEL;
    delete process.env.NODE_ENV;
    Object.assign(process.env, options.env ?? {});
    Object.defineProperty(process, 'resourcesPath', { value: options.resourcesPath, configurable: true, writable: true });
    Object.defineProperty(process, 'platform', { value: options.platform ?? 'win32', configurable: true });
    return () => {
      for (const key of Object.keys(process.env)) if (!(key in envBefore)) delete process.env[key];
      Object.assign(process.env, envBefore);
      if (resourcesBefore) Object.defineProperty(process, 'resourcesPath', resourcesBefore); else delete process.resourcesPath;
      Object.defineProperty(process, 'platform', platformBefore);
      environmentBusy = false;
    };
  }
  async function inEnvironment(fn) {
    const restore = applyEnvironment();
    try { return await fn(); } finally { restore(); }
  }

  for (const key of Object.keys(require.cache)) if (key.startsWith(ELECTRON_DIR + path.sep)) delete require.cache[key];
  const restoreEnvironment = applyEnvironment();

  const isElectronSource = (file) => file && file.startsWith(ELECTRON_DIR + path.sep) && !file.includes(`${path.sep}node_modules${path.sep}`);
  const originalLoad = Module._load;
  Module._load = function load(request, parent, isMain) {
    if (request === 'electron') return fakeElectron;
    if (request === 'electron-updater') return { autoUpdater };
    if (request === 'child_process' && isElectronSource(parent?.filename) && !options.realChildProcess) return fakeChildProcess;
    if (request.startsWith('.') && isElectronSource(parent?.filename)) {
      let resolved = null;
      try { resolved = Module._resolveFilename(request, parent, isMain); } catch { /* 아래 원래 로더가 오류를 낸다 */ }
      if (resolved === AUDIT_FILE) return fakeAudit;
      if (resolved === PACKAGE_JSON) return packageJson;
    }
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    require(MAIN_FILE);
  } finally {
    Module._load = originalLoad;
    restoreEnvironment();
  }

  // ── 하네스 조작 ───────────────────────────────────────────────────────────
  const mainWindow = () => windows.filter((w) => !w.destroyed).at(-1) ?? null;

  /** 신뢰되는 sender의 이벤트(독립형: 메인 창 최상위 프레임, 인트라넷: 허용 origin의 페이지). */
  function trustedEvent() {
    if (target === 'intranet') {
      const url = `${intranetUrl}/`;
      const win = mainWindow();
      return { sender: win ? win.webContents : { getURL: () => url }, senderFrame: { url } };
    }
    const win = mainWindow();
    if (!win) throw new Error('main harness: 독립형 sender는 창이 있어야 한다(h.ready() 먼저)');
    return { sender: win.webContents, senderFrame: win.webContents.mainFrame };
  }

  return {
    log,
    normalize,
    handlers,
    listeners,
    windows,
    autoUpdater,
    session,
    /** 가짜 electron 모듈(dialog·safeStorage를 시험에서 직접 볼 때) */
    electron: fakeElectron,
    mainWindow,
    trustedEvent,
    get applicationMenu() { return applicationMenu; },
    /** 등록된 채널 — { handle: [...], on: [...] } (이름순) */
    channels() {
      return { handle: [...handlers.keys()].sort(), on: [...listeners.keys()].sort() };
    },
    /** app.whenReady() 뒤의 시작부를 실행한다. 그동안 setInterval은 기록만 한다. */
    async ready() {
      if (!readyCallback) throw new Error('main harness: app.whenReady().then(...)이 등록되지 않았다');
      await inEnvironment(async () => {
        const realSetInterval = global.setInterval;
        global.setInterval = (_fn, ms) => { record('setInterval', { ms }); return { harnessInterval: true }; };
        try {
          await readyCallback();
          await flushAsync();
        } finally {
          global.setInterval = realSetInterval;
        }
      });
    },
    /** ipcMain.handle 핸들러 호출(가드 포함). 던지면 { thrown: message }. */
    async invoke(channel, args = [], event = trustedEvent()) {
      const fn = handlers.get(channel);
      if (!fn) throw new Error(`main harness: '${channel}' 핸들러가 없다`);
      return inEnvironment(async () => {
        try { return { value: await fn(event, ...args) }; } catch (err) { return { thrown: err.message }; }
      });
    },
    /** ipcMain.on 리스너 호출. sendSync의 returnValue를 돌려준다. */
    emit(channel, args = [], event = trustedEvent()) {
      const list = listeners.get(channel);
      if (!list) throw new Error(`main harness: '${channel}' 리스너가 없다`);
      const ev = { ...event, returnValue: undefined };
      const restore = applyEnvironment();
      try { for (const fn of [...list]) fn(ev, ...args); } finally { restore(); }
      return ev.returnValue;
    },
    /** app 이벤트(window-all-closed·activate 등)를 낸다. */
    emitApp(event, ...args) {
      const restore = applyEnvironment();
      try { appEvents.emit(event, ...args); } finally { restore(); }
    },
  };
}

module.exports = { loadMain, TEST_INTRANET_URL, REPO_DIR, ELECTRON_DIR };
