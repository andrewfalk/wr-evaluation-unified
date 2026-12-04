'use strict';
// electron/main/ipc/store.js — 독립형 저장소의 상태 채널(REFACTORING_ROADMAP Phase 3 P3-24a · P3-24b 연결 · P3-24c, 구간 B 계획 5절 · 6절 · 10절)
//
// 독립형 전용 6채널: store-status · store-rescan · store-resolve · store-delete-archive · store-save-named · store-migration-snapshot.
// 밀어 주기 store-status-changed는 상태가 바뀔 때 셸이 보낸다(storeRuntime.notifyStatusIfChanged). 모든 채널은 저장소 파사드를 쓴다
// (fs 채널과 같은 한 곳 — storeRuntime). 복구 원천에서 들이기는 가져오기(P3-27b)와 함께.
const { dialog } = require('electron');
const state = require('../state');
const { storeStatus, getStoreFacade, reopenStandaloneStore, notifyStatusIfChanged, chooseGenerationNow, detachNow, restoreKeyNow, markSettingsResynced } = require('../fs/storeRuntime');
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

const KIND_LABEL = { saved: '저장 항목', patients: '환자', index: '환자 목록', autosave: '자동저장', settings: '설정', presets: '프리셋' };
/** 확인 창에 보일 항목 이름 */
function itemLabel(u) {
  if (u.reason === 'legacy_pending' || u.reason === 'legacy_conflict') return '이 PC 브라우저 저장소에 남은 옛 데이터';
  if (u.reason === 'bad_name' || u.reason === 'orphan_tmp') return `파일 ${u.detail}`;
  // 대상 표현(멈춤 ② 넘김): 목록의 줄 · 되살리지 못한 옛 사본은 그것이 무엇인지 그대로 말한다
  if (u.reason === 'bad_id') return '환자 목록에서 이름 규칙에 맞지 않는 줄';
  if (u.reason === 'listed_missing') return `환자 목록의 ${u.id} 줄(그 환자 파일이 없음)`;
  const base = KIND_LABEL[u.kind] ?? u.kind;
  if (u.reason === 'restore_conflict') return `${u.id ? `${base} ${u.id}` : base}의 옛 사본(되살릴 자리에 이미 파일이 있어 지연 삭제함에 남겨 둔 것)`;
  return u.id ? `${base} ${u.id}` : base;
}
/**
 * 확인 창의 덧붙임 설명(멈춤 ② 넘김): 목록의 줄만 지우는 경우 · 설정은 키 칸을 지운 사본만 남기는 경우를 그대로 말한다.
 * @returns {string}
 */
function resolveDetail(action, u) {
  if (action === 'discard' && (u.reason === 'listed_missing' || u.reason === 'bad_id')) return '환자 목록에서 그 줄만 지웁니다. 환자 파일은 건드리지 않습니다.';
  const base = RESOLVE_TEXT[action].detail;
  if (u.kind === 'settings') {
    return `${base} 설정 파일은 API 키가 들어 있을 수 있어 그대로 보관하지 않습니다 — 키 칸을 지운 사본만 남기고, 해석되지 않는 설정은 내용을 지우고 크기·해시만 남깁니다.`;
  }
  return base;
}
const RESOLVE_TEXT = {
  import: { title: '새로 생긴 데이터 들이기', message: (l) => `${l}을(를) 지금 데이터에 들입니다.`, detail: '같은 항목이 지금 데이터에 없을 때만 들입니다. 원래 파일은 보관 폴더로 옮깁니다.' },
  import_as_copy: { title: '복구본으로 들이기', message: (l) => `${l}을(를) 새 저장 항목(복구본)으로 더합니다.`, detail: '지금 데이터는 바뀌지 않습니다. 원래 파일은 보관 폴더로 옮깁니다.' },
  discard: { title: '확인하고 버리기', message: (l) => `${l}을(를) 버립니다.`, detail: '지우지 않고 보관 폴더의 버린 항목으로 옮깁니다.' },
};
const ACTIONS = new Set(['reread', 'import', 'import_as_copy', 'discard']);

/**
 * 푸는 동작(5절 표 — 항목 단위). 지금 미해결 목록에서 그 항목을 찾고 → 셸 확인 창(항목을 보여 준다) → 창이 닫힌 뒤 다시 찾아 실행 →
 * 메인 창을 다시 불러온다. 다시 읽기는 확인 창 없이 store-rescan과 같다.
 * @param {{ action: string, kind: string, id?: string|null, reason: string, detail?: string|null, payload?: object }} request
 */
