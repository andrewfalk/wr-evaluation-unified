// G7-기타: 시작부 · 창 · 메뉴 · UI 채널 · 종료/새로고침/업데이트 설치 흐름(REFACTORING_ROADMAP Phase 3 P3-03) —
// 메인 프로세스를 타깃별로 그대로(scripts/lib/mainHarness.cjs) 띄워, 창 옵션(preload·아이콘 경로), 로드 주소, 이동 가드,
// 세션 권한·프록시, 감사 시작, 메뉴 템플릿과 각 항목을 눌렀을 때 일어나는 일, show-alert·show-confirm·get-app-version,
// 미저장 초안이 있을 때의 종료·새로고침·업데이트 설치 확인 흐름을 순서대로 얼린다.
// main.js를 나누는 PR(창·메뉴·종료·설치 흐름을 옮기는 P3-10 포함)에서는 바뀌면 안 된다.
// 갱신은 의도한 변경에서만: `npx vitest run -u electron/__tests__/mainWindow.characterization.test.js` + PR에 diff와 이유.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const { loadMain, TEST_INTRANET_URL } = require('../../scripts/lib/mainHarness.cjs');

const tempDirs = [];
function tempUserData() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-main-window-'));
  tempDirs.push(dir);
  return path.join(dir, 'userData');
}
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const settle = () => new Promise((resolve) => setImmediate(resolve));
const goldenJson = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** 메뉴 템플릿을 비교할 모양으로(클릭 함수는 '<click>'). */
function menuShape(template) {
  return template.map((item) => {
    const out = {};
    for (const [k, v] of Object.entries(item)) {
      if (k === 'submenu') out.submenu = menuShape(v);
      else out[k] = typeof v === 'function' ? '<click>' : v;
    }
    return out;
  });
}

/** 메뉴의 클릭 항목을 하나씩 눌러 각자 일어난 기록을 모은다(종료는 따로 본다). */
async function clickEach(h, skipLabels = []) {
  const out = {};
  for (const top of h.applicationMenu.template) {
    for (const item of top.submenu) {
      if (typeof item.click !== 'function' || skipLabels.includes(item.label)) continue;
      const from = h.log.length;
      item.click();
      await settle();
      out[`${top.label} > ${item.label}`] = h.log.slice(from);
    }
  }
  return out;
}

/** 가드 리스너를 불러 막혔는지 본다. */
function guardResults(h, urls) {
  const wc = h.mainWindow().webContents;
  const out = {};
  for (const event of ['will-navigate', 'will-redirect']) {
    out[event] = {};
    for (const url of urls) {
      let prevented = false;
      wc.emit(event, { preventDefault() { prevented = true; } }, url);
      out[event][url] = prevented ? 'blocked' : 'allowed';
    }
  }
  out.windowOpen = Object.fromEntries(urls.map((url) => [url, wc.windowOpenHandler({ url }).action]));
  return out;
}

describe('하네스 골든의 공개 저장소 규칙', () => {
  it('메인 프로세스 골든(main-*.json)에 셸의 기본 인트라넷 주소 값이 없다 — 하네스는 늘 시험 주소를 넣는다', () => {
    // 기본 주소는 인트라넷 preload에도 같은 값으로 있다(defaultIntranetUrl.consistency.test.ts) — 자리를 옮기지 않는 파일에서 읽는다.
    const source = fs.readFileSync(path.join(TEST_DIR, '..', 'preload-intranet.js'), 'utf8');
    const defaults = [...source.matchAll(/^const DEFAULT_INTRANET_URL = '([^']+)';$/gm)].map((m) => m[1]);
    expect(defaults).toHaveLength(1);
    const host = new URL(defaults[0]).hostname;
    const goldenDir = path.join(TEST_DIR, '__goldens__');
    for (const file of fs.readdirSync(goldenDir).filter((f) => f.startsWith('main-'))) {
      // 값을 실패 메시지에 내지 않으려고 포함 여부만 본다.
      expect(fs.readFileSync(path.join(goldenDir, file), 'utf8').includes(host), `${file}에 기본 주소가 들어 있다`).toBe(false);
    }
  });
});

