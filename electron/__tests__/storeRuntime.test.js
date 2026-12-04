// 독립형 저장소의 연결부(REFACTORING_ROADMAP Phase 3 P3-24b — 구간 B 계획 3절 · 4절 · 원칙 8 · 위험 14).
// prepareStandaloneStore를 가짜 app·safeStorage·BrowserWindow와 주입한 시계·잠으로 직접 부른다(Electron 없이). 픽스처는 지어낸 값이다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const runtime = require('../main/fs/storeRuntime.js');
const { createFakeSafeStorage } = require('../../scripts/lib/fakeElectron.cjs');
const { writeLegacyFixture } = require('../../scripts/lib/storeFixture.cjs');
const { fakeDpapiBlob, fakeLocalStateKey } = require('../../scripts/lib/fakeDpapiKey.cjs');

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-runtime-')); runtime.resetStoreRuntimeForTests(); });
afterEach(() => { runtime.resetStoreRuntimeForTests(); fs.rmSync(tmp, { recursive: true, force: true }); });

function fakeApp({ userData = path.join(tmp, 'userData'), appData = path.join(tmp, 'appData'), isPackaged = true } = {}) {
  return { isPackaged, getPath: (n) => (n === 'userData' ? userData : n === 'appData' ? appData : (() => { throw new Error(n); })()) };
}
function fakeWindows() {
  const opened = [];
  class Win {
    constructor(opts) { this.opts = opts; this.closed = false; this.url = null; opened.push(this); }
    loadURL(u) { this.url = u; return Promise.resolve(); }
    isDestroyed() { return this.closed; }
    close() { this.closed = true; }
  }
  return { BrowserWindow: Win, opened };
}
/** DPAPI 형식(구조가 온전한 보호 자료)의 지어낸 열쇠 칸 값 — 실제 열쇠 아님 */
const FAKE_DPAPI_KEY = fakeLocalStateKey();
const writeLocalState = (userData) => {
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(path.join(userData, 'Local State'), JSON.stringify({ os_crypt: { encrypted_key: FAKE_DPAPI_KEY } }));
};
function deps(over = {}) {
  let t = Date.UTC(2026, 11, 4, 9, 0, 0);
  let mono = 9 * 3600_000; // 원천 ② — 잠이 지나간 만큼 늘어난다
  return {
    safeStorage: createFakeSafeStorage(),
    bootClock: { uptimeMs: () => 10 * 3600_000, hrMs: () => mono },
    now: () => t,
    sleep: async (ms) => { t += ms; mono += ms; },
    pid: 4242,
    isPidAlive: () => false,
    ...over,
  };
}

describe('개발 실행 보호(원칙 8)', () => {
  it('패키지되지 않은 실행의 userData가 기본 경로(대소문자 무시)면 열지 않는다 — 아무 파일도 만들지 않는다', async () => {
    const appData = path.join(tmp, 'appData');
    const userData = path.join(appData, 'WR-EVALUATION-UNIFIED');
    const app = fakeApp({ userData, appData, isPackaged: false });
    expect(runtime.isDevRunOnDefaultUserData(app)).toBe(true);
    const { BrowserWindow } = fakeWindows();
    const r = await runtime.prepareStandaloneStore({ app, BrowserWindow, ...deps() });
    expect(r.action).toBe('locked');
    expect(runtime.storeStatus()).toMatchObject({ mode: 'locked', lockedReason: 'dev_default_userdata' });
    expect(() => runtime.getStoreFacade().loadItems()).toThrow('STORE_BLOCKED:locked');
    expect(fs.existsSync(userData)).toBe(false);
  });
  it('다른 userData(--user-data-dir)거나 패키지된 실행이면 보호하지 않는다', () => {
    expect(runtime.isDevRunOnDefaultUserData(fakeApp({ isPackaged: false }))).toBe(false);
    const appData = path.join(tmp, 'appData');
    expect(runtime.isDevRunOnDefaultUserData(fakeApp({ userData: path.join(appData, 'wr-evaluation-unified'), appData, isPackaged: true }))).toBe(false);
  });
});

