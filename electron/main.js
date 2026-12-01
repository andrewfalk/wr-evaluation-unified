const { app, BrowserWindow, dialog, net, session } = require('electron');
const os = require('os');
const audit = require('./audit');
const { getDataPaths } = require('./paths');
const { readMigrationSnapshot } = require('./migrationDataReader');
const { evaluateMigrationGate } = require('./migrationGate');
const {
  AiHttpError,
  parseAnalyzeEnvelope,
  buildClaudeCall,
  buildGeminiCall,
  extractAiText,
  describeAiFailure,
  postJsonViaNet,
} = require('./aiRequest');
const { isPermissionAllowed } = require('./permissionPolicy');
const { IS_INTRANET_BUILD, INTRANET_URL, ALLOWED_ORIGIN, isAllowedSender } = require('./main/buildTarget');
const state = require('./main/state');
const { createIpc } = require('./main/ipc');
const { registerLegacyImportIpc } = require('./main/ipc/legacyImport');
const { registerFsIpc } = require('./main/ipc/fs');
const { registerEmrIpc } = require('./main/ipc/emr');
const { initAutoUpdater } = require('./main/updater');
const { createWindow } = require('./main/windows');
const { registerLifecycle } = require('./main/lifecycle');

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

// 창이 모두 닫힘·다시 활성화 — electron/main/lifecycle.js
registerLifecycle();
