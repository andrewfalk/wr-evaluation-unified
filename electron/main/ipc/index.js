'use strict';
// electron/main/ipc/index.js — IPC 등록 관문(REFACTORING_ROADMAP Phase 3 P3-05)
//
// IPC 등록 관문(HF3): 최상위 IPC 채널은 전부 ipc.handle / ipc.on 으로 등록한다 — 허용되지 않은 sender 거부 +
// 독립형 전용 채널(fs-*·analyze-ai·load-legacy-data)은 인트라넷 빌드에서 등록하지 않는다(ipcGuard.js).
// mainWindow는 이벤트가 올 때 공유 상태에서 읽는다.
const { ipcMain } = require('electron');
const { createIpcRegistrar } = require('../../ipcGuard');
const { IS_INTRANET_BUILD, isAllowedSender } = require('../buildTarget');
const state = require('../state');

function createIpc() {
  return createIpcRegistrar({
    ipcMain,
    isIntranetBuild: IS_INTRANET_BUILD,
    isAllowedSender,
    getMainWindow: () => state.mainWindow,
  });
}

module.exports = { createIpc };
