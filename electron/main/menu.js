'use strict';
// electron/main/menu.js — 앱 메뉴(REFACTORING_ROADMAP Phase 3 P3-10)
// 창을 만들 때 그 창의 흐름(새로고침 확인·업데이트 설치 묻기)을 받아 메뉴를 다시 그리는 함수를 만든다.
const { app, Menu, dialog } = require('electron');
const { IS_INTRANET_BUILD } = require('./buildTarget');
const state = require('./state');
const { getUpdateMenuState } = require('./updater');

/**
 * @param {{ requestSafeReload: () => void, promptInstallUpdate: () => void }} windowFlows
 * @returns {() => void} buildAppMenu — 템플릿을 새로 만들어 Menu.setApplicationMenu()로 적용한다
 */
function createAppMenuBuilder({ requestSafeReload, promptInstallUpdate }) {
  // 함수로 두는 이유: 트랙 2 update-status/install-update 항목의 label/visible/enabled가
  // 런타임에 바뀌는데, Windows/Linux 네이티브 메뉴는 이미 세팅된 후 속성만 바꿔서는 화면에
  // 반영되지 않는다 — 매번 템플릿을 다시 만들어 Menu.setApplicationMenu()를 재호출해야 한다
  // (main.js 상단 setUpdateMenuStatusLabel/setInstallUpdateEnabled 주석 참고).
  function buildAppMenu() {
    const { updateStatusLabelText, updateStatusVisible, installUpdateEnabled } = getUpdateMenuState();
    const menuTemplate = [
      {
        label: '파일',
        submenu: [
          { label: '새로 만들기', accelerator: 'CmdOrCtrl+N', click: () => state.mainWindow.webContents.send('menu-new') },
          { type: 'separator' },
          { label: '종료', accelerator: 'CmdOrCtrl+Q', click: () => state.mainWindow?.close() }
        ]
      },
      {
        label: '평가',
        submenu: [
          { label: '무릎 (슬관절) 평가', click: () => state.mainWindow.webContents.send('goto-module', 'knee') },
          { label: '척추 (요추) 평가', click: () => state.mainWindow.webContents.send('goto-module', 'spine') },
          { type: 'separator' },
          {
            label: '통계분석 워크벤치',
            enabled: state.statsAvailable,
            click: () => state.mainWindow.webContents.send('open-statistics'),
          },
        ]
      },
      {
        label: '편집',
        submenu: [
          { label: '실행 취소', accelerator: 'CmdOrCtrl+Z', role: 'undo' },
          { label: '다시 실행', accelerator: 'CmdOrCtrl+Y', role: 'redo' },
          { type: 'separator' },
          { label: '잘라내기', accelerator: 'CmdOrCtrl+X', role: 'cut' },
          { label: '복사', accelerator: 'CmdOrCtrl+C', role: 'copy' },
          { label: '붙여넣기', accelerator: 'CmdOrCtrl+V', role: 'paste' }
        ]
      },
      {
        label: '보기',
        submenu: [
          { label: '새로고침', accelerator: 'CmdOrCtrl+R', click: () => requestSafeReload() },
          { label: '전체 화면', accelerator: 'F11', click: () => state.mainWindow.setFullScreen(!state.mainWindow.isFullScreen()) },
          { type: 'separator' },
          { label: '확대', accelerator: 'CmdOrCtrl+Plus', click: () => state.mainWindow.webContents.setZoomLevel(state.mainWindow.webContents.getZoomLevel() + 0.5) },
          { label: '축소', accelerator: 'CmdOrCtrl+-', click: () => state.mainWindow.webContents.setZoomLevel(state.mainWindow.webContents.getZoomLevel() - 0.5) },
          { label: '기본 크기', accelerator: 'CmdOrCtrl+0', click: () => state.mainWindow.webContents.setZoomLevel(0) }
        ]
      },
      {
        label: '도움말',
        submenu: [
          // 트랙 2 — update-status(표시 전용, 실패 시에만 노출)와 install-update(실행,
          // update-downloaded 시점에 활성화)를 분리(main.js 상단 setUpdateMenuStatusLabel 참고).
          ...(IS_INTRANET_BUILD ? [
            { id: 'update-status', label: updateStatusLabelText || '업데이트 상태', enabled: false, visible: updateStatusVisible },
            { id: 'install-update', label: '업데이트 설치 (재시작)', enabled: installUpdateEnabled, click: () => promptInstallUpdate() },
            { type: 'separator' },
          ] : []),
          { label: '버전 정보', click: () => {
            dialog.showMessageBox(state.mainWindow, {
              type: 'info',
              title: '버전 정보',
              message: '근골격계 질환 업무관련성 평가 및 특별진찰 소견서 작성 도우미',
              detail: `버전: ${app.getVersion()}\n\n직업환경의학 전문의를 위한 통합 평가 도구\n(무릎/척추 평가 지원)`
            });
          }}
        ]
      }
    ];

    Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));
  }

  return buildAppMenu;
}

module.exports = { createAppMenuBuilder };
