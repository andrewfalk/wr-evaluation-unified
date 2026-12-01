'use strict';
// electron/main/ipc/session.js — 렌더러가 알려 주는 세션 상태(액세스 토큰 · 미저장 초안, REFACTORING_ROADMAP Phase 3 P3-11)
const audit = require('../../audit');
const { IS_INTRANET_BUILD } = require('../buildTarget');
const state = require('../state');

/** @param {{ on: Function }} ipc  등록 관문(createIpc) */
function registerSessionIpc(ipc) {
  // 인트라넷 전용 채널이다(독립형에서는 등록하지 않는다 — electron/ipcGuard.js의 표). sender 검사는 등록 관문이 한다
  // (허용 origin의 페이지에서 온 호출만 — 허용 외 origin의 토큰 주입 차단).
  // ---------------------------------------------------------------------------
  // In-memory access token — set by the renderer via 'set-access-token' IPC.
  // Used by the audit module for device registration and audit signing.
  // ---------------------------------------------------------------------------
  ipc.on('set-access-token', (_event, token) => {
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
  ipc.on('set-has-unsaved-draft', (_event, hasUnsavedDraft) => {
    state.hasUnsavedDraft = !!hasUnsavedDraft;
  });
}

module.exports = { registerSessionIpc };
