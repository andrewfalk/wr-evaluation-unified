'use strict';
// electron/main/ipc/ui.js — 화면 보조 채널(통계 메뉴 가용성 · 앱 버전 · 알림/확인 창, REFACTORING_ROADMAP Phase 3 P3-11)
const { app, dialog } = require('electron');
const { isAllowedSender } = require('../buildTarget');
const state = require('../state');

/** @param {{ handle: Function, on: Function }} ipc  등록 관문(createIpc) */
function registerUiIpc(ipc) {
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
}

module.exports = { registerUiIpc };
