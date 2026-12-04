'use strict';
// electron/main/windows.js — 메인 창(REFACTORING_ROADMAP Phase 3 P3-10)
// 창 생성 · 종료/새로고침 확인과 렌더러 로그아웃 대기 · 업데이트 설치 흐름(창 스코프 — 종료 가드와 같은 상태를 쓴다) ·
// 이동·리다이렉트·새 창 가드 · 화면 로드 · 메뉴 등록.
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const { decideExitAction, decideUpdatePromptAction, withExitFlowMutex, installAfterLogout } = require('../exitFlow');
const { isAllowedStandaloneNavigation } = require('../navigationGuard');
const { IS_INTRANET_BUILD, INTRANET_URL, isAllowedSender } = require('./buildTarget');
const state = require('./state');
const appPaths = require('./appPaths');
const { applyUpdatePhaseTransition, handleUpdaterFailure, logUpdateEvent, setInstallUpdateEnabled, getUpdatePhase } = require('./updater');
const { createAppMenuBuilder } = require('./menu');
const { attachReloadWatcher } = require('./fs/storeRuntime');

// 메인 창은 공유 상태(state.mainWindow)

function createWindow() {
  const preloadFile = IS_INTRANET_BUILD
    ? appPaths.PRELOAD_INTRANET
    : appPaths.PRELOAD_STANDALONE;

  state.mainWindow = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 1024,
    minHeight: 768,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      preload: preloadFile,
    },
    icon: appPaths.APP_ICON,
    title: '근골격계 질환 업무관련성 평가 및 특별진찰 소견서 작성 도우미'
  });
  const win = state.mainWindow; // 이 창 인스턴스에 고정 — 아래 콜백들은 전역 mainWindow 대신 이걸 참조

  // ─ 정상 종료 시 렌더러 경유 서버 로그아웃 (창별 상태, single-flight) ──────
  let allowWindowClose = false;
  let logoutInFlight = null;
  // 종료·새로고침 confirm 다이얼로그 공유 상태 — 중복 다이얼로그 방지(exitFlowInFlight).
  let exitFlowInFlight = false;

  function showUnsavedDraftDialog(message) {
    return dialog.showMessageBox(win, {
      type: 'warning',
      buttons: ['취소', '계속'],
      defaultId: 0,
      cancelId: 0,
      title: '저장되지 않은 편집 내용',
      message,
      detail: '계속하면 편집 중인 종합소견 내용은 저장되지 않고 사라집니다.',
    }).then(({ response }) => response === 1); // '계속' 선택 여부
  }
  const setExitFlowInFlight = (v) => { exitFlowInFlight = v; };

  // close/reload 확인창이 떠 있는 동안(exitFlowInFlight)뿐 아니라, 업데이트 설치 승인 후
  // 로그아웃 대기(최대 3초, installFlowInFlight — 아래 설치 관련 상태 블록) 동안에도
  // 재진입(메뉴 재클릭·창 닫기·Ctrl+R)을 막아야 한다 — 트랙 2 계획 D-3.
  const isExitFlowBusy = () => exitFlowInFlight || installFlowInFlight;

  function confirmUnsavedDraftExit(message) {   // 기존 이름/시그니처 유지 — close/reload 호출부 무변경
    return withExitFlowMutex(() => showUnsavedDraftDialog(message), setExitFlowInFlight);
  }

  function requestRendererLogout() {
    if (logoutInFlight) return logoutInFlight; // single-flight: 연속 클릭 방지
    logoutInFlight = new Promise((resolve) => {
      if (win.isDestroyed() || win.webContents.isDestroyed()) { resolve(); return; }
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        ipcMain.removeListener('quit-logout-done', onDone);
        resolve();
      };
      const onDone = (event) => {
        if (event.sender !== win.webContents) return; // 다른 창에서 온 메시지 무시
        finish();
      };
      const timer = setTimeout(finish, 3000); // 렌더러 응답 없으면 3초 후 강제 진행
      ipcMain.on('quit-logout-done', onDone);
      try {
        win.webContents.send('app-quit-requested');
      } catch {
        finish();
      }
    });
    return logoutInFlight;
  }

  function proceedToClose() {
    requestRendererLogout().then(() => {
      allowWindowClose = true;
      if (!win.isDestroyed()) win.close();
    });
  }

  win.on('close', (event) => {
    if (allowWindowClose || !IS_INTRANET_BUILD) return;
    event.preventDefault();
    const action = decideExitAction({ hasUnsavedDraft: state.hasUnsavedDraft, exitFlowInFlight: isExitFlowBusy() });
    if (action === 'ignore') return;
    if (action === 'proceed') { proceedToClose(); return; }
    confirmUnsavedDraftExit('저장하지 않은 종합소견 편집 내용이 있습니다. 그래도 종료하시겠습니까?')
      .then(shouldProceed => { if (shouldProceed) proceedToClose(); });
  });

  // 메뉴 "새로고침"(Ctrl+R) — mainWindow.reload()를 직접 호출하면 종료 가드와
  // 무관하게 draft를 잃는다. 같은 exitFlowInFlight 상태를 공유해 종료 confirm과
  // 중복으로 뜨지 않게 한다.
  function requestSafeReload() {
    const action = decideExitAction({ hasUnsavedDraft: state.hasUnsavedDraft, exitFlowInFlight: isExitFlowBusy() });
    if (action === 'ignore') return;
    if (action === 'proceed') { win.reload(); return; }
    confirmUnsavedDraftExit('저장하지 않은 종합소견 편집 내용이 있습니다. 그래도 새로고침하시겠습니까?')
      .then(shouldProceed => { if (shouldProceed) win.reload(); });
  }

  // ── 업데이트 설치 관련 창 스코프 상태·흐름 (트랙 2, D-3) ────────────────────
  // allowWindowClose는 이 함수의 지역 변수라 모듈 레벨 initAutoUpdater()의 'error'
  // 핸들러에서는 접근할 수 없다 — 설치 실패 복구 로직 전체를 여기 창 스코프에 둔다.
  let updateReady = false;             // 설치본 다운로드 완료 여부(한 번 true면 유지)
  let installFlowInFlight = false;     // 설치 승인~로그아웃 완료 구간 재진입 잠금
  let installAttemptInFlight = false;  // quitAndInstall 호출 시도 중

  function recoverInstallAttempt(err) {          // 동기/비동기 실패 공통 복구
    if (!installFlowInFlight && !installAttemptInFlight) return;
    installAttemptInFlight = false;
    installFlowInFlight = false;                 // 재진입 잠금 해제
    allowWindowClose = false;                    // 종료 가드 복구 — 안 하면 미저장 draft 확인 없이 종료됨
    setInstallUpdateEnabled(updateReady);        // 설치본은 그대로 준비돼 있으니 재시도 경로 유지
    logUpdateEvent(`[updater] install attempt failed: ${err?.message || err}`);
  }

  function proceedToInstallUpdate() {
    if (installFlowInFlight) return Promise.resolve();
    installFlowInFlight = true;                  // 로그아웃 시작 "전에" 잠근다 — 다이얼로그가 닫히며
    setInstallUpdateEnabled(false);              // exitFlowInFlight가 풀리는 순간부터 로그아웃 완료까지의
                                                  // 공백(최대 3초)에 재진입이 없도록.
    return installAfterLogout(requestRendererLogout(), () => {
      installAttemptInFlight = true;
      applyUpdatePhaseTransition('installStart');  // E-1 단계별 오류 분류용
      allowWindowClose = true;
      try {
        autoUpdater.quitAndInstall();
      } catch (err) {
        // 동기 throw 경로: 'error' 이벤트가 안 올 수 있어 phase를 여기서 직접 되돌린다.
        // 이벤트가 먼저 왔다면 이미 'ready'로 바뀌어 있어 이 분기는 건너뛰고 중복 집계도 없다.
        if (getUpdatePhase() === 'installing') handleUpdaterFailure(err);
        recoverInstallAttempt(err);
        throw err;
      }
    })
      .catch(err => { recoverInstallAttempt(err); })   // installAfterLogout(로그아웃) 자체 실패도 흡수
      .finally(() => { if (!installAttemptInFlight) installFlowInFlight = false; });
  }

  function promptInstallUpdate() {
    if (decideUpdatePromptAction({ exitFlowInFlight: isExitFlowBusy() }) === 'ignore') return;
    const flow = state.hasUnsavedDraft
      ? confirmUnsavedDraftExit('저장하지 않은 종합소견 편집 내용이 있습니다. 그래도 업데이트를 설치하시겠습니까?')
      : withExitFlowMutex(() => dialog.showMessageBox(win, {
          type: 'info', buttons: ['나중에', '지금 설치'], defaultId: 1, cancelId: 0,
          title: '업데이트 준비됨', message: '업데이트가 준비되었습니다. 지금 설치하시겠습니까?',
          detail: '설치 시 프로그램이 재시작됩니다.',
        }).then(({ response }) => response === 1), setExitFlowInFlight);

    flow
      .then(shouldInstall => { if (shouldInstall) proceedToInstallUpdate(); /* 아니면 메뉴는 이미 활성 */ })
      .catch(err => { logUpdateEvent(`[updater] prompt failed: ${err?.message || err}`); setInstallUpdateEnabled(updateReady); });
  }

  if (IS_INTRANET_BUILD) {
    // update-downloaded는 한 번만 오는 이벤트다 — 그 순간 종료/새로고침 확인창이 떠 있으면
    // promptInstallUpdate()가 'ignore'로 반환하는데, 준비 상태를 먼저 반영해두지 않으면
    // 다시는 알림이 안 오고 메뉴도 비활성인 채로 남아 다운로드된 업데이트가 영구 유실된다.
    const onUpdateDownloaded = () => {
      updateReady = true;
      setInstallUpdateEnabled(true);
      promptInstallUpdate();
    };
    autoUpdater.on('update-downloaded', onUpdateDownloaded);
    win.once('closed', () => { autoUpdater.removeListener('update-downloaded', onUpdateDownloaded); });

    // 비동기 설치 실패 경로(창 전용). 실패 횟수는 여기서 올리지 않는다 — 모듈 레벨
    // handleUpdaterFailure가 유일한 집계 지점(E-1 이중 집계 방지 원칙 유지).
    const onUpdaterError = (err) => recoverInstallAttempt(err);
    autoUpdater.on('error', onUpdaterError);
    win.once('closed', () => { autoUpdater.removeListener('error', onUpdaterError); });
  }

  win.on('closed', () => { if (state.mainWindow === win) state.mainWindow = null; });

  if (IS_INTRANET_BUILD) {
    if (!INTRANET_URL) {
      dialog.showErrorBox('설정 오류', 'WR_INTRANET_URL 환경변수가 설정되지 않았습니다.');
      app.quit();
      return;
    }

    // Register all navigation guards BEFORE loadURL so no redirect can slip
    // through between the load call and handler registration.

    // Block SPA-level navigation away from the allowed origin.
    state.mainWindow.webContents.on('will-navigate', (event, url) => {
      if (!isAllowedSender(url)) {
        event.preventDefault();
        console.warn('[intranet] blocked navigation to', url);
      }
    });

    // Block HTTP 30x redirects that land on an external origin.
    state.mainWindow.webContents.on('will-redirect', (event, url) => {
      if (!isAllowedSender(url)) {
        event.preventDefault();
        console.warn('[intranet] blocked redirect to', url);
      }
    });

    // Block new windows from opening external origins.
    state.mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (isAllowedSender(url)) return { action: 'allow' };
      console.warn('[intranet] blocked window open for', url);
      return { action: 'deny' };
    });

    state.mainWindow.loadURL(INTRANET_URL);
  } else {
    const isDev = process.env.NODE_ENV === 'development';

    // HF9: 독립형도 인트라넷 빌드처럼 이동·리다이렉트·새 창을 자기 앱으로 제한한다(loadURL/loadFile 전에 등록).
    // 렌더러에는 window.open·target="_blank" 외부 링크가 없으므로 새 창은 전부 거부한다.
    const appDir = appPaths.STANDALONE_APP_DIR;
    const guardNavigation = (label) => (event, url) => {
      if (!isAllowedStandaloneNavigation(url, { isDev, appDir })) {
        event.preventDefault();
        console.warn(`[standalone] blocked ${label}`, url);
      }
    };
    state.mainWindow.webContents.on('will-navigate', guardNavigation('navigation to'));
    state.mainWindow.webContents.on('will-redirect', guardNavigation('redirect to'));
    // 세대 전환 뒤 화면이 설정을 맞추고 다시 불러온 것을 셸이 직접 보고서야 쓰기를 연다(Phase 3 구간 B 8절 — P3-27b)
    attachReloadWatcher(state.mainWindow.webContents, () => state.mainWindow);
    state.mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      console.warn('[standalone] blocked window open for', url);
      return { action: 'deny' };
    });

    if (isDev) {
      state.mainWindow.loadURL('http://localhost:3000');
      state.mainWindow.webContents.openDevTools();
    } else {
      state.mainWindow.loadFile(appPaths.STANDALONE_INDEX_HTML);
    }
  }

  // 메뉴(electron/main/menu.js) — 새로고침·업데이트 설치 항목은 이 창의 흐름(requestSafeReload·promptInstallUpdate)을 부른다.
  const buildAppMenu = createAppMenuBuilder({ requestSafeReload, promptInstallUpdate });

  state.rebuildAppMenu = buildAppMenu;
  win.once('closed', () => { if (state.rebuildAppMenu === buildAppMenu) state.rebuildAppMenu = null; });
  buildAppMenu();
}

module.exports = { createWindow };
