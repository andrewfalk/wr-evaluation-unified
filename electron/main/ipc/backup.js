'use strict';
// electron/main/ipc/backup.js — 독립형 백업 채널(REFACTORING_ROADMAP Phase 3 P3-27b, 구간 B 계획 8절 · 9절)
//
// backup-export { password } — 내보내기: 막힘 확인(창을 띄우기 전) → 저장 창 → 고른 경로가 userData 아래면 거부(실제 경로로 비교) →
//   여섯 가지를 한 번의 동기 구간에서 엄격 읽기 → 백업 파일 만들기(형식·검증기 — backupFormat) → 같은 폴더의 임시 파일에 쓰고 디스크에
//   내린 뒤 **다시 읽어 인증·압축 해제·프레임 검증** → 이름 바꿔 넣기(실패해도 그 자리의 옛 백업은 그대로) → 마지막 백업 날짜.
//   평문 유지 PC에서도 된다. 비밀번호는 남기지 않는다(기록·응답·로그에 없다).
// backup-prompt-dismiss — 이전 직후 1회 안내의 [나중에](봤음은 셸 쪽).
// backup-import-prepare { password, local } — 가져오기 준비(지금 데이터를 건드리지 않는다): 막힘 확인(잠김 · 평문 유지 · 미해결 ·
//   세대 전환 중 · API 키 정리 미완료) → 열기 창 → 크기 상한 → 풀기(머리글 · 키 유도 · 인증 · 압축 해제 · 프레임 검증) → 다시 막힘 확인 →
//   새 세대에 쓰고 되읽어 대조 → 준비 완료 목록(PREPARED). 돌려주는 것: 세대 번호 · 종류별 개수 · 파일 이름.
// backup-import-apply { gen, local } — 화면이 미저장 초안·요약을 확인한 뒤: 같은 막힘 확인 → 세대 전환(쓰기 관문을 닫고 포인터 한 번 →
//   ACTIVE). 직전 상태가 이미 있고 저장소가 스스로 내려놓을 수 없으면 셸이 확인 창(취소가 기본)을 띄워 지우기를 묻는다.
// backup-import-discard { gen } — 이 실행이 준비하고 적용하지 않은 세대를 지운다(취소).
// backup-revert { local } — 직전 상태로 되돌리기(gen ↔ prevGen 맞바꿈, 어느 쪽도 지우지 않는다).
// 전환 뒤에는 화면이 설정을 맞추고(store-settings-resynced) 다시 불러온 것을 셸이 본 뒤에만 쓰기가 열린다(storeRuntime).
// backup-generations — 적용되지 않은 세대(앞선 실행이 남긴 준비분 · 복구 원천)의 목록(P3-27b-3). 준비분은 backup-import-apply로 연다.
// backup-generation-discard { gen } — 적용되지 않은 세대를 지운다(셸 확인 창 — 취소가 기본).
// backup-recover-item { gen, kind, id } — 복구 원천의 항목 하나를 지금 데이터에 새 저장 목록으로 더한다(있는 것을 바꾸지 않는다).
// backup-previous-discard — 직전 상태 바로 지우기(사용자 결정 B, 셸 확인 창 — 지금 세대가 온전할 때만).
const fsReal = require('fs');
const path = require('path');
const { app, dialog } = require('electron');
const state = require('../state');
const { withStore } = require('./fs');
const { createAtomicFile } = require('../fs/atomicFile');
const { encodeBackup, decodeBackup, BACKUP_EXT, MIN_PASSWORD_LENGTH, LIMITS } = require('../backup/backupFormat');
const { getAiKeyStore, getStoreFacade, notifyStatusIfChanged } = require('../fs/storeRuntime');

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** 거부(STORE_BLOCKED)는 사유로 돌려준다 */
function blockedReason(err) {
  if (err?.code === 'STORE_BLOCKED') return err.blockCode || 'locked';
  return null;
}

/**
 * 실제 경로(있는 데까지 realpath, 없는 뒷부분은 그대로 잇는다) — 바로가기·정션·대소문자로 userData 안을 가리키는 것을 같은 경로로 본다.
 * @param {string} p
 * @param {typeof import('fs')} fs
 */
function realPathLoose(p, fs) {
  let cur = path.resolve(p);
  const tail = [];
  for (;;) {
    try {
      return path.join((fs.realpathSync.native ?? fs.realpathSync)(cur), ...tail);
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
      const parent = path.dirname(cur);
      if (parent === cur) return path.join(cur, ...tail);
      tail.unshift(path.basename(cur));
      cur = parent;
    }
  }
}

