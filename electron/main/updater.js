'use strict';
// electron/main/updater.js — electron-updater 연결(트랙 2, REFACTORING_ROADMAP Phase 3 P3-09)
// 업데이터의 단계·연속 실패 집계·메뉴 라벨은 이 모듈의 변수다 — electron/__tests__/updaterWiring.test.js가 이 파일의 함수 본문을
// 잘라 그 변수 이름으로 실행한다(이름을 바꾸지 않는다). 설치 실행(quitAndInstall)과 그 실패 복구는 창 스코프(창 생성 함수)에 있다.
const fs = require('fs');
const path = require('path');
const { app, net } = require('electron');
const { autoUpdater } = require('electron-updater');
const {
  resolveUpdateChannel, buildUpdateFeedConfig, shouldCheckForUpdates,
  shouldSkipUpdateCheck, decideUpdatePhaseTransition,
} = require('../updateFeed');
const { createDownloadGate } = require('../updateFeedVerify');
const { UPDATE_SIGNING_PUBLIC_KEYS } = require('../updateSigningPublicKey');
const { IS_INTRANET_BUILD, INTRANET_URL } = require('./buildTarget');
const state = require('./state');

// =============================================================================
// electron-updater — 트랙 2. 관리자가 /updates/update-policy.json 스위치를 켠 상태에서만
// 실제로 checkForUpdates()를 부른다(G절) — 대부분의 기능 업데이트는 서버 배포만으로
// 끝나 Electron 셸 업데이트 자체가 드물기 때문에, 평상시엔 이 기계가 아예 잠들어 있어야
// 한다. 아래는 창을 몰라도 되는 모듈 레벨 로직만 — 설치 실행(quitAndInstall)과 그 실패
// 복구는 win.on('close') 가드와 같은 상태(allowWindowClose)를 공유해야 해서
// createWindow() 내부(D-3)에 있다.
// =============================================================================

const WR_UPDATE_CHANNEL = resolveUpdateChannel(process.env.WR_UPDATE_CHANNEL);

// 'idle' | 'checking' | 'downloading' | 'ready' | 'installing'
// 'error' 이벤트 하나에 메타데이터 확인 실패·다운로드 실패·설치 실행 실패가 전부 섞여
// 들어오므로, 어느 단계에서 실패했는지는 이 phase로 구분한다(E-1).
let updatePhase = 'idle';
const PHASE_LABEL = {
  checking:    '업데이트 확인 실패',
  downloading: '업데이트 다운로드 실패',
  installing:  '업데이트 설치 실패',
};

const STABLE_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4시간
let consecutiveFailures = 0;
let checkTimer = null;

const MAX_LOG_BYTES = 256 * 1024;

// 패키지 실행 시 콘솔은 운영자가 볼 수 없으므로 로컬 파일에도 남긴다. download-progress처럼
// 초당 여러 번 발생하는 이벤트는 절대 연결하지 않는다(동기 I/O로 메인 프로세스가 막힘) —
// 상태 전이(checking/available/not-available/downloaded/error)만 기록한다.
function rotateUpdaterLog(logPath) {
  const backup = `${logPath}.1`;
  try { fs.unlinkSync(backup); } catch { /* 백업이 없다 */ } // Windows는 대상이 있으면 rename 실패 — 먼저 지운다
  fs.renameSync(logPath, backup);         // 백업은 1세대만 유지
}

function logUpdateEvent(line) {
  console.log(line);
  const logPath = path.join(app.getPath('userData'), 'updater.log');
  try {
    if (fs.existsSync(logPath) && fs.statSync(logPath).size > MAX_LOG_BYTES) rotateUpdaterLog(logPath);
  } catch {
    // 회전 실패(파일 잠김 등)는 무시 — 아래에서 현재 로그에 계속 기록한다.
  }
  try {
    fs.appendFileSync(logPath, `${new Date().toISOString()} ${line}\n`, 'utf-8');
  } catch {
    // 로깅 실패가 앱 동작을 방해하지 않게 흡수.
  }
}

