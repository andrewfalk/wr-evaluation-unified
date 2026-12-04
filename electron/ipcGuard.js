'use strict';
// electron/ipcGuard.js — HF3(M4) · REFACTORING_ROADMAP Phase 3 E2(P3-12)
// IPC 채널 등록의 단일 관문. electron에 의존하지 않는 순수 모듈이라 vitest에서 가짜 ipcMain으로 테스트한다.
//
// 하는 일 두 가지:
//  1) 채널 → 타깃 표(CHANNEL_TARGETS)에 따라, 다른 타깃 전용 채널은 "등록하지 않는다". 독립형 전용(fs-*·AI 직접 호출·
//     구형 데이터 임포트)은 인트라넷 빌드에서, 인트라넷 전용(토큰·미저장 초안·이관 읽기)은 독립형 빌드에서 등록하지 않는다.
//     preload가 노출하지 않는 채널이라도 main에 핸들러가 있으면 렌더러가 침해됐을 때 raw ipcRenderer로 호출할 수 있다.
//  2) 모든 핸들러를 sender 검증으로 감싼다. 허용되지 않은 sender(다른 origin의 페이지·iframe·자식 창)의 호출은
//     핸들러 본문에 닿지 못한다.

/** 채널 → 'common' | 'standalone' | 'intranet'. 표에 없는 채널은 공통으로 본다(표와 실제 등록이 같은지는 시험이 지킨다). */
const CHANNEL_TARGETS = Object.freeze({
  // 공통 — 두 preload가 모두 부른다
  'get-app-version': 'common',
  'show-alert': 'common',
  'show-confirm': 'common',
  'set-stats-available': 'common',
  'emr-inject': 'common',
  'emr-extract-record': 'common',
  'emr-extract-consultation': 'common',
  // 독립형 전용
  'analyze-ai': 'standalone',
  'load-legacy-data': 'standalone',
  'fs-load-all-patients': 'standalone',
  'fs-load-patient': 'standalone',
  'fs-save-patient': 'standalone',
  'fs-delete-patient': 'standalone',
  'fs-save-all-patients': 'standalone',
  'fs-load-items': 'standalone',
  'fs-save-item': 'standalone',
  'fs-delete-item': 'standalone',
  'fs-save-autosave': 'standalone',
  'fs-load-autosave': 'standalone',
  'fs-clear-autosave': 'standalone',
  'fs-save-settings': 'standalone',
  'fs-load-settings': 'standalone',
  'fs-load-custom-presets': 'standalone',
  'fs-save-custom-presets': 'standalone',
  'fs-migrate': 'standalone',
  // 독립형 저장소 상태(REFACTORING_ROADMAP Phase 3 P3-24a)
  'store-status': 'standalone',
  'store-rescan': 'standalone',
  'store-resolve': 'standalone',
  'store-delete-archive': 'standalone',
  'store-save-named': 'standalone',
  'store-migration-snapshot': 'standalone',
  'store-settings-resynced': 'standalone',
  // 독립형 AI API 키 저장소(REFACTORING_ROADMAP Phase 3 P3-25a — fs-로 시작하지 않는 이름)
  'ai-key-status': 'standalone',
  'ai-key-set': 'standalone',
  'ai-key-clear': 'standalone',
  'ai-key-adopt-legacy': 'standalone',
  'ai-key-reset': 'standalone',
  // 독립형 백업(REFACTORING_ROADMAP Phase 3 P3-27b)
  'backup-export': 'standalone',
  'backup-prompt-dismiss': 'standalone',
  'backup-import-prepare': 'standalone',
  'backup-import-apply': 'standalone',
  'backup-import-discard': 'standalone',
  'backup-revert': 'standalone',
  'backup-generations': 'standalone',
  'backup-generation-discard': 'standalone',
  'backup-recover-item': 'standalone',
  'backup-previous-discard': 'standalone',
  // 인트라넷 전용
  'set-access-token': 'intranet',
  'set-has-unsaved-draft': 'intranet',
  'migration-load-local-data': 'intranet',
  // 인트라넷 전용 · 창별 등록 — 이 관문을 거치지 않는다. 창(electron/main/windows.js)이 렌더러 로그아웃을 기다리는 동안만
  // ipcMain에 붙였다 떼고, 리스너가 그 창의 webContents에서 온 것인지 직접 확인한다.
  'quit-logout-done': 'intranet',
});

const channelsFor = (target) => new Set(Object.keys(CHANNEL_TARGETS).filter((c) => CHANNEL_TARGETS[c] === target));
const STANDALONE_ONLY_CHANNELS = channelsFor('standalone');
const INTRANET_ONLY_CHANNELS = channelsFor('intranet');

/**
 * @param {object}   deps
 * @param {object}   deps.ipcMain          electron ipcMain(또는 같은 모양의 가짜)
 * @param {boolean}  deps.isIntranetBuild  인트라넷 빌드 여부(electron/main/buildTarget.js의 IS_INTRANET_BUILD)
 * @param {function} deps.isAllowedSender  (url) => boolean — 인트라넷 origin 게이트
 * @param {function} deps.getMainWindow    () => BrowserWindow | null — 독립형의 신뢰 창
 */
function createIpcRegistrar({ ipcMain, isIntranetBuild, isAllowedSender, getMainWindow }) {
  // 인트라넷: 허용 origin의 페이지만. 독립형: 페이지가 file://(origin 'null')이라 origin 비교가 안 되므로
  // "내 메인 창의 최상위 프레임"인지 신원으로 판정한다(iframe·자식 창·다른 webContents 거부).
  function isTrusted(event) {
    if (isIntranetBuild) return isAllowedSender(event.senderFrame?.url ?? event.sender?.getURL?.());
    const win = getMainWindow();
    if (!win || win.isDestroyed?.()) return false;
    const wc = win.webContents;
    return event.sender === wc && (!event.senderFrame || event.senderFrame === wc.mainFrame);
  }

  const buildTarget = isIntranetBuild ? 'intranet' : 'standalone';
  const skipped = (channel) => {
    const target = CHANNEL_TARGETS[channel] ?? 'common';
    return target !== 'common' && target !== buildTarget;
  };
  const reject = (channel) => console.warn('[ipc] rejected untrusted sender:', channel);

  return {
    handle(channel, fn) {
      if (skipped(channel)) return;
      ipcMain.handle(channel, (event, ...args) => {
        if (!isTrusted(event)) {
          reject(channel);
          throw new Error('IPC sender not allowed');
        }
        return fn(event, ...args);
      });
    },
    on(channel, fn) {
      if (skipped(channel)) return;
      ipcMain.on(channel, (event, ...args) => {
        if (!isTrusted(event)) {
          reject(channel);
          event.returnValue = null; // sendSync 호출자가 영원히 멈추지 않게
          return;
        }
        return fn(event, ...args);
      });
    },
  };
}

module.exports = { createIpcRegistrar, CHANNEL_TARGETS, STANDALONE_ONLY_CHANNELS, INTRANET_ONLY_CHANNELS };
