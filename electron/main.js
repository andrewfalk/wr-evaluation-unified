const { app, BrowserWindow, Menu, ipcMain, dialog, net, session } = require('electron');
const os = require('os');
const audit = require('./audit');
const { getDataPaths } = require('./paths');
const { readMigrationSnapshot } = require('./migrationDataReader');
const { evaluateMigrationGate } = require('./migrationGate');
const { decideExitAction, decideUpdatePromptAction, withExitFlowMutex, installAfterLogout } = require('./exitFlow');
const { autoUpdater } = require('electron-updater');
const {
  AiHttpError,
  parseAnalyzeEnvelope,
  buildClaudeCall,
  buildGeminiCall,
  extractAiText,
  describeAiFailure,
  postJsonViaNet,
} = require('./aiRequest');
const { isAllowedStandaloneNavigation } = require('./navigationGuard');
const { isPermissionAllowed } = require('./permissionPolicy');
const { IS_INTRANET_BUILD, INTRANET_URL, ALLOWED_ORIGIN, isAllowedSender } = require('./main/buildTarget');
const state = require('./main/state');
const appPaths = require('./main/appPaths');
const { createIpc } = require('./main/ipc');
const { registerLegacyImportIpc } = require('./main/ipc/legacyImport');
const { registerFsIpc } = require('./main/ipc/fs');
const { registerEmrIpc } = require('./main/ipc/emr');
const {
  initAutoUpdater, applyUpdatePhaseTransition, handleUpdaterFailure, logUpdateEvent, setInstallUpdateEnabled,
  getUpdatePhase, getUpdateMenuState,
} = require('./main/updater');

// 빌드 타깃·인트라넷 주소·허용 origin은 electron/main/buildTarget.js, 묶음 사이의 공유 상태는 electron/main/state.js,
// 셸이 쓰는 파일 경로는 electron/main/appPaths.js(REFACTORING_ROADMAP Phase 3 P3-05).

// IPC 등록 관문(HF3) — electron/main/ipc/index.js
const ipc = createIpc();

// ---------------------------------------------------------------------------
// In-memory access token — set by the renderer via 'set-access-token' IPC.
// Used by the audit module for device registration and audit signing.
// ---------------------------------------------------------------------------
ipc.on('set-access-token', (event, token) => {
  // emr-* 핸들러와 동일한 origin 게이트 — 허용 외 origin의 토큰 주입 차단
  if (!isAllowedSender(event.senderFrame?.url ?? event.sender.getURL())) return;
  state.accessToken = token || null;
  if (IS_INTRANET_BUILD && state.accessToken) {
    audit.tryRegister().catch(e => console.error('[audit] register on token set:', e.message));
  }
});

// ---------------------------------------------------------------------------
// 미저장 종합소견 편집 draft 여부 — 렌더러가 dirty 상태가 바뀔 때마다 갱신한다.
// PHI(환자 식별 정보) 없이 boolean만 주고받는다 — 어떤 환자인지는 main이 알 필요가 없다.
// 창 닫기/새로고침 가드(win.on('close'), requestSafeReload)가 이 값을 참조한다.
// ---------------------------------------------------------------------------
ipc.on('set-has-unsaved-draft', (event, hasUnsavedDraft) => {
  if (!isAllowedSender(event.senderFrame?.url ?? event.sender.getURL())) return;
  state.hasUnsavedDraft = !!hasUnsavedDraft;
});

// ---------------------------------------------------------------------------
// PR2 §3 — 통계분석 워크벤치 가용성. main은 서버 설정을 모르므로 renderer가 매번 알려주고,
// 메뉴는 rebuildAppMenu()로 다시 그려야 반영된다(윈도우/리눅스는 메뉴 속성 라이브 갱신이 안 됨,
// 위 주석 참고). 기본은 숨김 — 가용성이 확인되기 전까지 메뉴에 노출하지 않는다.
// ---------------------------------------------------------------------------
ipc.on('set-stats-available', (event, available) => {
  if (!isAllowedSender(event.senderFrame?.url ?? event.sender.getURL())) return;
  const next = !!available;
  if (next === state.statsAvailable) return;
  state.statsAvailable = next;
  state.rebuildAppMenu?.();
});

// electron-updater(트랙 2) — electron/main/updater.js. 설치 실행과 그 실패 복구는 아래 창 생성 함수 안(창 스코프).