async function resolveNow(request) {
  const req = request && typeof request === 'object' ? request : {};
  if (req.action === 'choose_generation' || req.action === 'detach' || req.action === 'restore_key') return resolveLocked(req);
  if (!ACTIONS.has(req.action) || typeof req.kind !== 'string' || typeof req.reason !== 'string') return { ok: false, reason: 'bad_request' };
  let found;
  try {
    found = withStore((s) => s.findUnresolved(req));
  } catch (err) {
    return { ok: false, reason: blockedReason(err) };
  }
  if (!found) return { ok: false, reason: 'not_found' };
  if (!found.actions.includes(req.action)) return { ok: false, reason: 'not_allowed' };
  if (req.action === 'reread') {
    return withStore((s) => { s.recheckUnreadable(); s.integrityCheck(); s.refreshSummary(); return { ok: true, action: 'reread', status: storeStatus() }; });
  }
  const t = RESOLVE_TEXT[req.action];
  const label = itemLabel(found);
  if (!(await confirm({ title: t.title, message: t.message(label), detail: resolveDetail(req.action, found) }))) return { ok: false, reason: 'user_canceled' };
  let out;
  try {
    out = withStore((s) => s.resolveUnresolved(req)); // 창이 닫힌 뒤 지금 목록에서 다시 찾는다
  } catch (err) {
    return { ok: false, reason: blockedReason(err) };
  }
  const win = state.mainWindow;
  if (win && !win.isDestroyed()) win.webContents.reload(); // 끝나면 셸이 창을 다시 불러온다(5절)
  return out;
}

/** 잠김 화면의 시각 표기(초안) */
const fmtTime = (ms) => (typeof ms === 'number' ? new Date(ms).toLocaleString('ko-KR', { hour12: false }) : '알 수 없음');

/**
 * 잠긴 저장소의 푸는 동작(5절 표 — 세대 고르기 · 떼어 두고 새로 시작). 셸 확인 창 → 창이 닫힌 뒤 지금 잠김 정보로 다시 판정해 실행 →
 * 저장소를 다시 준비하고 메인 창을 다시 불러온다.
 */
