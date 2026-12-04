// electron/main.js — 메인 프로세스 시작부(REFACTORING_ROADMAP Phase 3: 나머지는 electron/main/**)
//   electron/main/buildTarget.js   빌드 타깃 · 인트라넷 주소 · 허용 origin
//   electron/main/state.js         묶음 사이의 공유 상태(창 · 액세스 토큰 · 미저장 초안 · 통계 메뉴 · 메뉴 다시 그리기)
//   electron/main/appPaths.js      셸이 쓰는 파일 경로(기준 폴더 electron/ 한 곳)
//   electron/main/ipc/*.js         IPC 등록 관문(index.js)과 묶음별 채널
//   electron/main/windows.js · menu.js · lifecycle.js · updater.js   창(종료·설치 흐름) · 메뉴 · 수명주기 · 자동 업데이트
const { app, dialog, session, safeStorage, BrowserWindow } = require('electron');
const os = require('os');
const audit = require('./audit');
const { isPermissionAllowed } = require('./permissionPolicy');
const { IS_INTRANET_BUILD, INTRANET_URL, BUILD_TARGET_ERROR } = require('./main/buildTarget');
const state = require('./main/state');
const { registerIpc } = require('./main/ipc');
const { initAutoUpdater } = require('./main/updater');
const { createWindow } = require('./main/windows');
const { registerLifecycle, acquireSingleInstance } = require('./main/lifecycle');
const { prepareStandaloneStore, startStoreMaintenance } = require('./main/fs/storeRuntime');

// 단일 실행(패키지된 앱 — electron/main/lifecycle.js): 이미 실행 중인 앱이 있으면 이 프로세스는 기존 창을 앞으로 가져오게 하고 끝난다.
if (BUILD_TARGET_ERROR) {
  // 패키지된 설치본에 빌드 종류 정보가 없다(P3-14) — 독립형으로 넘어가지 않고 끝낸다.
  dialog.showErrorBox('설치 파일 오류', '이 설치본에는 빌드 종류 정보가 없어 실행할 수 없습니다. 관리자에게 문의하세요.');
  app.exit(1);
} else if (acquireSingleInstance()) {
  startMainProcess();
}

function startMainProcess() {
  // IPC — 타깃에 맞는 묶음만 등록한다(관문·채널 → 타깃 표: electron/main/ipc/index.js · electron/ipcGuard.js)
  registerIpc({ target: IS_INTRANET_BUILD ? 'intranet' : 'standalone' });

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

    // 독립형 저장소 준비 — 창을 만들기 전(구간 B 계획 3절 · F5 자리). 준비가 실패해도 창은 띄우고 잠김으로 연다(storeRuntime)
    const storeGuide = IS_INTRANET_BUILD ? null : await prepareStandaloneStore({ app, safeStorage, BrowserWindow });

    await clearLegacyPersistentRefreshCookie();
    createWindow();
    storeGuide?.closeGuide(); // 이전·열쇠 대기 안내 창은 메인 창을 만든 뒤에 닫는다(F22 — 창이 하나도 없는 순간을 만들지 않는다)
    if (!IS_INTRANET_BUILD) startStoreMaintenance({ getMainWindow: () => state.mainWindow }); // 주기 작업(6절 — 직후 1회 + 6시간)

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

  // 창이 모두 닫힘·다시 활성화 — electron/main/lifecycle.js
  registerLifecycle();
}