describe('열쇠가 디스크에 적힌 뒤에만(3절 — 멈춤 ①)', () => {
  it('Local State 열쇠 칸 판정: 없음·깨짐·칸 없음은 없음', () => {
    const ud = path.join(tmp, 'ud');
    expect(runtime.localStateKeyOnDisk(fs, ud)).toBe(false);
    fs.mkdirSync(ud);
    fs.writeFileSync(path.join(ud, 'Local State'), '{ broken');
    expect(runtime.localStateKeyOnDisk(fs, ud)).toBe(false);
    fs.writeFileSync(path.join(ud, 'Local State'), JSON.stringify({ os_crypt: {} }));
    expect(runtime.localStateKeyOnDisk(fs, ud)).toBe(false);
    writeLocalState(ud);
    expect(runtime.localStateKeyOnDisk(fs, ud)).toBe(true);
  });

  it('열쇠 칸이 DPAPI 형식이 아니면(손상된 문자열·다른 값·너무 짧음) 적힌 것으로 보지 않는다 — 바탕 프로그램이 새 열쇠를 쓰기를 기다린다', () => {
    const ud = path.join(tmp, 'ud2');
    fs.mkdirSync(ud);
    for (const bad of ['broken', Buffer.from('not-dpapi-value-here').toString('base64'), Buffer.from('DPAPI').toString('base64'), '***']) {
      fs.writeFileSync(path.join(ud, 'Local State'), JSON.stringify({ os_crypt: { encrypted_key: bad } }));
      expect(runtime.localStateKeyOnDisk(fs, ud), bad).toBe(false);
    }
  });

  it('DPAPI 접두는 있지만 보호 자료가 잘렸거나 구조가 맞지 않으면 적힌 것으로 보지 않는다(P3-24b 검토 2회차)', () => {
    const ud = path.join(tmp, 'ud3');
    fs.mkdirSync(ud);
    const keyOf = (blob) => Buffer.concat([Buffer.from('DPAPI', 'latin1'), blob]).toString('base64');
    const put = (v) => fs.writeFileSync(path.join(ud, 'Local State'), JSON.stringify({ os_crypt: { encrypted_key: v } }));
    const blob = fakeDpapiBlob();
    put(keyOf(blob));
    expect(runtime.localStateKeyOnDisk(fs, ud)).toBe(true);
    // 검토가 든 값: 접두 뒤 17바이트
    put(Buffer.from(`DPAPI${'x'.repeat(17)}`).toString('base64'));
    expect(runtime.localStateKeyOnDisk(fs, ud)).toBe(false);
    // 온전한 자료를 어디서 잘라도 거짓
    for (let n = 0; n < blob.length; n += 1) expect(runtime.isDpapiBlob(blob.subarray(0, n)), `잘린 길이 ${n}`).toBe(false);
    // 온전한 자료라도 앞 다섯 글자가 'DPAPI'가 아니면 거짓
    put(Buffer.concat([Buffer.from('XPAPI', 'latin1'), blob]).toString('base64'));
    expect(runtime.localStateKeyOnDisk(fs, ud)).toBe(false);
    // 덧붙은 바이트 · 다른 버전 · 다른 공급자
    expect(runtime.isDpapiBlob(Buffer.concat([blob, Buffer.from([0])]))).toBe(false);
    const v2 = Buffer.from(blob); v2.writeUInt32LE(2, 0);
    expect(runtime.isDpapiBlob(v2)).toBe(false);
    const other = Buffer.from(blob); other[4] ^= 0xff;
    expect(runtime.isDpapiBlob(other)).toBe(false);
    expect(fakeLocalStateKey()).toBe(keyOf(blob));
  });

  it('대기 상한은 단조 시간으로 잰다 — 기다리는 사이 벽시계가 뒤로 가도 15초 안에 끝난다', async () => {
    const app = fakeApp();
    const { BrowserWindow } = fakeWindows();
    const d = deps();
    let sleeps = 0;
    let wall = d.now();
    const mono0 = d.bootClock.hrMs();
    let mono = mono0;
    const r = await runtime.prepareStandaloneStore({
      app, BrowserWindow, ...d,
      now: () => wall,
      bootClock: { uptimeMs: () => 10 * 3600_000, hrMs: () => mono },
      sleep: async (ms) => { sleeps += 1; if (sleeps > 200) throw new Error('끝나지 않는다'); mono += ms; wall -= 3600_000; },
    });
    expect(r.action).toBe('plain_this_run');
    expect(mono - mono0).toBeLessThanOrEqual(runtime.KEY_WAIT_LIMIT_MS + 1000);
  });

  it('열쇠가 아직 없으면 고정 문구 안내 창을 띄우고 기다린다 — 나타나면 암호화 저장소로 연다', async () => {
    const app = fakeApp();
    const { BrowserWindow, opened } = fakeWindows();
    let polls = 0;
    const d = deps();
    const sleep0 = d.sleep;
    d.sleep = async (ms) => { await sleep0(ms); polls += 1; if (polls === 3) writeLocalState(app.getPath('userData')); };
    const r = await runtime.prepareStandaloneStore({ app, BrowserWindow, ...d });
    expect(opened).toHaveLength(1);
    expect(decodeURIComponent(opened[0].url)).toContain(runtime.GUIDE_TEXT.key_wait);
    expect(opened[0].opts.webPreferences).toMatchObject({ contextIsolation: true, nodeIntegration: false, sandbox: true });
    expect(opened[0].opts.webPreferences.preload).toBeUndefined();
    expect(runtime.storeStatus().mode).toBe('encrypted');
    expect(polls).toBe(3);
    r.closeGuide();
    expect(opened[0].closed).toBe(true);
  });

  it('15초 상한을 넘기면 이번 실행은 평문 — 암호화 파일을 하나도 만들지 않는다', async () => {
    const app = fakeApp();
    writeLegacyFixture(path.join(app.getPath('userData'), 'wr-eval-data'));
    const { BrowserWindow } = fakeWindows();
    const r = await runtime.prepareStandaloneStore({ app, BrowserWindow, ...deps() });
    expect(r.action).toBe('plain_this_run');
    expect(runtime.storeStatus().mode).toBe('plain');
    expect(fs.existsSync(path.join(app.getPath('userData'), 'wr-eval-data', 'secure'))).toBe(false);
    expect(runtime.getStoreFacade().loadItems().map((i) => i.id).sort()).toEqual(['item-1', 'item-2']);
  });
});