async function resolveLocked(req) {
  const status = storeStatus();
  if (status.mode !== 'locked') return { ok: false, reason: 'not_locked' };
  if (!(status.lockActions ?? []).includes(req.action)) return { ok: false, reason: 'not_allowed' };
  const win = state.mainWindow && !state.mainWindow.isDestroyed() ? state.mainWindow : null;
  let result;
  if (req.action === 'choose_generation') {
    const c = (status.lockCandidates ?? []).find((x) => x.gen === req.gen);
    if (!c) return { ok: false, reason: 'not_candidate' };
    // 직전 상태가 있는 PC(U4): 직전 상태는 후보가 아니고, 고르지 않은 쪽을 다루는 방법이 지금 것 / 새로 적용했던 것에 따라 다르다
    const others = (status.lockCandidates ?? []).filter((x) => x.gen !== c.gen).map((x) => `${x.gen}번`).join(' · ');
    let detail = '고르지 않은 데이터는 지우지 않고 직전 상태로 남깁니다.';
    if (Number.isInteger(c.keptPrevGen)) {
      const cur = (status.lockCandidates ?? []).find((x) => x.current);
      detail = c.current
        ? `지금 쓰던 데이터입니다. 직전 상태(데이터 ${c.keptPrevGen}번)는 그대로 둡니다. 새로 적용했던 데이터(${others || '없음'})는 바로 지우지 않고 내려놓았다가, PC를 다시 시작한 뒤 지금 데이터가 온전한지 확인하고 자동으로 지웁니다.`
        : `새로 적용했던 데이터입니다. 지금 쓰던 데이터(${cur ? `${cur.gen}번` : '없음'})는 직전 상태로 남기고, 그 전의 직전 상태(데이터 ${c.keptPrevGen}번)는 내려놓았다가 PC를 다시 시작한 뒤 자동으로 지웁니다.`;
    }
    const yes = await confirm({
      title: '열 데이터 고르기',
      message: `데이터 ${c.gen}번(항목 ${c.items}개, 마지막 저장 ${fmtTime(c.lastWriteAt)})으로 엽니다.`,
      detail,
    });
    if (!yes) return { ok: false, reason: 'user_canceled' };
    result = await chooseGenerationNow(c.gen);
  } else if (req.action === 'restore_key') {
    // 원래 열쇠로 되돌리기(P3-24d) — 되면 프로그램이 곧바로 다시 시작한다(창을 다시 불러오지 않는다)
    const yes = await confirm({
      title: '원래 열쇠로 되돌리기',
      message: '이 PC에 남겨 둔 열쇠 사본으로 되돌리고 프로그램을 다시 시작합니다.',
      detail: '지금 설정 파일(Local State)은 사본으로 남깁니다. 다시 시작한 뒤에도 열리지 않으면 그 사본으로 되돌리고 잠긴 채로 둡니다. '
        + '같은 PC·계정에서 인트라넷 설치본도 쓰고 있다면, 열쇠가 바뀐 뒤에 만들어진 인트라넷 설치본의 자료(장치 등록 등)를 쓸 수 없게 되어 다시 등록해야 할 수 있습니다.',
    });
    if (!yes) return { ok: false, reason: 'user_canceled' };
    return restoreKeyNow();
  } else {
    const buttons = status.lockHasArchive ? ['취소', '이전 전 원본으로 다시 시작', '빈 저장소로 시작'] : ['취소', '새로 시작'];
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', buttons, defaultId: 0, cancelId: 0,
      title: '떼어 두고 새로 시작',
      message: '잠긴 데이터를 떼어 두고 저장소를 새로 시작합니다.',
      detail: (status.lockHasArchive
        ? '잠긴 데이터는 지우지 않고 데이터 폴더의 secure-locked-… 폴더로 옮깁니다. 이전 전 평문 원본이 남아 있어, 그것으로 이전을 다시 할 수 있습니다(그 뒤에 바꾼 내용은 들어가지 않습니다).'
        : '잠긴 데이터는 지우지 않고 데이터 폴더의 secure-locked-… 폴더로 옮깁니다. 그 데이터는 이 프로그램에서 보이지 않습니다.')
        // 암호화를 쓸 수 없는 PC에서 새로 시작하면 평문 저장소로 열린다(멈춤 ② T4)
        + (status.lockedReason === 'crypto_unavailable' ? ' 이 PC에서는 암호화를 쓸 수 없어 새 저장소는 암호화 없이 저장됩니다.' : '')
        // 저장된 AI API 키도 잠긴 쪽에 함께 남는다(U5)
        + ' 새로 시작한 뒤 AI API 키를 다시 입력해야 할 수 있습니다.',
    });
    if (response === 0) return { ok: false, reason: 'user_canceled' };
    result = await detachNow({ remigrate: status.lockHasArchive && response === 1 });
  }
  if (result.ok) {
    notifyStatusIfChanged(() => state.mainWindow);
    const w = state.mainWindow;
    if (w && !w.isDestroyed()) w.webContents.reload(); // 끝나면 셸이 창을 다시 불러온다(5절)
  }
  return result;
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

  // 푸는 동작(5절 표 — 항목 단위: 다시 읽기 · 들이기 · 복구본으로 들이기 · 확인하고 버리기 / 잠김 단위: 세대 고르기 · 떼어 두고 새로 시작)
  ipc.handle('store-resolve', async (_e, request) => resolveNow(request));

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
  // 세대 전환 뒤 화면이 복원된 설정으로 localStorage 사본을 맞췄다(8절 2단계). 관찰을 켠 뒤 **셸이 직접** 창을 다시 불러온다 — 알리기 전에
  // 시작된 탐색(사용자의 새로고침 등)으로 인계가 끊겨 쓰기가 닫힌 채 남지 않게. 그 불러오기가 끝난 것을 보고 쓰기를 연다(storeRuntime)
  ipc.handle('store-settings-resynced', async () => {
    try {
      withStore(() => markSettingsResynced());
    } catch (err) {
      return { ok: false, reason: blockedReason(err) };
    }
    const win = state.mainWindow && !state.mainWindow.isDestroyed() ? state.mainWindow : null;
    if (win) setImmediate(() => { if (!win.isDestroyed()) win.webContents.reload(); });
    return { ok: true };
  });
  ipc.handle('store-save-named', async (_e, payload) => withStore((s) => { s.saveNamed(payload ?? {}); return { ok: true }; }));
}

module.exports = { registerStoreIpc };
