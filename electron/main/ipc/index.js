'use strict';
// electron/main/ipc/index.js — IPC 등록(REFACTORING_ROADMAP Phase 3 E2 — P3-05 관문, P3-12 타깃별 묶음 등록)
//
// IPC 등록 관문(HF3): 최상위 IPC 채널은 전부 ipc.handle / ipc.on 으로 등록한다 — 허용되지 않은 sender 거부 +
// 다른 타깃 전용 채널은 등록하지 않는다(채널 → 타깃 표는 electron/ipcGuard.js의 CHANNEL_TARGETS).
// registerIpc는 타깃에 맞는 묶음만 부르고, 관문은 채널마다 표로 한 번 더 거른다.
// mainWindow는 이벤트가 올 때 공유 상태에서 읽는다.
const { ipcMain } = require('electron');
const { createIpcRegistrar } = require('../../ipcGuard');
const { IS_INTRANET_BUILD, isAllowedSender } = require('../buildTarget');
const state = require('../state');
const { registerSessionIpc } = require('./session');
const { registerUiIpc } = require('./ui');
const { registerAiIpc } = require('./ai');
const { registerLegacyImportIpc } = require('./legacyImport');
const { registerFsIpc } = require('./fs');
const { registerStoreIpc } = require('./store');
const { registerAiKeyIpc } = require('./aiKey');
const { registerBackupIpc } = require('./backup');
const { registerMigrationIpc } = require('./migration');
const { registerEmrIpc } = require('./emr');

/** 묶음 → 그 묶음을 등록하는 타깃 */
const IPC_GROUPS = [
  { name: 'session', register: registerSessionIpc, targets: ['intranet'] },
  { name: 'ui', register: registerUiIpc, targets: ['standalone', 'intranet'] },
  { name: 'ai', register: registerAiIpc, targets: ['standalone'] },
  { name: 'legacyImport', register: registerLegacyImportIpc, targets: ['standalone'] },
  { name: 'fs', register: registerFsIpc, targets: ['standalone'] },
  { name: 'store', register: registerStoreIpc, targets: ['standalone'] },
  { name: 'aiKey', register: registerAiKeyIpc, targets: ['standalone'] },
  { name: 'backup', register: registerBackupIpc, targets: ['standalone'] },
  { name: 'migration', register: registerMigrationIpc, targets: ['intranet'] },
  { name: 'emr', register: registerEmrIpc, targets: ['standalone', 'intranet'] },
];

function createIpc() {
  return createIpcRegistrar({
    ipcMain,
    isIntranetBuild: IS_INTRANET_BUILD,
    isAllowedSender,
    getMainWindow: () => state.mainWindow,
  });
}

/** 타깃에 맞는 IPC 묶음을 등록한다. @param {{ target: 'standalone' | 'intranet' }} options */
function registerIpc({ target }) {
  const ipc = createIpc();
  for (const group of IPC_GROUPS) if (group.targets.includes(target)) group.register(ipc);
  return ipc;
}

module.exports = { createIpc, registerIpc, IPC_GROUPS };