describe('이전 안내 창(4절 — 평문 합계 20 MB 이상)', () => {
  it('큰 평문이 있으면 이전 전에 안내 창을 띄우고, 부른 쪽이 메인 창을 만든 뒤 닫는다', async () => {
    const app = fakeApp();
    writeLocalState(app.getPath('userData'));
    const dataDir = path.join(app.getPath('userData'), 'wr-eval-data');
    writeLegacyFixture(dataDir, { items: 1 });
    fs.writeFileSync(path.join(dataDir, 'saved', 'big-1.json'), JSON.stringify({ id: 'big-1', blob: 'x'.repeat(runtime.BIG_PLAIN_BYTES) }));
    const { BrowserWindow, opened } = fakeWindows();
    // 안내 페이지가 다 그려진 뒤에 이전을 시작한다 — 페이지 로드가 끝나는 순간에 저장소가 아직 손대지 않았어야 한다
    let storeTouchedBeforeShown = null;
    class SlowWin extends BrowserWindow {
      loadURL(u) {
        super.loadURL(u);
        return new Promise((resolve) => setTimeout(() => { storeTouchedBeforeShown = fs.existsSync(path.join(dataDir, 'store-pointer.json')); resolve(); }, 30));
      }
    }
    const r = await runtime.prepareStandaloneStore({ app, BrowserWindow: SlowWin, ...deps() });
    expect(storeTouchedBeforeShown).toBe(false);
    expect(opened).toHaveLength(1);
    expect(decodeURIComponent(opened[0].url)).toContain(runtime.GUIDE_TEXT.big_migration);
    expect(runtime.storeStatus().mode).toBe('encrypted');
    expect(opened[0].closed).toBe(false); // 메인 창 전에는 닫지 않는다
    r.closeGuide();
    expect(opened[0].closed).toBe(true);
  });
  it('작은 평문·이미 암호화 정본이면 띄우지 않는다', async () => {
    const app = fakeApp();
    writeLocalState(app.getPath('userData'));
    writeLegacyFixture(path.join(app.getPath('userData'), 'wr-eval-data'));
    const { BrowserWindow, opened } = fakeWindows();
    await runtime.prepareStandaloneStore({ app, BrowserWindow, ...deps() });
    expect(opened).toHaveLength(0);
    expect(runtime.legacyPlainBytes(fs, path.join(app.getPath('userData'), 'wr-eval-data'))).toBe(0); // 이전 뒤(everEncrypted)
  });
});

