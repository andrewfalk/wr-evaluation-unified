'use strict';
// electron/main/lifecycle.js — 앱 수명주기 중 창이 모두 닫힘·다시 활성화(REFACTORING_ROADMAP Phase 3 P3-10)
const { app } = require('electron');
const state = require('./state');
const { createWindow } = require('./windows');

function registerLifecycle() {
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('activate', () => {
    if (state.mainWindow === null) createWindow();
  });
}

module.exports = { registerLifecycle };
