'use strict';
// electron/main/lifecycle.js — 앱 수명주기(REFACTORING_ROADMAP Phase 3 P3-10 · P3-18)
//   창이 모두 닫힘 · 다시 활성화 · 단일 실행(패키지된 앱: 두 번째 실행은 기존 창을 앞으로)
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

/** 메인 창을 복원해 앞으로 가져온다(최소화돼 있으면 복원). 창이 아직 없거나 닫혔으면 아무것도 하지 않는다. */
function focusMainWindow() {
  const win = state.mainWindow;
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/**
 * 단일 실행(P3-18). 패키지된 앱만 잠금을 건다 — 개발 실행에는 걸지 않는다.
 * 잠금을 얻지 못하면(이미 실행 중인 앱이 있다) 앱을 끝내고 false — 호출한 쪽은 시작부를 진행하지 않는다.
 * 잠금을 얻으면 두 번째 실행이 올 때 기존 창을 앞으로 가져온다. 두 타깃은 같은 userData를 쓰므로 잠금도 함께 쓴다.
 * @returns {boolean} 이 프로세스가 계속 실행되면 true
 */
function acquireSingleInstance() {
  if (!app.isPackaged) return true;
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return false;
  }
  app.on('second-instance', () => focusMainWindow());
  return true;
}

module.exports = { registerLifecycle, acquireSingleInstance, focusMainWindow };
