'use strict';
// electron/main/ipc/store.js — 독립형 저장소의 상태 채널(REFACTORING_ROADMAP Phase 3 P3-24a, 구간 B 계획 5절 · 10절)
//
// 독립형 전용 6채널: store-status · store-rescan · store-resolve · store-delete-archive · store-save-named ·
// store-migration-snapshot. 밀어 주기 store-status-changed는 webContents.send(이 채널은 상태가 바뀔 때 셸이 보낸다).
// 이 PR에서는 새 저장소(electron/main/fs/storeFacade.js)를 아직 연결하지 않는다(P3-24b) — 상태는 늘 "옛 방식"(mode 'legacy')을
// 보고하고, 이름 붙여 저장은 옛 저장 헬퍼(jsonStore) 위에서 계획의 순서대로 한 연산으로 한다:
//   새 항목 저장 → 되읽어 확인 → 전체 환자 저장 → 옛 id 지우기 → 자동저장 지우기
// (중간에 끊겨도 옛 항목이 남는다 — 같은 이름이 둘 보일 수 있지만 잃지 않는다. 옮겨 두기·"새 id로 바뀜" 기록은 새 저장소에서.)
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { getDataPaths } = require('../../paths');
const { createJsonStore, sanitizeId } = require('../fs/jsonStore');
const { writeAllPatients } = require('./fs');

/** 새 저장소가 연결되기 전의 상태 값(storeFacade.status()와 같은 모양 + discarded). */
function legacyStatus() {
  return {
    mode: 'legacy',
    lockedReason: null,
    unresolved: [],
    writable: { gate: 'open', reloadPending: false },
    archive: { archivedAt: null, autoDisabled: false },
    discarded: [],
    previous: null,
    migratedAt: null,
    lastBackupAt: null,
    backupPromptPending: false,
    pendingSettingsResync: false,
    fileStoreInitialized: false,
    presetsInitialized: false,
  };
}

/** 이관 스냅샷의 빈 값(10절 — 막을 때는 빈 값 + blocked). */
function emptySnapshot() {
  return {
    savedItems: [], indexedPatients: [], autoSave: null, customPresets: [],
    summary: { savedItemCount: 0, indexedPatientCount: 0, hasAutosave: false },
  };
}

const sameContent = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** @param {{ handle: Function }} ipc  등록 관문(createIpc) */
function registerStoreIpc(ipc) {
  const { dataDir, patientsDir, savedDir } = getDataPaths(app);
  const { ensureDirs, readJsonFile, writeJsonFile, saveIndex } = createJsonStore({ dataDir, patientsDir, savedDir });

  ipc.handle('store-status', async () => legacyStatus());

  // 다시 검사 — 옛 방식에는 다시 볼 것이 없다(상태만 돌려준다)
  ipc.handle('store-rescan', async () => legacyStatus());

  // 푸는 동작·보관본 바로 지우기 — 옛 방식에는 대상이 없다(P3-24c에서 연결)
  ipc.handle('store-resolve', async () => ({ ok: false, reason: 'not_available' }));
  ipc.handle('store-delete-archive', async () => ({ ok: false, reason: 'not_available' }));

  // 이관 스냅샷(10절) — 새 저장소의 엄격 읽기로만 내준다. 옛 방식에서는 일부만 내주는 일이 없도록 막는다
  ipc.handle('store-migration-snapshot', async () => ({ ...emptySnapshot(), blocked: true, reason: 'store_legacy', items: [] }));

  // 이름 붙여 저장(5절) — 거부 판정(id 검사)은 맨 앞에서 한 번
  ipc.handle('store-save-named', async (_e, payload) => {
    const { item, patients, replacesId } = payload ?? {};
    const id = sanitizeId(item?.id);
    const pats = Array.isArray(patients) ? patients : [];
    pats.forEach((p) => sanitizeId(p?.id));
    const oldId = replacesId === undefined || replacesId === null ? null : sanitizeId(replacesId);
    ensureDirs();
    const itemPath = path.join(savedDir, `${id}.json`);
    writeJsonFile(itemPath, item);
    if (!sameContent(readJsonFile(itemPath), item)) {
      throw Object.assign(new Error('store: saved item readback mismatch'), { code: 'VERIFY' });
    }
    writeAllPatients({ writeJsonFile, saveIndex, patientsDir }, pats);
    if (oldId && oldId !== id) {
      const oldPath = path.join(savedDir, `${oldId}.json`);
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }
    const autosavePath = path.join(dataDir, 'autosave.json');
    if (fs.existsSync(autosavePath)) fs.unlinkSync(autosavePath);
    return { ok: true };
  });
}

module.exports = { registerStoreIpc, legacyStatus };