// Windows 7/8 호환성 (Electron 22 — 마지막 Win7 지원 버전)
if (process.platform === 'win32') {
  const ver = os.release();
  if (ver.startsWith('6.1') || ver.startsWith('6.2') || ver.startsWith('6.3')) {
    // Windows 7(6.1), 8(6.2), 8.1(6.3) — sandbox 비활성화 필수
    app.commandLine.appendSwitch('no-sandbox');
    app.commandLine.appendSwitch('disable-gpu');
    app.commandLine.appendSwitch('disable-gpu-compositing');
  }
}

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

  // 함수로 두는 이유: 트랙 2 update-status/install-update 항목의 label/visible/enabled가
  // 런타임에 바뀌는데, Windows/Linux 네이티브 메뉴는 이미 세팅된 후 속성만 바꿔서는 화면에
  // 반영되지 않는다 — 매번 템플릿을 다시 만들어 Menu.setApplicationMenu()를 재호출해야 한다
  // (main.js 상단 setUpdateMenuStatusLabel/setInstallUpdateEnabled 주석 참고).
  function buildAppMenu() {
    const { updateStatusLabelText, updateStatusVisible, installUpdateEnabled } = getUpdateMenuState();
    const menuTemplate = [
      {
        label: '파일',
        submenu: [
          { label: '새로 만들기', accelerator: 'CmdOrCtrl+N', click: () => state.mainWindow.webContents.send('menu-new') },
          { type: 'separator' },
          { label: '종료', accelerator: 'CmdOrCtrl+Q', click: () => state.mainWindow?.close() }
        ]
      },
      {
        label: '평가',
        submenu: [
          { label: '무릎 (슬관절) 평가', click: () => state.mainWindow.webContents.send('goto-module', 'knee') },
          { label: '척추 (요추) 평가', click: () => state.mainWindow.webContents.send('goto-module', 'spine') },
          { type: 'separator' },
          {
            label: '통계분석 워크벤치',
            enabled: state.statsAvailable,
            click: () => state.mainWindow.webContents.send('open-statistics'),
          },
        ]
      },
      {
        label: '편집',
        submenu: [
          { label: '실행 취소', accelerator: 'CmdOrCtrl+Z', role: 'undo' },
          { label: '다시 실행', accelerator: 'CmdOrCtrl+Y', role: 'redo' },
          { type: 'separator' },
          { label: '잘라내기', accelerator: 'CmdOrCtrl+X', role: 'cut' },
          { label: '복사', accelerator: 'CmdOrCtrl+C', role: 'copy' },
          { label: '붙여넣기', accelerator: 'CmdOrCtrl+V', role: 'paste' }
        ]
      },
      {
        label: '보기',
        submenu: [
          { label: '새로고침', accelerator: 'CmdOrCtrl+R', click: () => requestSafeReload() },
          { label: '전체 화면', accelerator: 'F11', click: () => state.mainWindow.setFullScreen(!state.mainWindow.isFullScreen()) },
          { type: 'separator' },
          { label: '확대', accelerator: 'CmdOrCtrl+Plus', click: () => state.mainWindow.webContents.setZoomLevel(state.mainWindow.webContents.getZoomLevel() + 0.5) },
          { label: '축소', accelerator: 'CmdOrCtrl+-', click: () => state.mainWindow.webContents.setZoomLevel(state.mainWindow.webContents.getZoomLevel() - 0.5) },
          { label: '기본 크기', accelerator: 'CmdOrCtrl+0', click: () => state.mainWindow.webContents.setZoomLevel(0) }
        ]
      },
      {
        label: '도움말',
        submenu: [
          // 트랙 2 — update-status(표시 전용, 실패 시에만 노출)와 install-update(실행,
          // update-downloaded 시점에 활성화)를 분리(main.js 상단 setUpdateMenuStatusLabel 참고).
          ...(IS_INTRANET_BUILD ? [
            { id: 'update-status', label: updateStatusLabelText || '업데이트 상태', enabled: false, visible: updateStatusVisible },
            { id: 'install-update', label: '업데이트 설치 (재시작)', enabled: installUpdateEnabled, click: () => promptInstallUpdate() },
            { type: 'separator' },
          ] : []),
          { label: '버전 정보', click: () => {
            dialog.showMessageBox(state.mainWindow, {
              type: 'info',
              title: '버전 정보',
              message: '근골격계 질환 업무관련성 평가 및 특별진찰 소견서 작성 도우미',
              detail: `버전: ${app.getVersion()}\n\n직업환경의학 전문의를 위한 통합 평가 도구\n(무릎/척추 평가 지원)`
            });
          }}
        ]
      }
    ];

    Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));
  }

  state.rebuildAppMenu = buildAppMenu;
  win.once('closed', () => { if (state.rebuildAppMenu === buildAppMenu) state.rebuildAppMenu = null; });
  buildAppMenu();
}