describe('시작부 전 activate', () => {
  // 메인 창 변수의 초기값은 "아직 만든 적 없음"(undefined)이고, activate는 창이 닫힌 뒤(null)에만 새로 만든다 —
  // 시작부(whenReady)가 프록시·쿠키 정리를 기다리는 동안 온 activate가 창을 하나 더 만들지 않는다.
  it.each(['standalone', 'intranet'])('%s: 시작부 전 activate는 창을 만들지 않고, 창을 닫은 뒤의 activate는 새로 만든다', async (target) => {
    const h = loadMain({ target, userDataDir: tempUserData() });
    h.emitApp('activate');
    expect(h.windows).toHaveLength(0);
    await h.ready();
    expect(h.windows).toHaveLength(1);
    if (target === 'standalone') {
      h.mainWindow().close();
      h.emitApp('activate');
      expect(h.windows).toHaveLength(2);
    }
  });
});

describe('하네스 — 동시 실행 거부', () => {
  it('두 하네스의 ready를 겹쳐 부르면 뒤의 것을 거부하고, 끝나면 환경변수·setInterval이 원래대로다', async () => {
    const before = { target: process.env.WR_BUILD_TARGET, url: process.env.WR_INTRANET_URL, nodeEnv: process.env.NODE_ENV, setInterval: global.setInterval };
    const a = loadMain({ target: 'intranet', userDataDir: tempUserData() });
    const b = loadMain({ target: 'standalone', userDataDir: tempUserData() });
    const results = await Promise.allSettled([a.ready(), b.ready()]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect(results[1].reason.message).toContain('다른 하네스 작업이 진행 중');
    expect({ target: process.env.WR_BUILD_TARGET, url: process.env.WR_INTRANET_URL, nodeEnv: process.env.NODE_ENV, setInterval: global.setInterval }).toEqual(before);
  });
});

describe('G7-기타 — 시작부·창·메뉴·UI(골든)', () => {
  it('독립형: 시작부 기록 · 이동 가드 · 메뉴 · UI 채널', async () => {
    const h = loadMain({ target: 'standalone', userDataDir: tempUserData(), dialogResponses: [0, 0, 0, 1] }); // 버전 정보 · 알림 · 확인('확인') · 확인('취소')
    const loadLog = [...h.log];
    await h.ready();
    const out = {
      loadLog,
      startup: h.log.slice(loadLog.length),
      permissions: Object.fromEntries(['clipboard-sanitized-write', 'media', 'notifications', 'geolocation', 'openExternal'].map((p) => {
        let answer;
        h.session.permissionRequestHandler(null, p, (v) => { answer = v; });
        return [p, { request: answer, check: h.session.permissionCheckHandler(null, p) }];
      })),
      guards: guardResults(h, ['file:///C:/somewhere/else.html', 'https://example.test/', 'http://localhost:3000/']),
      menu: menuShape(h.applicationMenu.template),
      menuClicks: await clickEach(h, ['종료']),
      appVersion: h.emit('get-app-version'),
      showAlert: await h.invoke('show-alert', ['알림 문구']),
      showConfirmOk: await h.invoke('show-confirm', ['확인 문구']),
      showConfirmCancel: await h.invoke('show-confirm', ['확인 문구']),
    };
    out.uiLog = h.log.filter((e) => e.type === 'dialog.showMessageBox');
    {
      const from = h.log.length;
      h.emit('set-stats-available', [true]);
      h.emit('set-stats-available', [true]); // 같은 값은 메뉴를 다시 그리지 않는다
      out.statsAvailable = { log: h.log.slice(from), menuItem: menuShape(h.applicationMenu.template)[1].submenu[3] };
    }
    {
      const from = h.log.length;
      h.mainWindow().close(); // 독립형은 종료 가드가 없다
      out.closeStandalone = h.log.slice(from);
      h.emitApp('window-all-closed');
      out.windowAllClosed = h.log.slice(from);
    }
    await expect(goldenJson(out)).toMatchFileSnapshot('./__goldens__/main-window-standalone.json');
  });

  it('인트라넷: 시작부 기록(프록시·쿠키·감사 시작) · 이동 가드 · 메뉴 · 토큰 전달', async () => {
    const h = loadMain({ target: 'intranet', userDataDir: tempUserData() });
    const loadLog = [...h.log];
    await h.ready();
    const out = {
      loadLog,
      startup: h.log.slice(loadLog.length),
      guards: guardResults(h, [`${TEST_INTRANET_URL}/app`, 'https://example.test/', 'http://localhost:3000/']),
      menu: menuShape(h.applicationMenu.template),
      menuClicks: await clickEach(h, ['종료', '업데이트 설치 (재시작)']),
    };
    {
      const from = h.log.length;
      h.emit('set-access-token', ['token-1']);
      h.emit('set-access-token', ['']);
      h.emit('set-access-token', ['token-2'], { sender: { getURL: () => 'https://other.test/' }, senderFrame: { url: `${TEST_INTRANET_URL}/` } });
      await settle();
      out.accessToken = h.log.slice(from);
    }
    {
      const from = h.log.length;
      h.emitApp('activate'); // 창이 있으면 새로 만들지 않는다
      out.activateWithWindow = h.log.slice(from);
    }
    await expect(goldenJson(out)).toMatchFileSnapshot('./__goldens__/main-window-intranet.json');
  });

  it('인트라넷: 종료·새로고침 — 미저장 초안 확인창, 로그아웃 대기와 그 응답', async () => {
    const out = {};
    {
      // 초안 없음 → 확인 없이 렌더러 로그아웃 요청 → quit-logout-done → 닫힘
      const h = loadMain({ target: 'intranet', userDataDir: tempUserData() });
      await h.ready();
      const win = h.mainWindow();
      const from = h.log.length;
      win.close();
      await settle();
      out.noDraft_beforeDone = h.log.slice(from);
      const listenersWhileWaiting = h.listeners.get('quit-logout-done')?.length ?? 0;
      h.emit('quit-logout-done', [], { sender: { other: true } }); // 다른 창의 응답은 무시
      await settle();
      h.emit('quit-logout-done', [], { sender: win.webContents });
      await settle();
      out.noDraft = { log: h.log.slice(from), listenersWhileWaiting, listenersAfter: h.listeners.get('quit-logout-done')?.length ?? 0 };
    }
    {
      // 초안 있음 → 확인창 '취소' → 닫히지 않음 → 다시 닫기 '계속' → 로그아웃 → 닫힘
      const h = loadMain({ target: 'intranet', userDataDir: tempUserData(), dialogResponses: [0, 1] });
      await h.ready();
      const win = h.mainWindow();
      h.emit('set-has-unsaved-draft', [true]);
      const from = h.log.length;
      win.close();
      await settle();
      win.close();
      await settle();
      h.emit('quit-logout-done', [], { sender: win.webContents });
      await settle();
      out.draftCancelThenProceed = h.log.slice(from);
    }
    {
      // 새로고침(메뉴): 초안 없음 → 바로, 초안 있음 → 확인창 '계속' → 새로고침
      const h = loadMain({ target: 'intranet', userDataDir: tempUserData(), dialogResponses: [1] });
      await h.ready();
      const reload = h.applicationMenu.template.find((m) => m.label === '보기').submenu.find((i) => i.label === '새로고침');
      const from = h.log.length;
      reload.click();
      await settle();
      h.emit('set-has-unsaved-draft', [true]);
      reload.click();
      await settle();
      out.reload = h.log.slice(from);
    }
    {
      // 로그아웃 응답이 없으면 3초 뒤 닫힌다.
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const h = loadMain({ target: 'intranet', userDataDir: tempUserData() });
      await h.ready();
      const from = h.log.length;
      h.mainWindow().close();
      await vi.advanceTimersByTimeAsync(2999);
      const beforeTimeout = h.log.slice(from).map((e) => e.type);
      await vi.advanceTimersByTimeAsync(1);
      out.logoutTimeout = { beforeTimeout, after: h.log.slice(from).map((e) => e.type) };
      vi.useRealTimers();
    }
    await expect(goldenJson(out)).toMatchFileSnapshot('./__goldens__/main-exit-flow.json');
  });

  it('인트라넷: 업데이트 다운로드 완료 → 설치 확인 → 로그아웃 → 설치 실행, 설치 실패 복구', async () => {
    const out = {};
    {
      const h = loadMain({ target: 'intranet', userDataDir: tempUserData(), dialogResponses: [1] });
      await h.ready();
      const win = h.mainWindow();
      const from = h.log.length;
      h.autoUpdater.emit('update-downloaded', { version: '9.9.9' });
      await settle();
      h.emit('quit-logout-done', [], { sender: win.webContents });
      await settle();
      await settle();
      out.installNow = { log: h.log.slice(from), installItem: menuShape(h.applicationMenu.template).at(-1).submenu[1] };
    }
    {
      // '나중에' → 메뉴의 설치 항목이 켜진 채로 남는다 → 메뉴로 다시 → 설치 중 오류 이벤트 → 메뉴 복구
      const h = loadMain({ target: 'intranet', userDataDir: tempUserData(), dialogResponses: [0, 1] });
      await h.ready();
      const win = h.mainWindow();
      const from = h.log.length;
      h.autoUpdater.emit('update-downloaded', { version: '9.9.9' });
      await settle();
      const laterItem = menuShape(h.applicationMenu.template).at(-1).submenu[1];
      h.applicationMenu.template.at(-1).submenu.find((i) => i.id === 'install-update').click();
      await settle();
      h.emit('quit-logout-done', [], { sender: win.webContents });
      await settle();
      h.autoUpdater.emit('error', new Error('install failed'));
      await settle();
      out.laterThenMenuThenError = { log: h.log.slice(from), laterItem, itemAfterError: menuShape(h.applicationMenu.template).at(-1).submenu[1] };
    }
    {
      // 초안이 있을 때의 설치 확인은 초안 문구로 묻는다('취소').
      const h = loadMain({ target: 'intranet', userDataDir: tempUserData(), dialogResponses: [0] });
      await h.ready();
      h.emit('set-has-unsaved-draft', [true]);
      const from = h.log.length;
      h.autoUpdater.emit('update-downloaded', { version: '9.9.9' });
      await settle();
      out.draftDeclines = h.log.slice(from);
    }
    {
      // 창이 닫히면 창의 업데이트 리스너를 뗀다.
      const h = loadMain({ target: 'intranet', userDataDir: tempUserData() });
      await h.ready();
      const before = { downloaded: h.autoUpdater.listenerCount('update-downloaded'), error: h.autoUpdater.listenerCount('error') };
      const win = h.mainWindow();
      win.close();
      await settle();
      h.emit('quit-logout-done', [], { sender: win.webContents });
      await settle();
      out.listenersDetachedOnClose = { before, after: { downloaded: h.autoUpdater.listenerCount('update-downloaded'), error: h.autoUpdater.listenerCount('error') } };
    }
    await expect(goldenJson(out)).toMatchFileSnapshot('./__goldens__/main-install-flow.json');
  });

  it('인트라넷: 주소가 없으면 오류 창을 띄우고 끝낸다 · UI 채널은 창이 없으면 대화상자를 띄우지 않는다', async () => {
    const out = {};
    {
      const h = loadMain({ target: 'intranet', userDataDir: tempUserData(), intranetUrl: ' ' }); // trim 뒤 빈 값 = 주소 없음
      const from = h.log.length;
      out.noWindowAlert = await h.invoke('show-alert', ['x'], { sender: { getURL: () => '' }, senderFrame: { url: '' } });
      await h.ready();
      out.missingUrl = h.log.slice(from);
    }
    {
      const h = loadMain({ target: 'intranet', userDataDir: tempUserData() });
      out.beforeReady = {
        alert: await h.invoke('show-alert', ['x']),
        confirm: await h.invoke('show-confirm', ['x']),
        dialogs: h.log.filter((e) => e.type.startsWith('dialog.')).length,
      };
    }
    await expect(goldenJson(out)).toMatchFileSnapshot('./__goldens__/main-window-edge.json');
  });
});
