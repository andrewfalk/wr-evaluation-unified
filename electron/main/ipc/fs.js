'use strict';
// electron/main/ipc/fs.js — 독립형 파일 저장소 IPC 16채널(환자별 개별 파일, REFACTORING_ROADMAP Phase 3 P3-07)
// 읽기·쓰기 헬퍼는 ../fs/jsonStore.js(구간 B에서 암호화 저장소로 바뀐다). 경로 배치는 electron/paths.js.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { getDataPaths } = require('../../paths');
const { createJsonStore, sanitizeId } = require('../fs/jsonStore');

/** @param {{ handle: Function }} ipc  등록 관문(createIpc) */
function registerFsIpc(ipc) {
  const { dataDir, patientsDir, savedDir, customPresetsPath } = getDataPaths(app);
  const { ensureDirs, readJsonFile, writeJsonFile, loadIndex, saveIndex } = createJsonStore({ dataDir, patientsDir, savedDir });

  // 환자 개별 파일
  ipc.handle('fs-load-all-patients', async () => {
    ensureDirs();
    const index = loadIndex();
    const patients = [];
    for (const meta of index) {
      const p = readJsonFile(path.join(patientsDir, `${meta.id}.json`));
      if (p) patients.push(p);
    }
    return patients;
  });

  ipc.handle('fs-load-patient', async (_e, id) => {
    ensureDirs();
    return readJsonFile(path.join(patientsDir, `${sanitizeId(id)}.json`));
  });

  ipc.handle('fs-save-patient', async (_e, patient) => {
    ensureDirs();
    sanitizeId(patient.id);
    writeJsonFile(path.join(patientsDir, `${patient.id}.json`), patient);
    // index 업데이트
    const index = loadIndex();
    const existing = index.findIndex(m => m.id === patient.id);
    const meta = {
      id: patient.id,
      name: patient.data?.shared?.name || '',
      createdAt: patient.createdAt || '',
      updatedAt: patient.updatedAt || '',
    };
    if (existing >= 0) index[existing] = meta;
    else index.push(meta);
    saveIndex(index);
  });

  ipc.handle('fs-delete-patient', async (_e, id) => {
    ensureDirs();
    const filePath = path.join(patientsDir, `${sanitizeId(id)}.json`);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    const index = loadIndex().filter(m => m.id !== id);
    saveIndex(index);
  });

  ipc.handle('fs-save-all-patients', async (_e, patients) => {
    ensureDirs();
    writeAllPatients({ writeJsonFile, saveIndex, patientsDir }, patients);
  });

  // 저장 항목 (savedItems)
  ipc.handle('fs-load-items', async () => {
    ensureDirs();
    const files = fs.readdirSync(savedDir).filter(f => f.endsWith('.json'));
    const items = [];
    for (const file of files) {
      const item = readJsonFile(path.join(savedDir, file));
      if (item) items.push(item);
    }
    return items.sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
  });

  ipc.handle('fs-save-item', async (_e, item) => {
    ensureDirs();
    sanitizeId(item.id);
    writeJsonFile(path.join(savedDir, `${item.id}.json`), item);
  });

  ipc.handle('fs-delete-item', async (_e, id) => {
    ensureDirs();
    const filePath = path.join(savedDir, `${sanitizeId(id)}.json`);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  });

  // 자동저장
  ipc.handle('fs-save-autosave', async (_e, data) => {
    ensureDirs();
    writeJsonFile(path.join(dataDir, 'autosave.json'), data);
  });

  ipc.handle('fs-load-autosave', async () => {
    ensureDirs();
    return readJsonFile(path.join(dataDir, 'autosave.json'));
  });

  ipc.handle('fs-clear-autosave', async () => {
    const filePath = path.join(dataDir, 'autosave.json');
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  });

  // 설정
  ipc.handle('fs-save-settings', async (_e, settings) => {
    ensureDirs();
    writeJsonFile(path.join(dataDir, 'settings.json'), settings);
  });

  ipc.handle('fs-load-settings', async () => {
    ensureDirs();
    return readJsonFile(path.join(dataDir, 'settings.json'));
  });

  // 커스텀 프리셋
  ipc.handle('fs-load-custom-presets', async () => {
    ensureDirs();
    return readJsonFile(customPresetsPath, []);
  });

  ipc.handle('fs-save-custom-presets', async (_e, presets) => {
    ensureDirs();
    writeJsonFile(customPresetsPath, Array.isArray(presets) ? presets : []);
  });

  // 마이그레이션: localStorage 데이터를 파일로 이전
  ipc.handle('fs-migrate', async (_e, { savedItems, autoSave, settings }) => {
    ensureDirs();
    const indexPath = path.join(dataDir, 'index.json');
    if (fs.existsSync(indexPath)) return { migrated: false }; // 이미 마이그레이션됨

    // savedItems 마이그레이션
    if (savedItems && Array.isArray(savedItems)) {
      for (const item of savedItems) {
        writeJsonFile(path.join(savedDir, `${sanitizeId(item.id)}.json`), item);
        // 환자 데이터도 개별 파일로
        if (item.patients) {
          for (const p of item.patients) {
            writeJsonFile(path.join(patientsDir, `${sanitizeId(p.id)}.json`), p);
          }
        }
      }
    }

    // autoSave 마이그레이션
    if (autoSave && autoSave.patients) {
      writeJsonFile(path.join(dataDir, 'autosave.json'), autoSave);
      const index = [];
      for (const p of autoSave.patients) {
        writeJsonFile(path.join(patientsDir, `${sanitizeId(p.id)}.json`), p);
        index.push({
          id: p.id,
          name: p.data?.shared?.name || '',
          createdAt: p.createdAt || '',
          updatedAt: p.updatedAt || '',
        });
      }
      saveIndex(index);
    } else {
      saveIndex([]);
    }

    // 설정 마이그레이션
    if (settings) {
      writeJsonFile(path.join(dataDir, 'settings.json'), settings);
    }

    return { migrated: true };
  });
}

/**
 * 전체 환자 저장(옛 jsonStore) — fs-save-all-patients와 store-save-named(P3-24a)가 함께 쓴다. id를 모두 먼저 검사한 뒤
 * 환자 파일을 쓰고 목록을 바꾼다(목록에서 빠진 환자 파일은 지우지 않는다 — 지금 동작 그대로).
 */
function writeAllPatients({ writeJsonFile, saveIndex, patientsDir }, patients) {
  patients.forEach(p => sanitizeId(p.id));
  const index = [];
  for (const p of patients) {
    writeJsonFile(path.join(patientsDir, `${p.id}.json`), p);
    index.push({
      id: p.id,
      name: p.data?.shared?.name || '',
      createdAt: p.createdAt || '',
      updatedAt: p.updatedAt || '',
    });
  }
  saveIndex(index);
}

module.exports = { registerFsIpc, writeAllPatients };
