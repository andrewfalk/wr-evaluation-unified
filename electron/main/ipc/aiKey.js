'use strict';
// electron/main/ipc/aiKey.js — 독립형 AI API 키 저장소 채널(REFACTORING_ROADMAP Phase 3 P3-25a, 구간 B 계획 7절)
//
// ai-key-status(저장됨 여부만) · ai-key-set { provider, key } · ai-key-clear { provider } · ai-key-adopt-legacy { gemini?, claude? }.
// 키 값은 화면에 돌려주지 않는다(상태만). 저장소가 잠겼거나 키 파일을 읽지 못하면 사유로 돌려준다(빈 키로 숨기지 않는다).
// 화면 연결은 P3-25b.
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
  ipc.handle('ai-key-adopt-legacy', async (_e, request) => guarded(() => {
    if (request !== undefined && request !== null && !isObj(request)) return { ok: false, reason: 'bad_request' };
    const store = getAiKeyStore();
    const r = store.adoptLegacy(request ?? {});
    store.runCleanup();
    return { ok: true, ...r };
  }));
}

module.exports = { registerAiKeyIpc };
