'use strict';
// electron/main/ipc/backup.js — 독립형 백업 채널(REFACTORING_ROADMAP Phase 3 P3-27b, 구간 B 계획 8절 · 9절)
//
// backup-export { password } — 내보내기: 막힘 확인(창을 띄우기 전) → 저장 창 → 고른 경로가 userData 아래면 거부(실제 경로로 비교) →
//   여섯 가지를 한 번의 동기 구간에서 엄격 읽기 → 백업 파일 만들기(형식·검증기 — backupFormat) → 같은 폴더의 임시 파일에 쓰고 디스크에
//   내린 뒤 **다시 읽어 인증·압축 해제·프레임 검증** → 이름 바꿔 넣기(실패해도 그 자리의 옛 백업은 그대로) → 마지막 백업 날짜.
//   평문 유지 PC에서도 된다. 비밀번호는 남기지 않는다(기록·응답·로그에 없다).
// backup-prompt-dismiss — 이전 직후 1회 안내의 [나중에](봤음은 셸 쪽).
// 가져오기 · 되돌리기 · 중단 복구는 P3-27b-2.
const fsReal = require('fs');
const path = require('path');
const { app, dialog } = require('electron');
const state = require('../state');
const { withStore } = require('./fs');
const { createAtomicFile } = require('../fs/atomicFile');
const { encodeBackup, decodeBackup, BACKUP_EXT, MIN_PASSWORD_LENGTH } = require('../backup/backupFormat');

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

module.exports = { registerBackupIpc, exportBackup, realPathLoose, isInside };
