'use strict';
// electron/main/ipc/migration.js — 인트라넷 이관용 로컬 데이터 읽기(REFACTORING_ROADMAP Phase 3 P3-11)
const { app, BrowserWindow, dialog, safeStorage } = require('electron');
const { getDataPaths } = require('../../paths');
const { readMigrationSnapshot } = require('../../migrationDataReader');
const { evaluateMigrationGate } = require('../../migrationGate');
const { IS_INTRANET_BUILD, ALLOWED_ORIGIN } = require('../buildTarget');
const state = require('../state');

/** @param {{ handle: Function }} ipc  등록 관문(createIpc) */
function registerMigrationIpc(ipc) {
  const { dataDir } = getDataPaths(app); // 독립형 fs-* 채널이 쓰는 폴더(electron/paths.js)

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
      // 독립형 저장소와 같은 판정으로 평문·암호화 두 형식을 읽는다. 막히면 { blocked, reason, items }(10절, P3-26a)
      return readMigrationSnapshot({ dataDir, safeStorage });
    } catch (err) {
      return { ...empty, error: String(err && err.message ? err.message : err) };
    }
  });
}

module.exports = { registerMigrationIpc };
