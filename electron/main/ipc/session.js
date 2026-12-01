'use strict';
// electron/main/ipc/session.js — 렌더러가 알려 주는 세션 상태(액세스 토큰 · 미저장 초안, REFACTORING_ROADMAP Phase 3 P3-11)
const audit = require('../../audit');
const { IS_INTRANET_BUILD, isAllowedSender } = require('../buildTarget');
const state = require('../state');

/** @param {{ on: Function }} ipc  등록 관문(createIpc) */
function registerSessionIpc(ipc) {
  // ---------------------------------------------------------------------------
  // In-memory access token — set by the renderer via 'set-access-token' IPC.
  // Used by the audit module for device registration and audit signing.
  // ---------------------------------------------------------------------------
  ipc.on('set-access-token', (event, token) => {
    // emr-* 핸들러와 동일한 origin 게이트 — 허용 외 origin의 토큰 주입 차단
    if (!isAllowedSender(event.senderFrame?.url ?? event.sender.getURL())) return;
    state.accessToken = token || null;
    if (IS_INTRANET_BUILD && state.accessToken) {
      audit.tryRegister().catch(e => console.error('[audit] register on token set:', e.message));
    }
  });

  // ---------------------------------------------------------------------------
  // 미저장 종합소견 편집 draft 여부 — 렌더러가 dirty 상태가 바뀔 때마다 갱신한다.
  // PHI(환자 식별 정보) 없이 boolean만 주고받는다 — 어떤 환자인지는 main이 알 필요가 없다.
  // 창 닫기/새로고침 가드(win.on('close'), requestSafeReload)가 이 값을 참조한다.
  // ---------------------------------------------------------------------------
  ipc.on('set-has-unsaved-draft', (event, hasUnsavedDraft) => {
    if (!isAllowedSender(event.senderFrame?.url ?? event.sender.getURL())) return;
    state.hasUnsavedDraft = !!hasUnsavedDraft;
  });
}

module.exports = { registerSessionIpc };