/** child가 parent 아래(같은 경로 포함)인가 — Windows는 대소문자를 가리지 않는다 */
function isInside(child, parent) {
  const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  const rel = path.relative(norm(parent), norm(child));
  // 위로 올라가는 것은 정확히 '..' 또는 '..' + 구분자로 시작할 때만이다('..backups' 같은 하위 폴더 이름은 안쪽이다)
  const up = rel === '..' || rel.startsWith(`..${path.sep}`) || rel.startsWith('../');
  return !up && !path.isAbsolute(rel);
}

function defaultFileName(now) {
  const d = new Date(now);
  const pad = (n) => String(n).padStart(2, '0');
  return `wr-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}${BACKUP_EXT}`;
}

/**
 * 내보내기 본체(시험은 의존성을 주입한다).
 * @param {{ password?: unknown }} request
 * @param {{ fs?: typeof import('fs'), now?: () => number, userDataDir: string, documentsDir?: string,
 *           showSaveDialog: (opts: object) => Promise<{ canceled: boolean, filePath?: string }>,
 *           confirmOverwrite: (fileName: string) => Promise<boolean> }} deps
 */
async function exportBackup(request, deps) {
  const fs = deps.fs ?? fsReal;
  const now = deps.now ?? (() => Date.now());
  if (!isObj(request) || typeof request.password !== 'string') return { ok: false, reason: 'bad_request' };
  const { password } = request;
  if ([...password].length < MIN_PASSWORD_LENGTH) return { ok: false, reason: 'weak_password' };

  let why;
  try { why = withStore((s) => s.backupPreflight()); } catch (err) { why = blockedReason(err); if (!why) throw err; }
  if (why) return { ok: false, reason: why }; // 창을 띄우지 않는다

  const picked = await deps.showSaveDialog({
    title: '백업 파일 저장',
    defaultPath: path.join(deps.documentsDir ?? '', defaultFileName(now())),
    filters: [{ name: '백업 파일', extensions: [BACKUP_EXT.slice(1)] }],
    properties: ['showOverwriteConfirmation'],
  });
  if (!picked || picked.canceled || !picked.filePath) return { ok: false, reason: 'user_canceled' };
  let target = picked.filePath;
  if (path.extname(target).toLowerCase() !== BACKUP_EXT) {
    target += BACKUP_EXT; // 확장자는 셸이 정한다
    // 저장 창이 덮어쓰기를 물은 것은 확장자를 붙이기 전의 경로다 — 붙인 경로에 파일이 있으면 따로 묻는다(아니면 그대로 둔다)
    let exists;
    try { exists = fs.existsSync(target); } catch { exists = true; }
    if (exists && !(await deps.confirmOverwrite(path.basename(target)))) return { ok: false, reason: 'user_canceled' };
  }

  // Local State · 장치 키 · 저장소 파일을 덮어쓰지 않게 userData 아래 어디든 거부한다(실제 경로로 비교)
  let realTarget;
  let realUserData;
  try {
    realTarget = realPathLoose(target, fs);
    realUserData = realPathLoose(deps.userDataDir, fs);
  } catch (err) {
    return { ok: false, reason: 'path_unreadable', detail: err?.code || 'EIO' };
  }
  if (isInside(realTarget, realUserData)) return { ok: false, reason: 'inside_user_data' };

  // 여섯 가지를 한 번의 동기 구간에서(그 사이 쓰기가 끼어들 수 없다)
  let entries;
  try {
    entries = withStore((s) => s.backupSnapshot());
  } catch (err) {
    const r = blockedReason(err);
    if (r) return { ok: false, reason: r };
    throw err;
  }

  let file;
  try {
    file = encodeBackup({ entries, password });
  } catch (err) {
    if (err?.code === 'BACKUP_FORMAT') return { ok: false, reason: err.reason === 'too_large' ? 'too_large' : 'invalid', detail: err.detail ?? err.reason };
    throw err;
  }

  // 같은 폴더의 임시 파일 → 디스크에 내림 → 다시 읽어 풀어 본다(내보낼 수 있었던 파일은 가져올 수 있다) → 이름 바꿔 넣기
  const atomic = createAtomicFile({ fs });
  try {
    atomic.writeAtomic(realTarget, file, {
      verify: (written) => {
        const d = decodeBackup(written, password);
        return d.ok && d.entries.length === entries.length;
      },
    });
  } catch (err) {
    if (err?.code === 'VERIFY') return { ok: false, reason: 'verify_failed' };
    // 이름을 바꾼 뒤 마지막 디스크 내림이 실패한 경우(err.renamed)도 확정을 장담할 수 없으므로 날짜를 남기지 않는다
    return { ok: false, reason: 'write_failed', detail: err?.code || 'EIO' };
  }

  const at = now();
  try {
    withStore((s) => s.recordBackup(at));
  } catch (err) {
    // 파일은 만들었다 — 날짜를 못 남긴 것만 알린다(잠긴 사이 등)
    if (blockedReason(err)) return { ok: true, fileName: path.basename(realTarget), at, recorded: false };
    throw err;
  }
  return { ok: true, fileName: path.basename(realTarget), at, recorded: true };
}