// update-status(표시 전용)와 install-update(실행)를 분리 — 하나의 라벨에 "실패 상태"와
// "설치 실행"을 겹쳐 쓰면 설치본이 이미 준비된 상태에서 후속 확인이 실패했을 때 의미가 섞인다.
//
// ⚠️ Windows/Linux 네이티브 메뉴는 이미 렌더링된 뒤 MenuItem.label/.visible/.enabled를
// 직접 바꿔도 화면에 반영되지 않는다(macOS의 NSMenu와 달리 "굳어서" 라이브 반영이 안 됨 —
// Electron 공식 문서가 명시하는 플랫폼 차이). 반드시 Menu.setApplicationMenu()를 다시 호출해야
// 실제로 갱신된다. 그래서 상태는 여기 모듈 레벨 변수로 들고, createWindow()가 등록해두는
// rebuildAppMenu()를 매번 호출해 메뉴 전체를 다시 빌드·적용한다.
let updateStatusLabelText = '';
let updateStatusVisible = false;
let installUpdateEnabled = false;
// 메뉴 다시 그리기 함수는 공유 상태(state.rebuildAppMenu) — createWindow()가 등록

function setUpdateMenuStatusLabel(text) {
  updateStatusLabelText = text || '업데이트 상태';
  updateStatusVisible = !!text;
  state.rebuildAppMenu?.();
}
function setInstallUpdateEnabled(enabled) {
  installUpdateEnabled = !!enabled;
  state.rebuildAppMenu?.();
}

// main 프로세스에서 서버로 보내는 유일한 GET 요청 — 기존 netRequest()/audit.js의
// httpPost()는 전부 POST 하드코딩이라 재사용 불가. single-flight finish()로 타임아웃·
// request error·response error의 중복 resolve와 타이머 정리를 한 곳에서 처리한다.
const POLICY_MAX_BYTES = 64 * 1024;

// 정책 파일과 피드 서명 검증(HF8: <channel>.yml·.sig)이 같이 쓴다. 실패(타임아웃·네트워크 오류·200이 아님·크기 초과)는
// null — throw하지 않는다.
function httpGetBuffer(url, maxBytes) {
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const req = net.request({ url, method: 'GET' });
    timer = setTimeout(() => { try { req.abort(); } catch { /* 이미 끝난 요청 */ } finish(null); }, 10000);
    req.on('response', (res) => {
      if (res.statusCode !== 200) { res.resume(); finish(null); return; }
      const chunks = [];
      let received = 0;
      res.on('data', (c) => {
        const buf = Buffer.isBuffer(c) ? c : Buffer.from(c);
        received += buf.length; // 문자열 length가 아니라 실제 바이트 수
        if (received > maxBytes) { try { req.abort(); } catch { /* 이미 끝난 요청 */ } finish(null); return; }
        chunks.push(buf);
      });
      res.on('end', () => finish(Buffer.concat(chunks)));
      res.on('error', () => finish(null));
    });
    req.on('error', () => finish(null));
    req.end();
  });
}

async function fetchUpdatePolicy() {   // 실패 시 null(throw하지 않음) — 정책을 못 읽으면 비활성으로 간주
  const body = await httpGetBuffer(`${INTRANET_URL}/updates/update-policy.json?t=${Date.now()}`, POLICY_MAX_BYTES);
  if (!body) return null;
  try { return JSON.parse(body.toString('utf-8')); } catch { return null; }
}

// updateFeed.js의 decideUpdatePhaseTransition이 돌려준 timerAction을 실제로 실행한다 —
// 타이머를 소유하는 건 main.js뿐이라 이 매핑만 여기 있고, 어떤 전이가 어떤 액션을 내는지는
// 순수 함수(테이블)로 분리돼 있어 mock 없이 단위테스트 가능하다(E-1).
function applyUpdatePhaseTransition(event) {
  const { phase, timerAction } = decideUpdatePhaseTransition(event);
  updatePhase = phase;
  if (timerAction === 'clear') clearTimeout(checkTimer);
  else if (timerAction === 'scheduleStable') scheduleNextCheck(STABLE_INTERVAL_MS);
  return phase;
}

