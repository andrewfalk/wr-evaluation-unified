// electron/main.js — 메인 프로세스 시작부(REFACTORING_ROADMAP Phase 3: 나머지는 electron/main/**)
//   electron/main/buildTarget.js   빌드 타깃 · 인트라넷 주소 · 허용 origin
//   electron/main/state.js         묶음 사이의 공유 상태(창 · 액세스 토큰 · 미저장 초안 · 통계 메뉴 · 메뉴 다시 그리기)
//   electron/main/appPaths.js      셸이 쓰는 파일 경로(기준 폴더 electron/ 한 곳)
//   electron/main/ipc/*.js         IPC 등록 관문(index.js)과 묶음별 채널
//   electron/main/windows.js · menu.js · lifecycle.js · updater.js   창(종료·설치 흐름) · 메뉴 · 수명주기 · 자동 업데이트
const { app, session } = require('electron');
const os = require('os');
const audit = require('./audit');
const { isPermissionAllowed } = require('./permissionPolicy');
const { IS_INTRANET_BUILD, INTRANET_URL } = require('./main/buildTarget');
const state = require('./main/state');
const { createIpc } = require('./main/ipc');
const { registerSessionIpc } = require('./main/ipc/session');
const { registerUiIpc } = require('./main/ipc/ui');
const { registerAiIpc } = require('./main/ipc/ai');
const { registerLegacyImportIpc } = require('./main/ipc/legacyImport');
const { registerFsIpc } = require('./main/ipc/fs');
const { registerMigrationIpc } = require('./main/ipc/migration');
const { registerEmrIpc } = require('./main/ipc/emr');
const { initAutoUpdater } = require('./main/updater');
const { createWindow } = require('./main/windows');
const { registerLifecycle } = require('./main/lifecycle');

// IPC 등록 관문(HF3) — electron/main/ipc/index.js
const ipc = createIpc();

// 세션 상태(액세스 토큰 · 미저장 초안) — electron/main/ipc/session.js
registerSessionIpc(ipc);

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

// 화면 보조(통계 메뉴 가용성 · 앱 버전 · 알림/확인 창) — electron/main/ipc/ui.js
registerUiIpc(ipc);

// 독립형 AI 분석 — electron/main/ipc/ai.js
registerAiIpc(ipc);

// IPC: 구형 무릎 프로그램 저장 데이터 읽기 — electron/main/ipc/legacyImport.js
registerLegacyImportIpc(ipc);

// ======================================================
// 파일 기반 저장소(독립형 fs-* 16채널) — electron/main/ipc/fs.js · electron/main/fs/jsonStore.js
// ======================================================
registerFsIpc(ipc);

// 인트라넷 이관용 로컬 데이터 읽기 — electron/main/ipc/migration.js
registerMigrationIpc(ipc);

// EMR 3채널(EmrHelper.exe) — electron/main/ipc/emr.js · electron/main/emr/{helperRunner,gate}.js
registerEmrIpc(ipc);

// 창이 모두 닫힘·다시 활성화 — electron/main/lifecycle.js
registerLifecycle();
