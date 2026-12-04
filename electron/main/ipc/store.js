'use strict';
// electron/main/ipc/store.js — 독립형 저장소의 상태 채널(REFACTORING_ROADMAP Phase 3 P3-24a · P3-24b 연결 · P3-24c, 구간 B 계획 5절 · 6절 · 10절)
//
// 독립형 전용 6채널: store-status · store-rescan · store-resolve · store-delete-archive · store-save-named · store-migration-snapshot.
// 밀어 주기 store-status-changed는 상태가 바뀔 때 셸이 보낸다(storeRuntime.notifyStatusIfChanged). 모든 채널은 저장소 파사드를 쓴다
// (fs 채널과 같은 한 곳 — storeRuntime). 푸는 동작은 P3-24c-2에서 연결한다.
const { dialog } = require('electron');
const state = require('../state');
const { storeStatus, getStoreFacade, reopenStandaloneStore, notifyStatusIfChanged } = require('../fs/storeRuntime');
const { withStore } = require('./fs');
const { blocked } = require('../fs/storeFacade');

/** 셸 확인 창(취소가 기본) — 계속을 고르면 true */
async function confirm({ title, message, detail }) {
  const win = state.mainWindow && !state.mainWindow.isDestroyed() ? state.mainWindow : null;
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['취소', '계속'], defaultId: 0, cancelId: 0, title, message, detail,
  });
  return response === 1;
}

/** 거부(STORE_BLOCKED)는 사유로 돌려준다 — 확인 창 흐름의 결과는 예외가 아니라 값이다 */
function blockedReason(err) {
  if (err?.code === 'STORE_BLOCKED') return err.blockCode || 'locked';
  throw err;
}

/** 보관본 바로 지우기(6절) — 미리 보기 → 확인 창 → 창이 닫힌 뒤 다시 판정해 지운다(5절). 지울 것이 없으면 창을 띄우지 않는다. */
async function deleteArchiveNow(keys) {
  let preview;
  try {
    preview = withStore((s) => {
      if (s.mode !== 'encrypted') throw blocked(s.mode === 'locked' ? 'locked' : 'plain_mode');
      s.integrityCheck(); // 보관 삭제 직전의 정합 검사(4절)
      return s.archiveMaintenance({ archive: archiveOf(), manual: true, keys, dryRun: true });
    });
  } catch (err) {
    return { ok: false, reason: blockedReason(err) };
  }
  if (!preview.deletable?.length) return { ok: false, reason: 'nothing_to_delete', kept: preview.kept };
  const yes = await confirm({
    title: '이전 전 원본 지우기',
    message: `이전 전 평문 원본 ${preview.deletable.length}개를 지웁니다.`,
    detail: '암호화 저장소에 같은 데이터가 있는 것만 지웁니다. 지운 원본은 되살릴 수 없습니다.',
  });
  if (!yes) return { ok: false, reason: 'user_canceled' };
  try {
    return withStore((s) => {
      const r = s.archiveMaintenance({ archive: archiveOf(), manual: true, keys: preview.deletable });
      s.refreshSummary();
      return { ok: true, deleted: r.deleted, kept: r.kept };
    });
  } catch (err) {
    return { ok: false, reason: blockedReason(err) };
  }
}

/** 암호화로 넘어간 뒤 관리 밖에 남은 평문 지연 삭제함 지우기(위험 15) — 확인 창에 보인 묶음만. */
async function deletePlainPendingNow() {
  let names;
  try {
    names = withStore((s) => s.plainPendingBatches());
  } catch (err) {
    return { ok: false, reason: blockedReason(err) };
  }
  if (names.length === 0) return { ok: false, reason: 'nothing_to_delete' };
  const yes = await confirm({
    title: '평문 사본 지우기',
    message: `암호화 전에 바뀌거나 지운 데이터의 평문 사본 ${names.length}묶음을 지웁니다.`,
    detail: '지금 데이터에는 영향이 없습니다. 지운 사본은 되살릴 수 없습니다.',
  });
  if (!yes) return { ok: false, reason: 'user_canceled' };
  try {
    return withStore((s) => ({ ok: true, ...s.deletePlainPending(names) }));
  } catch (err) {
    return { ok: false, reason: blockedReason(err) };
  }
}

/** 지금 파사드가 쓰는 보관 폴더(파사드가 가진 것과 같은 객체 — storeRuntime이 만든다) */
function archiveOf() {
  const a = getStoreFacade().archiveStore;
  if (!a) throw blocked('no_archive');
  return a;
}

/** @param {{ handle: Function }} ipc  등록 관문(createIpc) */
function registerStoreIpc(ipc) {
  ipc.handle('store-status', async () => withStore(() => storeStatus()));

  // 다시 시도 · 다시 읽기(5절): 잠겼으면 저장소를 다시 준비하고, 열리면 창을 다시 불러온다(잠김 화면에는 작업 데이터가 없다).
  // 열려 있으면 읽지 못함으로 올린 미해결을 다시 읽고 정합 검사를 한다(이전 때 읽지 못한 원본이 이제 읽히면 그 항목만 이전)
  ipc.handle('store-rescan', async () => {
    let wasLocked;
    try { wasLocked = getStoreFacade().mode === 'locked'; } catch { wasLocked = true; }
    if (wasLocked) {
      await reopenStandaloneStore();
      notifyStatusIfChanged(() => state.mainWindow);
      const status = storeStatus();
      const win = state.mainWindow;
      if (status.mode !== 'locked' && win && !win.isDestroyed()) win.webContents.reload();
      return status;
    }
    return withStore((s) => {
      s.recheckUnreadable();
      s.integrityCheck();
      s.refreshSummary();
      return storeStatus();
    });
  });

  // 푸는 동작 — P3-24c-2에서 연결
  ipc.handle('store-resolve', async () => ({ ok: false, reason: 'not_available' }));

  // 바로 지우기(6절): { target: 'archive', keys? } 이전 전 평문 원본 · { target: 'plain_pending' } 관리 밖 평문 지연 삭제함(위험 15)
  ipc.handle('store-delete-archive', async (_e, request) => {
    const target = request?.target ?? 'archive';
    if (target === 'plain_pending') return deletePlainPendingNow();
    if (target !== 'archive') return { ok: false, reason: 'bad_request' };
    const keys = request?.keys;
    if (keys !== undefined && !(Array.isArray(keys) && keys.every((k) => typeof k === 'string'))) return { ok: false, reason: 'bad_request' };
    return deleteArchiveNow(keys ?? null);
  });

  // 이관 스냅샷(10절) — 한 번의 동기 구간에서 엄격하게 읽어 전체 또는 blocked
  ipc.handle('store-migration-snapshot', async () => withStore((s) => s.migrationSnapshot()));

  // 이름 붙여 저장(5절) — 새 항목 → 되읽기 → 전체 환자 → 옛 id·자동저장을 지연 삭제함으로("새 id로 바뀜" 기록)
  ipc.handle('store-save-named', async (_e, payload) => withStore((s) => { s.saveNamed(payload ?? {}); return { ok: true }; }));
}

module.exports = { registerStoreIpc };