// 실패 집계는 'error' 이벤트 하나에서만 한다 — checkForUpdates()의 Promise도 별도로
// reject하지만 그쪽은 unhandled rejection 방지용 빈 catch만 둔다(이중 집계 방지, E-1).
// label: 단계 라벨(PHASE_LABEL) 대신 보일 문구 — 서명 검증 거부처럼 phase만으론 구분이 안 되는 실패용(HF8).
function handleUpdaterFailure(err, label) {
  const failedPhase = updatePhase;
  consecutiveFailures += 1;
  logUpdateEvent(`[updater] ${failedPhase} failed (${consecutiveFailures}): ${err?.message || err}`);
  setUpdateMenuStatusLabel(`${label || PHASE_LABEL[failedPhase] || '업데이트 처리 실패'} (${consecutiveFailures}회)`);
  if (failedPhase === 'installing') { applyUpdatePhaseTransition('installFail'); return; }
  updatePhase = 'idle';
  scheduleNextCheck(consecutiveFailures === 1 ? 15 * 60 * 1000 : 60 * 60 * 1000); // 15분 → 1시간
}
function clearUpdaterFailureStatus() {
  if (consecutiveFailures > 0) { consecutiveFailures = 0; setUpdateMenuStatusLabel(''); }
}
// 서명 검증을 통과한 순간. 연속 실패 횟수는 지우지 않는다 — 이어지는 다운로드가 실패할 수 있고, 그때도 횟수가 쌓여야
// 15분 → 1시간으로 늘어난다(전체 성공인 update-downloaded에서 지운다). 다만 직전 실패 라벨("서명 검증 실패 (n회)" 등)을
// 그대로 두면 이미 통과한 단계가 계속 실패로 보이므로 진행 중 문구로 바꾼다. 실패 이력이 없으면 라벨을 건드리지 않는다.
function markUpdateVerified() {
  if (consecutiveFailures > 0) setUpdateMenuStatusLabel(`업데이트 다운로드 중 (이전 실패 ${consecutiveFailures}회)`);
}

function scheduleNextCheck(ms) { clearTimeout(checkTimer); checkTimer = setTimeout(runCheck, ms); }

async function runCheck() {
  // 다운로드·설치 대기·설치 중이면 재확인하지 않는다(타이머 수명주기 이중 안전장치).
  if (shouldSkipUpdateCheck(updatePhase)) return;
  try {
    const policy = await fetchUpdatePolicy();
    if (!shouldCheckForUpdates({ policy, channel: WR_UPDATE_CHANNEL })) {
      scheduleNextCheck(STABLE_INTERVAL_MS); // 정책만 주기적으로 다시 확인, autoUpdater는 안 건드림
      return;
    }
    autoUpdater.checkForUpdates().catch(() => {}); // unhandled rejection 방지용(집계는 'error'에서만)
  } catch (err) {
    // fetchUpdatePolicy는 설계상 reject하지 않지만, net.request()/req.end()가 동기 throw할
    // 여지가 있어 타이머에서 호출된 runCheck가 unhandled rejection을 만들지 않도록 최종 방어.
    logUpdateEvent(`[updater] policy check failed: ${err?.message || err}`);
    scheduleNextCheck(STABLE_INTERVAL_MS);
  }
}