describe('준비 실패 · 시작 id · 가동 시간 원천', () => {
  it('준비가 예외로 끝나도 locked(prepare_failed)로 연다(창은 부른 쪽이 띄운다)', async () => {
    const app = fakeApp();
    writeLocalState(app.getPath('userData'));
    const { BrowserWindow } = fakeWindows();
    const boom = { uptimeMs: () => { throw new Error('boom'); }, hrMs: () => 0 };
    const r = await runtime.prepareStandaloneStore({ app, BrowserWindow, ...deps({ bootClock: boom }) });
    expect(r.action).toBe('locked');
    expect(runtime.storeStatus()).toMatchObject({ mode: 'locked', lockedReason: 'prepare_failed' });
  });
  it('준비 전에는 잠긴 것으로 거부한다', () => {
    expect(() => runtime.getStoreFacade()).toThrow('STORE_BLOCKED:locked');
  });
  it('시작 id는 파일 이름에 쓸 수 있는 글자만', () => {
    expect(runtime.makeStartId(1796374800000, 4242)).toBe('run-1796374800000-4242');
    expect(runtime.makeStartId('1.5e12', '42/../x')).toMatch(/^run-[0-9]*-[0-9]*$/);
  });
  it('연결부는 가동 시간을 bootClock으로만 읽는다(os.uptime · process.hrtime · process.uptime을 직접 부르지 않는다)', () => {
    const src = fs.readFileSync(fileURLToPath(new URL('../main/fs/storeRuntime.js', import.meta.url)), 'utf8')
      .split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n'); // 주석 줄은 빼고 코드만
    expect(src).toMatch(/createBootClock\(\)/);
    expect(src).not.toMatch(/os\.uptime\s*\(|process\.hrtime|process\.uptime\s*\(/);
  });
});

describe('주기 작업 · 다시 준비 · 저장소 잠금 넘겨받기(P3-24c-1)', () => {
  const lockFile = (app) => path.join(app.getPath('userData'), 'wr-eval-data', 'store.lock');
  const writeForeignLock = (app, kind = 'p') => {
    fs.mkdirSync(path.dirname(lockFile(app)), { recursive: true });
    fs.writeFileSync(lockFile(app), `777777:${kind}:other`);
  };

  it('창을 만든 직후 1회(다음 차례) + 6시간마다 — 멈추면 반복도 멈춘다', async () => {
    const app = fakeApp();
    writeLocalState(app.getPath('userData'));
    await runtime.prepareStandaloneStore({ app, ...fakeWindows(), ...deps() });
    const timers = [];
    let cleared = null;
    const stop = runtime.startStoreMaintenance({
      getMainWindow: () => null,
      setTimer: (fn, ms) => timers.push({ kind: 'once', fn, ms }),
      setRepeat: (fn, ms) => { timers.push({ kind: 'repeat', fn, ms }); return 'h1'; },
      clearRepeat: (h) => { cleared = h; },
    });
    expect(timers.map((t) => [t.kind, t.ms])).toEqual([['once', 0], ['repeat', 6 * 60 * 60 * 1000]]);
    expect(runtime.MAINTENANCE_INTERVAL_MS).toBe(6 * 60 * 60 * 1000);
    stop();
    expect(cleared).toBe('h1');
  });

  it('주기 작업은 예외로 메인 프로세스를 끊지 않고, 화면의 첫 호출 전에는 밀지도 기준을 정하지도 않는다 — 그 뒤 바뀌면 민다', async () => {
    const app = fakeApp();
    writeLocalState(app.getPath('userData'));
    await runtime.prepareStandaloneStore({ app, ...fakeWindows(), ...deps() });
    const sent = [];
    const win = { isDestroyed: () => false, webContents: { send: (ch, s) => sent.push([ch, s]) } };
    expect(runtime.runStoreMaintenance(() => win)).toMatchObject({ ran: true, errors: [] });
    expect(sent).toEqual([]); // 화면은 시작할 때 상태를 직접 읽는다
    fs.mkdirSync(path.join(app.getPath('userData'), 'wr-eval-data', 'pending-delete', 'b1'), { recursive: true });
    runtime.runStoreMaintenance(() => win);
    expect(sent).toEqual([]); // 화면의 첫 호출 전 — 기준이 없다(주기 작업이 기준을 정하면 첫 호출의 밀어 주기가 빠진다)
    runtime.notifyStatusIfChanged(() => win); // 화면의 첫 호출(fs·store 채널)
    expect(sent).toHaveLength(1);
    expect(sent[0][1].plainPending).toEqual({ batches: 1 });
    fs.mkdirSync(path.join(app.getPath('userData'), 'wr-eval-data', 'pending-delete', 'b2'), { recursive: true });
    runtime.runStoreMaintenance(() => win);
    expect(sent).toHaveLength(2);
    expect(sent[1][1].plainPending).toEqual({ batches: 2 });
    runtime.runStoreMaintenance(() => win);
    expect(sent).toHaveLength(2); // 바뀌지 않았으면 보내지 않는다
    const facade = runtime.getStoreFacade();
    facade.maintenance = () => { throw new Error('boom'); };
    expect(() => runtime.runStoreMaintenance(() => win)).not.toThrow();
  });

  it('살아 있는 다른 pid의 저장소 잠금: 개발 실행(단일 실행 잠금 없음)은 store_busy, 단일 실행 잠금을 쥔 패키지 실행은 넘겨받아 연다', async () => {
    const dev = fakeApp({ isPackaged: false });
    writeLocalState(dev.getPath('userData'));
    writeForeignLock(dev);
    await runtime.prepareStandaloneStore({ app: dev, ...fakeWindows(), ...deps({ isPidAlive: () => true }) });
    expect(runtime.storeStatus()).toMatchObject({ mode: 'locked', lockedReason: 'store_busy' });

    runtime.resetStoreRuntimeForTests();
    const pkg = { ...fakeApp({ isPackaged: true }), hasSingleInstanceLock: () => true };
    await runtime.prepareStandaloneStore({ app: pkg, ...fakeWindows(), ...deps({ isPidAlive: () => true }) });
    expect(runtime.storeStatus().mode).toBe('encrypted');

    // 패키지되지 않은 실행은 잠금을 쥐었다고 해도 넘겨받지 않는다(개발 실행은 단일 실행 잠금을 걸지 않는다)
    runtime.resetStoreRuntimeForTests();
    writeForeignLock(dev);
    await runtime.prepareStandaloneStore({ app: { ...dev, hasSingleInstanceLock: () => true }, ...fakeWindows(), ...deps({ isPidAlive: () => true }) });
    expect(runtime.storeStatus()).toMatchObject({ mode: 'locked', lockedReason: 'store_busy' });

    // 살아 있는 개발 실행이 쓴 잠금은 패키지 실행도 넘겨받지 않는다(같은 --user-data-dir — P3-24c-1 검토)
    runtime.resetStoreRuntimeForTests();
    writeForeignLock(pkg, 'd');
    await runtime.prepareStandaloneStore({ app: pkg, ...fakeWindows(), ...deps({ isPidAlive: () => true }) });
    expect(runtime.storeStatus()).toMatchObject({ mode: 'locked', lockedReason: 'store_busy' });

    runtime.resetStoreRuntimeForTests();
    writeForeignLock(pkg);
    const noLock = { ...fakeApp({ isPackaged: true }), hasSingleInstanceLock: () => false };
    await runtime.prepareStandaloneStore({ app: noLock, ...fakeWindows(), ...deps({ isPidAlive: () => true }) });
    expect(runtime.storeStatus()).toMatchObject({ mode: 'locked', lockedReason: 'store_busy' });
  });

  it('다시 준비: 잠김이 지나가면 같은 의존성으로 다시 열고, 동시에 부르면 한 번만 한다', async () => {
    const app = fakeApp({ isPackaged: false });
    writeLocalState(app.getPath('userData'));
    writeForeignLock(app);
    const d = deps({ isPidAlive: () => true });
    expect(await runtime.reopenStandaloneStore()).toEqual({ action: 'not_prepared' });
    await runtime.prepareStandaloneStore({ app, ...fakeWindows(), ...d });
    expect(runtime.storeStatus().lockedReason).toBe('store_busy');
    fs.rmSync(lockFile(app));
    const p1 = runtime.reopenStandaloneStore();
    const p2 = runtime.reopenStandaloneStore();
    expect(p1).toBe(p2);
    expect(await p1).toEqual({ action: 'migrate' });
    expect(runtime.storeStatus().mode).toBe('encrypted');
  });
});

describe('저장소 잠금에 적는 실행 종류(P3-24c-1 검토)', () => {
  it('패키지된 실행은 p, 개발 실행은 d를 적는다', async () => {
    for (const [isPackaged, kind] of [[true, 'p'], [false, 'd']]) {
      runtime.resetStoreRuntimeForTests();
      const app = fakeApp({ isPackaged, userData: path.join(tmp, `ud-${kind}`) });
      writeLocalState(app.getPath('userData'));
      const written = [];
      const recFs = { ...fs, writeSync: (fd, data, ...rest) => { written.push(String(data)); return fs.writeSync(fd, data, ...rest); } };
      await runtime.prepareStandaloneStore({ app, ...fakeWindows(), ...deps({ fs: recFs }) });
      expect(runtime.storeStatus().mode).toBe('encrypted');
      expect(written.filter((w) => /^\d+:[pd]:[a-z0-9]+$/.test(w))).toEqual([expect.stringMatching(new RegExp(`^4242:${kind}:`))]);
    }
  });
});

describe('멈춤 ② 확인(T5 · T6)', () => {
  it('T5 개발 실행 보호: 같은 기본 폴더를 정션으로 가리켜도 실제 경로로 견주어 막는다', async () => {
    const appData = path.join(tmp, 'appData');
    const real = path.join(appData, 'wr-evaluation-unified');
    fs.mkdirSync(real, { recursive: true });
    const link = path.join(tmp, 'alias-userdata');
    fs.symlinkSync(real, link, 'junction');
    const app = fakeApp({ userData: link, appData, isPackaged: false });
    expect(runtime.isDevRunOnDefaultUserData(app)).toBe(true);
    await runtime.prepareStandaloneStore({ app, ...fakeWindows(), ...deps() });
    expect(runtime.storeStatus()).toMatchObject({ mode: 'locked', lockedReason: 'dev_default_userdata' });
    expect(fs.readdirSync(real)).toEqual([]); // 아무것도 만들지 않았다
  });

  it('T6 준비 경로 어디서 던져도 창은 뜨고 잠김(prepare_failed)으로 연다', async () => {
    const app = { isPackaged: true, getPath: () => { throw new Error('no path'); } };
    const r = await runtime.prepareStandaloneStore({ app, ...fakeWindows(), ...deps() });
    expect(r.action).toBe('locked');
    expect(runtime.storeStatus()).toMatchObject({ mode: 'locked', lockedReason: 'prepare_failed', lockActions: ['retry'] });
    expect(() => runtime.getStoreFacade().loadItems()).toThrow('STORE_BLOCKED:locked');
  });

  it('T6 열쇠 되돌리기의 끝맺음이 던져도 정상으로 열린 저장소를 잠그지 않는다', async () => {
    const app = fakeApp();
    writeLocalState(app.getPath('userData'));
    await runtime.prepareStandaloneStore({ app, ...fakeWindows(), ...deps() });
    // 표식 자리가 폴더라 끝맺음이 지우지 못한다(던진다)
    const pending = path.join(app.getPath('userData'), 'wr-eval-data', 'secure', 'keyrestore-pending.json');
    fs.mkdirSync(path.join(pending, 'x'), { recursive: true });
    runtime.resetStoreRuntimeForTests();
    await runtime.prepareStandaloneStore({ app, ...fakeWindows(), ...deps() });
    expect(runtime.storeStatus().mode).toBe('encrypted');
  });
});

describe('구간 B 최종 확인 U6 — 개발 실행 판정에서 실제 경로를 구하지 못할 때', () => {
  it('어느 쪽이 없으면(ENOENT) 같은 폴더가 아니다 · 그 밖의 이유로 실제 경로를 못 구하면 기본 경로로 보고 잠근다', () => {
    const app = fakeApp({ isPackaged: false });
    const fsWith = (code) => ({ ...fs, realpathSync: Object.assign((p) => fs.realpathSync(p), { native: () => { throw Object.assign(new Error('x'), { code }); } }) });
    expect(runtime.isDevRunOnDefaultUserData(app, fsWith('ENOENT'))).toBe(false);
    expect(runtime.isDevRunOnDefaultUserData(app, fsWith('EACCES'))).toBe(true);
    expect(runtime.isDevRunOnDefaultUserData(app, fsWith('EPERM'))).toBe(true);
  });
});