/**
 * 가져오기·되돌리기를 할 수 있는가(8절 1단계 · 멈춤 ② 넘김): 잠김 · 평문 유지(가져오기 없음 — 사용자 결정 C) · 미해결 · 세대 전환 중 ·
 * API 키 정리가 끝나지 않음(aiKeyStore.cleanupDone — 옛 키가 설정 사본에 남은 채 세대를 바꾸지 않는다). 사유 또는 null.
 * @param {unknown} local  화면의 localStorage에 남은 옛 키 값({ gemini?, claude? })
 */
function switchBlockReason(local) {
  const s = getStoreFacade();
  if (s.mode === 'locked') return 'locked';
  if (s.mode !== 'encrypted') return 'plain_mode';
  const st = s.status();
  if (st.unresolved.length) return 'unresolved';
  if (st.writable.gate !== 'open' || st.writable.reloadPending) return 'write_gate';
  // 키 저장소를 읽지 못하면 예외로 끝내지 않고 사유로(U6 — 설정 › AI의 [키 저장소 비우기]로 풀린다)
  try {
    if (!getAiKeyStore().cleanupDone(isObj(local) ? local : {})) return 'key_cleanup_pending';
  } catch (err) {
    const r = blockedReason(err);
    if (r === 'locked') return 'locked';
    return r === 'secrets_unreadable' || r === 'secrets_missing' ? 'key_store_unreadable' : 'key_cleanup_pending';
  }
  return null;
}
const DECODE_REASONS = new Set(['too_large', 'not_backup', 'unsupported_version', 'kdf_params', 'auth', 'invalid']);

/**
 * 가져오기 준비(시험은 의존성을 주입한다).
 * @param {{ password?: unknown, local?: unknown }} request
 * @param {{ fs?: typeof import('fs'), now?: () => number,
 *           showOpenDialog: (opts: object) => Promise<{ canceled: boolean, filePaths?: string[] }> }} deps
 */
async function prepareImport(request, deps) {
  const fs = deps.fs ?? fsReal;
  const now = deps.now ?? (() => Date.now());
  if (!isObj(request) || typeof request.password !== 'string' || request.password.length === 0) return { ok: false, reason: 'bad_request' };
  let why = switchBlockReason(request.local);
  if (why) return { ok: false, reason: why }; // 창을 띄우지 않는다

  const picked = await deps.showOpenDialog({
    title: '백업 파일 열기',
    filters: [{ name: '백업 파일', extensions: [BACKUP_EXT.slice(1)] }],
    properties: ['openFile'],
  });
  const file = picked && !picked.canceled && Array.isArray(picked.filePaths) ? picked.filePaths[0] : null;
  if (!file) return { ok: false, reason: 'user_canceled' };

  let buf;
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return { ok: false, reason: 'not_backup' };
    if (st.size > LIMITS.fileBytes) return { ok: false, reason: 'too_large' };
    buf = fs.readFileSync(file);
  } catch (err) {
    return { ok: false, reason: 'read_failed', detail: err?.code || 'EIO' };
  }
  const d = decodeBackup(buf, request.password);
  if (!d.ok) return { ok: false, reason: DECODE_REASONS.has(d.reason) ? d.reason : 'invalid' }; // 인증 실패 사유는 하나(auth)

  why = switchBlockReason(request.local); // 창·키 유도를 기다리는 사이 바뀌었을 수 있다
  if (why) return { ok: false, reason: why };
  const counts = d.manifest.counts;
  const fileName = path.basename(file);
  let gen;
  try {
    gen = getStoreFacade().gens.prepare(d.entries.map((e) => ({ kind: e.kind, id: e.id, text: e.text })), { source: 'backup', fileName, preparedAt: now(), counts });
  } catch (err) {
    const r = blockedReason(err);
    if (r) return { ok: false, reason: r };
    return { ok: false, reason: 'prepare_failed', detail: err?.code || 'EIO' };
  }
  return { ok: true, gen, fileName, counts };
}