// netSession 프록시 설정을 기다린 뒤에야 첫 checkForUpdates()가 나가도록 순서를 보장한다.
// 이전 버전은 setProxy()를 fire-and-forget으로 시작만 하고 곧바로 runCheck()를 불러,
// 정책 조회가 빨리 끝나면(특히 캐시된 DNS 등) updater의 latest.yml 요청이 프록시 설정
// 완료보다 먼저 나갈 수 있었다 — PAC 환경에서 간헐적인 첫 확인 실패로 나타나는 레이스였다.
async function initAutoUpdater() {
  const feed = buildUpdateFeedConfig({ isIntranetBuild: IS_INTRANET_BUILD, intranetUrl: INTRANET_URL, channel: WR_UPDATE_CHANNEL });
  if (!feed) return;

  autoUpdater.autoInstallOnAppQuit = false; // 이 커스텀 흐름(D-3)이 유일한 설치 경로
  // HF8: 자동 다운로드를 끈다. update-available 직후 곧바로 내려받으면 피드(<channel>.yml)가 진짜인지 확인할 틈이 없다.
  // 아래 downloadGate가 서명·info 검증을 통과시킨 뒤에만 downloadUpdate()를 부른다 — 이 파일에서 downloadUpdate()를
  // 부르는 곳은 거기 하나뿐이어야 한다(electron/__tests__/updaterWiring.test.js가 지킨다).
  autoUpdater.autoDownload = false;
  autoUpdater.setFeedURL(feed);
  const downloadGate = createDownloadGate({
    feedBaseUrl: feed.url,
    channel: WR_UPDATE_CHANNEL,
    publicKeys: UPDATE_SIGNING_PUBLIC_KEYS,
    // electron-updater가 yml 요청에 붙이는 ?noCache= 와 같은 취지의 캐시 버스터.
    fetchBuffer: (url, maxBytes) => httpGetBuffer(`${url}?t=${Date.now()}`, maxBytes),
    download: () => { autoUpdater.downloadUpdate().catch(() => {}); }, // 다운로드 실패 집계는 'error' 이벤트 한 곳(원칙 유지)
    onRejected: (err) => handleUpdaterFailure(err, '업데이트 서명 검증 실패'),
    // 통과해도 연속 실패 횟수는 지우지 않고 라벨만 진행 중 문구로 바꾼다(markUpdateVerified). 횟수 초기화는 update-downloaded에서.
    onVerified: markUpdateVerified,
  });

  // TODO(update-CA-trust): 내부 CA HTTPS 신뢰 확인 실패 시(docs/INTRANET_DEPLOYMENT.md CA절
  // 참고) 여기서 전용 session에 setCertificateVerifyProc을 끼워넣는다. 실측 전 미리 구현 안 함.

  autoUpdater.on('checking-for-update', () => {
    applyUpdatePhaseTransition('checking');
    logUpdateEvent('[updater] checking-for-update');
  });
  autoUpdater.on('update-available', (info) => {
    applyUpdatePhaseTransition('available');
    // 실패 횟수를 여기서 지우지 않는다 — update-available은 "서명 검증을 통과했다"는 뜻도, 다운로드가 끝났다는 뜻도 아니다.
    logUpdateEvent(`[updater] update-available: ${info?.version ?? 'unknown'}`);
    downloadGate(info).catch((err) => handleUpdaterFailure(err)); // 서명 검증 통과 시에만 다운로드가 시작된다(HF8)
  });
  autoUpdater.on('update-not-available', () => {
    applyUpdatePhaseTransition('notAvailable'); // 정상 주기 재예약은 여기서만(전이 테이블의 scheduleStable)
    clearUpdaterFailureStatus();
    logUpdateEvent('[updater] update-not-available');
  });
  autoUpdater.on('update-downloaded', (info) => {
    applyUpdatePhaseTransition('downloaded'); // 준비 완료 후에도 재확인 불필요 — 설치는 메뉴/프롬프트로
    clearUpdaterFailureStatus(); // 확인 → 서명 검증 → 다운로드까지 전체가 성공한 시점 — 연속 실패 횟수와 라벨을 여기서 지운다
    logUpdateEvent(`[updater] update-downloaded: ${info?.version ?? 'unknown'}`);
  });
  autoUpdater.on('error', (err) => handleUpdaterFailure(err)); // 유일한 집계·로깅 지점(창 스코프 리스너는 별도 관심사, D-3)

  // updater 전용 세션에도 PAC 우회를 적용 — 안 하면 정책 조회(기본 세션)는 성공하는데
  // latest.yml/설치본 다운로드(updater 세션)만 원인 파악이 어렵게 실패한다(G-3-b).
  // 반드시 runCheck() "전에" 완료돼야 한다(위 레이스 설명 참고).
  try {
    if (autoUpdater.netSession) await autoUpdater.netSession.setProxy({ mode: 'direct' });
  } catch (e) {
    logUpdateEvent(`[updater] netSession proxy setup failed: ${e?.message || e}`);
    // 실패해도 계속 진행 — PAC 없는 환경에선 무해하고, 있으면 다운로드 실패로 드러나 수동 설치로 유도.
  }

  await runCheck();
}

/** 창 스코프 설치 흐름이 지금 단계를 읽는다(설치 실행이 동기 실패했을 때 'installing'인지). */
function getUpdatePhase() { return updatePhase; }
/** 메뉴의 업데이트 상태·설치 항목. */
function getUpdateMenuState() { return { updateStatusLabelText, updateStatusVisible, installUpdateEnabled }; }

module.exports = {
  initAutoUpdater,
  applyUpdatePhaseTransition,
  handleUpdaterFailure,
  logUpdateEvent,
  setInstallUpdateEnabled,
  getUpdatePhase,
  getUpdateMenuState,
};