// 이번 변경(Electron 로그인 = 세션 쿠키) 이전에 발급된 영구 wr_refresh 쿠키를 정리한다.
// session === false(만료시각이 있는 영구 쿠키)일 때만 제거한다 — 이미 session === true
// (세션 쿠키)인 경우는 건드리지 않는다. 다른 실행 중인 인스턴스의 정상 세션이거나
// 이미 새 정책으로 로그인된 세션일 수 있기 때문이다.
async function clearLegacyPersistentRefreshCookie() {
  if (!IS_INTRANET_BUILD || !INTRANET_URL) return;
  try {
    const cookies = await session.defaultSession.cookies.get({ url: INTRANET_URL, name: 'wr_refresh' });
    if (cookies.some(c => c.session === false)) {
      await session.defaultSession.cookies.remove(INTRANET_URL, 'wr_refresh');
    }
  } catch (e) {
    console.warn('[auth] legacy wr_refresh cookie cleanup failed:', e instanceof Error ? e.message : String(e));
  }
}

app.whenReady().then(async () => {
  // ─ Intranet proxy bypass ────────────────────────────────────────────────
  // 일부 병원은 PAC(Proxy Auto-Config)를 강제 적용해 인트라넷 도메인까지
  // 외부 프록시로 보낸다(ERR_PROXY_CONNECTION_FAILED).
  //
  // 이전 시도: mode='system' + proxyBypassRules. Chromium이 system PAC를
  // 우선 평가하면서 bypassRules를 무시하는 케이스가 있어 PAC 환경에서 실패.
  //
  // 현재 방식: mode='direct'로 PAC를 완전히 우회한다. 인트라넷 빌드는 오직
  // 인트라넷 서버에만 접속하므로(will-navigate + setWindowOpenHandler에서
  // 외부 origin 차단) PAC를 거칠 필요가 없다. 시스템 PAC는 다른 앱에는
  // 그대로 적용되므로 영향 없음.
  if (IS_INTRANET_BUILD && INTRANET_URL) {
    try {
      await session.defaultSession.setProxy({ mode: 'direct' });
      console.log('[proxy] mode=direct (intranet build bypasses system PAC)');
    } catch (e) {
      console.error('[proxy] setProxy failed:', e.message);
    }
  }

  // HF9: 세션 권한은 기본이 "전부 허용"이다 — 앱이 쓰는 것(permissionPolicy.js)만 허용하고 나머지는 거부.
  // 창을 만들기 전에 걸어야 첫 페이지의 권한 요청부터 적용된다.
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(isPermissionAllowed(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => isPermissionAllowed(permission));

  await clearLegacyPersistentRefreshCookie();
  createWindow();

  if (IS_INTRANET_BUILD) {
    await audit.initAudit({
      getAccessToken: () => state.accessToken,
      apiBaseUrl: INTRANET_URL,
    }).catch(e => console.error('[audit] initAudit error:', e.message));

    // 5-minute queue flush interval
    setInterval(() => {
      audit.flushQueue().catch(e => console.error('[audit] flush interval:', e.message));
    }, 5 * 60 * 1000);

    // app.isPackaged 가드 — electron-updater는 언패키지 실행(electron:dev:intranet)에서
    // 부르면 throw한다. dev-app-update.yml/forceDevUpdateConfig는 의도적으로 도입하지 않음.
    // await — initAutoUpdater 내부에서 netSession 프록시 설정이 첫 checkForUpdates()보다
    // 먼저 끝나야 하므로(레이스 방지), 호출부도 완료를 기다린다.
    if (app.isPackaged) await initAutoUpdater();
  }
});

// IPC: 앱 버전 (preload에서 동기 호출)
ipc.on('get-app-version', (event) => {
  event.returnValue = app.getVersion();
});

// IPC: native alert/confirm
ipc.handle('show-alert', async (_event, message) => {
  if (state.mainWindow && !state.mainWindow.isDestroyed()) {
    await dialog.showMessageBox(state.mainWindow, {
      type: 'info', title: '알림', message: String(message), buttons: ['확인']
    });
  }
});

ipc.handle('show-confirm', async (_event, message) => {
  if (state.mainWindow && !state.mainWindow.isDestroyed()) {
    const { response } = await dialog.showMessageBox(state.mainWindow, {
      type: 'question', title: '확인', message: String(message),
      buttons: ['확인', '취소'], defaultId: 0, cancelId: 1
    });
    return response === 0;
  }
  return false;
});

// IPC: AI 분석 (Electron에서 직접 API 호출 — Claude / Gemini 분기)
// 렌더러는 { input, model?, apiKey }만 보낸다. 프롬프트·시스템 프롬프트는 aiRequest.js가 @wr/contracts 빌더로 조립하고,
// 모델명은 허용 목록으로 검증한다. 업스트림 오류 메시지·본문은 렌더러로 돌려주지 않는다(상태 코드로만 안내).
ipc.handle('analyze-ai', async (_event, envelope) => {
  const parsed = parseAnalyzeEnvelope(envelope);
  if (!parsed.ok) return { error: { message: parsed.message } };

  try {
    const call = parsed.provider === 'gemini' ? buildGeminiCall(parsed) : buildClaudeCall(parsed);
    const data = await postJsonViaNet(net, call);
    const text = extractAiText(parsed.provider, data);
    if (!text) throw new AiHttpError('shape');
    return { text };
  } catch (error) {
    // 업스트림 메시지는 기록하지 않는다(프롬프트·환자 요약이 섞일 수 있다).
    console.error('[ai] standalone upstream failure', { provider: parsed.provider, kind: error?.kind, status: error?.status });
    return { error: { message: describeAiFailure(error) } };
  }
});

// IPC: 구형 무릎 프로그램 저장 데이터 읽기 — electron/main/ipc/legacyImport.js
registerLegacyImportIpc(ipc);

// ======================================================
// 파일 기반 저장소(독립형 fs-* 16채널) — electron/main/ipc/fs.js · electron/main/fs/jsonStore.js
// ======================================================
registerFsIpc(ipc);
const { dataDir } = getDataPaths(app); // 인트라넷 이관 리더(migration-load-local-data)가 읽는 폴더

// 인트라넷 마이그레이션 전용 — 로컬 데이터를 읽기 전용으로 노출.
// fs-* 핸들러와 별도. 4단계 게이트(빌드 타깃 / origin / 토큰 / 사용자 확인) 통과 시에만
// 디스크 읽기. patients/는 index.json 기준만 — fs-save-all-patients가 stale 파일을
// 정리하지 않아 ghost 부활 위험이 있음. saved/, autosave.json은 사용자 명시 데이터.
ipc.handle('migration-load-local-data', async (event) => {
  const empty = { savedItems: [], indexedPatients: [], autoSave: null, customPresets: [] };

  const gate = evaluateMigrationGate({
    isIntranet: IS_INTRANET_BUILD,
    senderUrl: event.sender.getURL(),
    allowedOrigin: ALLOWED_ORIGIN,
    accessToken: state.accessToken,
  });
  if (!gate.allowed) {
    return { ...empty, denied: true, reason: gate.reason };
  }

  const win = BrowserWindow.fromWebContents(event.sender);
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    buttons: ['취소', '계속'],
    defaultId: 0,
    cancelId: 0,
    title: '로컬 데이터 마이그레이션',
    message: '이 PC의 로컬 환자 데이터를 서버 이전 목적으로 읽습니다.',
    detail: '계속하시면 저장된 환자 데이터가 메모리로 로드된 후 서버에 업로드됩니다.',
  });
  if (response !== 1) {
    return { ...empty, denied: true, reason: 'user_canceled' };
  }

  try {
    return await readMigrationSnapshot(dataDir);
  } catch (err) {
    return { ...empty, error: String(err && err.message ? err.message : err) };
  }
});

// EMR 3채널(EmrHelper.exe) — electron/main/ipc/emr.js · electron/main/emr/{helperRunner,gate}.js
registerEmrIpc(ipc);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (state.mainWindow === null) createWindow();
});