/**
 * 가져오기 적용. 직전 상태를 지워야 하면 confirmDiscardPrevious로 묻는다.
 * @param {{ gen?: unknown, local?: unknown }} request
 * @param {{ confirmDiscardPrevious: () => Promise<boolean>, getMainWindow?: () => object|null }} deps
 */
async function applyImport(request, deps) {
  if (!isObj(request) || !Number.isInteger(request.gen)) return { ok: false, reason: 'bad_request' };
  const why = switchBlockReason(request.local);
  if (why) return { ok: false, reason: why };
  const run = (discardPrevious) => {
    try {
      getStoreFacade().gens.apply(request.gen, { discardPrevious });
      return { ok: true };
    } catch (err) {
      const r = blockedReason(err);
      if (r) return { ok: false, reason: r };
      throw err;
    } finally {
      notifyStatusIfChanged(deps.getMainWindow ?? (() => null));
    }
  };
  let r = run(false);
  if (r.ok || r.reason !== 'previous_exists') return r;
  if (!(await deps.confirmDiscardPrevious())) return { ok: false, reason: 'user_canceled' };
  const again = switchBlockReason(request.local); // 확인 창을 기다리는 사이 바뀌었을 수 있다
  if (again) return { ok: false, reason: again };
  r = run(true);
  return r;
}

function revertNow(request, deps = {}) {
  if (request !== undefined && request !== null && !isObj(request)) return { ok: false, reason: 'bad_request' };
  const why = switchBlockReason(request?.local);
  if (why) return { ok: false, reason: why };
  try {
    getStoreFacade().gens.revert();
    return { ok: true };
  } catch (err) {
    const r = blockedReason(err);
    if (r) return { ok: false, reason: r };
    throw err;
  } finally {
    notifyStatusIfChanged(deps.getMainWindow ?? (() => null));
  }
}

function discardImport(request) {
  if (!isObj(request) || !Number.isInteger(request.gen)) return { ok: false, reason: 'bad_request' };
  try {
    getStoreFacade().gens.discardPrepared(request.gen);
    return { ok: true };
  } catch (err) {
    const r = blockedReason(err);
    if (r) return { ok: false, reason: r };
    throw err;
  }
}

/** STORE_BLOCKED를 사유로 바꿔 부른다 */
function guarded(fn) {
  try {
    return fn();
  } catch (err) {
    const r = blockedReason(err);
    if (r) return { ok: false, reason: r };
    throw err;
  }
}

/**
 * 적용되지 않은 세대를 지운다 — 셸 확인 창을 거친다.
 * @param {{ gen?: unknown }} request
 * @param {{ confirmDiscard: (info: { gen: number, kind: 'prepared'|'recovery' }) => Promise<boolean>, getMainWindow?: () => object|null }} deps
 */
async function discardGeneration(request, deps) {
  if (!isObj(request) || !Number.isInteger(request.gen)) return { ok: false, reason: 'bad_request' };
  const inv = guarded(() => ({ ok: true, inv: getStoreFacade().gens.inventory() }));
  if (!inv.ok) return inv;
  const kind = inv.inv.prepared.some((p) => p.gen === request.gen) ? 'prepared' : inv.inv.recovery.some((r) => r.gen === request.gen) ? 'recovery' : null;
  if (!kind) return { ok: false, reason: 'not_unapplied' };
  if (!(await deps.confirmDiscard({ gen: request.gen, kind }))) return { ok: false, reason: 'user_canceled' };
  const r = guarded(() => { getStoreFacade().gens.discardUnapplied(request.gen); return { ok: true }; });
  notifyStatusIfChanged(deps.getMainWindow ?? (() => null));
  return r;
}

function recoverItem(request, deps = {}) {
  if (!isObj(request) || !Number.isInteger(request.gen) || typeof request.kind !== 'string' || (request.id !== undefined && request.id !== null && typeof request.id !== 'string')) {
    return { ok: false, reason: 'bad_request' };
  }
  const r = guarded(() => ({ ok: true, added: getStoreFacade().gens.recoverItem(request.gen, request.kind, request.id ?? null) }));
  notifyStatusIfChanged(deps.getMainWindow ?? (() => null));
  return r;
}

/**
 * 직전 상태 바로 지우기 — 셸 확인 창을 거친다.
 * @param {{ confirmDiscard: (info: { at: string|null }) => Promise<boolean>, getMainWindow?: () => object|null }} deps
 */
