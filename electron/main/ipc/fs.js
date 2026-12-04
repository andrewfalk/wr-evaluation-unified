'use strict';
// electron/main/ipc/fs.js — 독립형 파일 저장소 IPC 16채널(REFACTORING_ROADMAP Phase 3 P3-07 · P3-24b 연결)
//
// 모든 채널은 저장소 파사드(electron/main/fs/storeFacade.js — 준비는 storeRuntime.prepareStandaloneStore)를 부른다. 암호화 저장소와
// 평문 유지 모드가 같은 규칙(엄격 읽기 · 미해결·잠김 거부 · 지우기는 지연 삭제함으로)을 쓴다. 핸들러 본문은 동기다(F2 — 핸들러끼리
// 끼어들지 않는다). 상태가 바뀌었으면(읽기가 미해결을 올리는 등) 부른 뒤 화면에 밀어 준다(store-status-changed).
const state = require('../state');
const { getStoreFacade, notifyStatusIfChanged } = require('../fs/storeRuntime');

/** 파사드 연산 하나 — 끝나면(성공·거부 모두) 바뀐 상태를 밀어 준다. */
function withStore(op) {
  try {
    return op(getStoreFacade());
  } finally {
    notifyStatusIfChanged(() => state.mainWindow);
  }
}

/** @param {{ handle: Function }} ipc  등록 관문(createIpc) */
function registerFsIpc(ipc) {
  // 환자 개별 파일
  ipc.handle('fs-load-all-patients', async () => withStore((s) => s.loadAllPatients()));
  ipc.handle('fs-load-patient', async (_e, id) => withStore((s) => s.loadPatient(id)));
  ipc.handle('fs-save-patient', async (_e, patient) => withStore((s) => { s.savePatient(patient); }));
  ipc.handle('fs-delete-patient', async (_e, id) => withStore((s) => { s.deletePatient(id); }));
  ipc.handle('fs-save-all-patients', async (_e, patients) => withStore((s) => {
    // 배열이 아닌 입력은 거부한다 — 빈 목록 저장으로 바꾸면 기존 환자가 목록에서 모두 빠진다(P3-24b 검토)
    if (!Array.isArray(patients)) throw new Error('store: patients must be an array');
    s.saveAllPatients(patients);
  }));

  // 저장 항목 (savedItems)
  ipc.handle('fs-load-items', async () => withStore((s) => s.loadItems()));
  ipc.handle('fs-save-item', async (_e, item) => withStore((s) => { s.saveItem(item); }));
  ipc.handle('fs-delete-item', async (_e, id) => withStore((s) => { s.deleteItem(id); }));

  // 자동저장
  ipc.handle('fs-save-autosave', async (_e, data) => withStore((s) => { s.saveAutosave(data); }));
  ipc.handle('fs-load-autosave', async () => withStore((s) => s.loadAutosave()));
  ipc.handle('fs-clear-autosave', async () => withStore((s) => { s.clearAutosave(); }));

  // 설정
  ipc.handle('fs-save-settings', async (_e, settings) => withStore((s) => { s.saveSettings(settings); }));
  ipc.handle('fs-load-settings', async () => withStore((s) => s.loadSettings()));

  // 커스텀 프리셋
  ipc.handle('fs-load-custom-presets', async () => withStore((s) => s.loadPresets()));
  ipc.handle('fs-save-custom-presets', async (_e, presets) => withStore((s) => { s.savePresets(presets); }));

  // localStorage 저장분을 저장소로 들이기(4절 — 이미 있는 항목을 덮어쓰지 않는다, 충돌은 미해결)
  ipc.handle('fs-migrate', async (_e, data) => withStore((s) => s.migrateLegacy(data ?? {})));
}

module.exports = { registerFsIpc, withStore };
