'use strict';
// electron/main/ipc/store.js — 독립형 저장소의 상태 채널(REFACTORING_ROADMAP Phase 3 P3-24a · P3-24b 연결, 구간 B 계획 5절 · 10절)
//
// 독립형 전용 6채널: store-status · store-rescan · store-resolve · store-delete-archive · store-save-named · store-migration-snapshot.
// 밀어 주기 store-status-changed는 상태가 바뀔 때 셸이 보낸다(storeRuntime.notifyStatusIfChanged). 모든 채널은 저장소 파사드를 쓴다
// (fs 채널과 같은 한 곳 — storeRuntime). 푸는 동작·보관본 바로 지우기는 P3-24c에서 연결한다.
const { storeStatus } = require('../fs/storeRuntime');
const { withStore } = require('./fs');

/** @param {{ handle: Function }} ipc  등록 관문(createIpc) */
function registerStoreIpc(ipc) {
  ipc.handle('store-status', async () => withStore(() => storeStatus()));

  // 다시 검사 — 읽지 못함으로 올린 미해결을 다시 읽어 본다(쓰기 없음)
  ipc.handle('store-rescan', async () => withStore((s) => { s.recheckUnreadable(); return storeStatus(); }));

  // 푸는 동작·보관본 바로 지우기 — P3-24c에서 연결
  ipc.handle('store-resolve', async () => ({ ok: false, reason: 'not_available' }));
  ipc.handle('store-delete-archive', async () => ({ ok: false, reason: 'not_available' }));

  // 이관 스냅샷(10절) — 한 번의 동기 구간에서 엄격하게 읽어 전체 또는 blocked
  ipc.handle('store-migration-snapshot', async () => withStore((s) => s.migrationSnapshot()));

  // 이름 붙여 저장(5절) — 새 항목 → 되읽기 → 전체 환자 → 옛 id·자동저장을 지연 삭제함으로("새 id로 바뀜" 기록)
  ipc.handle('store-save-named', async (_e, payload) => withStore((s) => { s.saveNamed(payload ?? {}); return { ok: true }; }));
}

module.exports = { registerStoreIpc };