async function discardPreviousNow(deps) {
  const st = guarded(() => ({ ok: true, status: getStoreFacade().status() }));
  if (!st.ok) return st;
  if (st.status.mode === 'locked') return { ok: false, reason: 'locked' };
  if (!st.status.previous) return { ok: false, reason: 'no_previous' };
  const expected = st.status.previous.gen; // 확인 창에 보인 그 세대(창을 기다리는 사이 바뀌면 저장소가 거부한다)
  if (!(await deps.confirmDiscard({ at: st.status.previous.at ?? null }))) return { ok: false, reason: 'user_canceled' };
  const r = guarded(() => ({ ok: true, gen: getStoreFacade().gens.discardPrevious(expected) }));
  notifyStatusIfChanged(deps.getMainWindow ?? (() => null));
  return r;
}

const mainWin = () => (state.mainWindow && !state.mainWindow.isDestroyed() ? state.mainWindow : null);

/** @param {{ handle: Function }} ipc  등록 관문(createIpc) */
function registerBackupIpc(ipc) {
  ipc.handle('backup-export', async (_e, request) => exportBackup(request, {
    userDataDir: app.getPath('userData'),
    documentsDir: (() => { try { return app.getPath('documents'); } catch { return ''; } })(),
    showSaveDialog: (opts) => dialog.showSaveDialog(mainWin(), opts),
    confirmOverwrite: async (fileName) => {
      const { response } = await dialog.showMessageBox(mainWin(), {
        type: 'warning', buttons: ['취소', '바꾸기'], defaultId: 0, cancelId: 0,
        title: '백업 파일 저장', message: `${fileName} 파일이 이미 있습니다. 바꿀까요?`,
      });
      return response === 1;
    },
  }));
  ipc.handle('backup-import-prepare', async (_e, request) => prepareImport(request, {
    showOpenDialog: (opts) => dialog.showOpenDialog(mainWin(), opts),
  }));
  ipc.handle('backup-import-apply', async (_e, request) => applyImport(request, {
    getMainWindow: mainWin,
    confirmDiscardPrevious: async () => {
      const { response } = await dialog.showMessageBox(mainWin(), {
        type: 'warning', buttons: ['취소', '지우고 가져오기'], defaultId: 0, cancelId: 0,
        title: '백업 가져오기',
        message: '보관 중인 직전 상태를 지우고 가져옵니다.',
        detail: '되돌리기용으로 보관한 직전 상태는 한 벌만 둘 수 있습니다. 계속하면 그것을 지우고, 지금 데이터를 새 직전 상태로 보관합니다.',
      });
      return response === 1;
    },
  }));
  ipc.handle('backup-import-discard', async (_e, request) => discardImport(request));
  ipc.handle('backup-revert', async (_e, request) => revertNow(request, { getMainWindow: mainWin }));
  ipc.handle('backup-generations', async () => guarded(() => ({ ok: true, ...getStoreFacade().gens.inventory() })));
  ipc.handle('backup-generation-discard', async (_e, request) => discardGeneration(request, {
    getMainWindow: mainWin,
    confirmDiscard: async ({ kind }) => {
      const { response } = await dialog.showMessageBox(mainWin(), {
        type: 'warning', buttons: ['취소', '지우기'], defaultId: 0, cancelId: 0,
        title: '남은 데이터 지우기',
        message: kind === 'prepared' ? '적용하지 않은 가져오기 준비분을 지웁니다.' : '정본으로 열 수 없는 남은 데이터(복구 원천)를 지웁니다.',
        detail: '지금 쓰는 데이터와 직전 상태는 그대로입니다. 지운 것은 되살릴 수 없습니다.',
      });
      return response === 1;
    },
  }));
  ipc.handle('backup-recover-item', async (_e, request) => recoverItem(request, { getMainWindow: mainWin }));
  ipc.handle('backup-previous-discard', async () => discardPreviousNow({
    getMainWindow: mainWin,
    confirmDiscard: async () => {
      const { response } = await dialog.showMessageBox(mainWin(), {
        type: 'warning', buttons: ['취소', '지우기'], defaultId: 0, cancelId: 0,
        title: '직전 상태 지우기',
        message: '되돌리기용으로 보관한 직전 상태를 지웁니다.',
        detail: '지운 뒤에는 되돌릴 수 없습니다. 지금 쓰는 데이터는 그대로입니다.',
      });
      return response === 1;
    },
  }));
  ipc.handle('backup-prompt-dismiss', async () => {
    try {
      withStore((s) => s.dismissBackupPrompt());
      return { ok: true };
    } catch (err) {
      const r = blockedReason(err);
      if (r) return { ok: false, reason: r };
      throw err;
    }
  });
}

module.exports = { registerBackupIpc, exportBackup, prepareImport, applyImport, revertNow, discardImport, discardGeneration, recoverItem, discardPreviousNow, realPathLoose, isInside };
