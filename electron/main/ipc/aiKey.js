'use strict';
// electron/main/ipc/aiKey.js — 독립형 AI API 키 저장소 채널(REFACTORING_ROADMAP Phase 3 P3-25a, 구간 B 계획 7절)
//
// ai-key-status(저장됨 여부만) · ai-key-set { provider, key } · ai-key-clear { provider } · ai-key-adopt-legacy { gemini?, claude? }.
// 키 값은 화면에 돌려주지 않는다(상태만). 저장소가 잠겼거나 키 파일을 읽지 못하면 사유로 돌려준다(빈 키로 숨기지 않는다).
// 화면 연결은 P3-25b.
const { dialog } = require('electron');
const state = require('../state');
const { getAiKeyStore } = require('../fs/storeRuntime');

/** 거부(STORE_BLOCKED)는 사유로 돌려준다 */
function guarded(fn) {
  try {
    return fn();
  } catch (err) {
    if (err?.code === 'STORE_BLOCKED') return { ok: false, reason: err.blockCode || 'locked' };
    throw err;
  }
}
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** @param {{ handle: Function }} ipc  등록 관문(createIpc) */
function registerAiKeyIpc(ipc) {
  ipc.handle('ai-key-status', async () => guarded(() => getAiKeyStore().status()));
  ipc.handle('ai-key-set', async (_e, request) => guarded(() => {
    if (!isObj(request)) return { ok: false, reason: 'bad_request' };
    const store = getAiKeyStore();
    store.set(request.provider, request.key);
    store.runCleanup(); // 정리가 끝났으면 키 사본을 지운다(P3-25b-2 — 실패는 다음 주기에)
    return { ok: true, status: store.status() };
  }));
  ipc.handle('ai-key-clear', async (_e, request) => guarded(() => {
    if (!isObj(request)) return { ok: false, reason: 'bad_request' };
    const store = getAiKeyStore();
    store.clear(request.provider);
    store.runCleanup();
    return { ok: true, status: store.status() };
  }));
  // 키 저장소를 읽지 못할 때 비우고 다시 시작(셸 확인 창 — 취소가 기본). 읽히는 저장소면 창을 띄우지 않고 거부
  ipc.handle('ai-key-reset', async () => {
    const st = guarded(() => getAiKeyStore().status());
    if (!st.unreadable) return { ok: false, reason: st.available === false ? (st.reason || 'locked') : 'not_unreadable' };
    const win = state.mainWindow && !state.mainWindow.isDestroyed() ? state.mainWindow : null;
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['취소', '비우고 다시 시작'], defaultId: 0, cancelId: 0,
      title: 'AI API 키 저장소',
      message: '저장된 AI API 키를 읽을 수 없습니다. 키 저장소를 비우고 다시 시작합니다.',
      detail: '두 키를 다시 입력해야 합니다. 읽지 못한 파일은 지우지 않고 옆에 남깁니다. 환자 데이터는 바뀌지 않습니다.',
    });
    if (response !== 1) return { ok: false, reason: 'user_canceled' };
    return guarded(() => {
      const store = getAiKeyStore();
      store.resetUnreadable();
      return { ok: true, status: store.status() };
    });
  });
  ipc.handle('ai-key-adopt-legacy', async (_e, request) => guarded(() => {
    if (request !== undefined && request !== null && !isObj(request)) return { ok: false, reason: 'bad_request' };
    const store = getAiKeyStore();
    const r = store.adoptLegacy(request ?? {});
    store.runCleanup();
    return { ok: true, ...r };
  }));
}

module.exports = { registerAiKeyIpc };
