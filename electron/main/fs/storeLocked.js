'use strict';
// electron/main/fs/storeLocked.js — 잠긴 저장소의 푸는 동작(REFACTORING_ROADMAP Phase 3 P3-24c-3, 구간 B 계획 5절 표)
//
// 잠긴 동안에는 저장소에 쓰지 않는다. 여기의 동작은 저장소 잠금(store.lock)을 잡고 상태 파일·세대 폴더를 옮기기만 하며, 끝나면 부른 쪽이
// 저장소를 다시 준비한다(storeRuntime.reopenStandaloneStore).
//   - 세대 고르기(store_ambiguous): ACTIVE가 있고 내려놓지 않은 세대 가운데 하나를 고른다 — chooseGeneration(P3-23d)
//   - 떼어 두고 새로 시작(그 밖의 잠김): secure\ · 상태 파일 두 개 · (있으면) plain-archive\를 secure-locked-<표시>\로 옮긴다(자동 삭제 없음).
//     보관 원본이 있으면 사용자가 고르면 그것을 옛 경로로 되살려(복사) 4절의 이전을 다시 한다
// 복구 원천(정본이 될 수 없는 세대)에서 들이기는 그런 세대를 만드는 가져오기(P3-27b)와 함께 한다.
const path = require('path');
const { chooseGeneration, keptPreviousGen } = require('./storeFacade');
const { acquireStoreLock } = require('./plainMigration');

/** 옛 경로의 평문 입력(4절의 이전이 읽는 것 · 평문 모드의 지연 삭제함) */
const PLAIN_INPUTS = ['saved', 'patients', 'index.json', 'autosave.json', 'settings.json', 'custom-presets.json', 'pending-delete'];

/** 떼어 두고 새로 시작할 수 있는 잠김(지나가는 잠김 · 다른 프로세스가 쓰는 중 · 개발 실행 보호는 아니다) */
const DETACHABLE = new Set(['state_unreadable', 'store_missing', 'store_ambiguous', 'crypto_unavailable', 'key_changed', 'migration_failed', 'switch_incomplete', 'prepare_failed']);

/**
 * 잠김 화면에 보일 푸는 동작과 세대 고르기의 후보(준비 때 한 번 센다 — 상태를 부를 때마다 디스크를 읽지 않게).
 * @returns {{ actions: string[], candidates: Array<{ gen: number, items: number, lastWriteAt: number|null }>, hasArchive: boolean, keyRestoreFailed: boolean }}
 */
function lockInfo({ reason, state, atomic, fs, currentKey = null }) {
  const actions = reason === 'dev_default_userdata' ? [] : ['retry'];
  let keyRestoreFailed = false;
  if (reason === 'key_changed') {
    // 원래 열쇠로 되돌리기(P3-24d) — 열쇠 사본이 있고 지금 열쇠와 다르고 같은 사본으로 앞서 실패하지 않았을 때
    const k = keyRestoreInfo({ state, atomic, currentKey });
    if (k.available) actions.push('restore_key');
    keyRestoreFailed = k.failedBefore;
  }
  let candidates = [];
  if (reason === 'store_ambiguous') {
    candidates = listCandidates({ state, atomic, fs });
    if (candidates.length >= 1) actions.push('choose_generation');
  }
  if (DETACHABLE.has(reason)) actions.push('detach');
  // 원본으로 다시 시작은 되살릴 원본이 하나라도 있을 때만(멈춤 ② T4). 보관 목록을 읽지 못하면 있다고 보고 묻는다(떼어 두기가 그 자리에서 거부)
  let hasArchive = false;
  try { hasArchive = countRestorable({ state, atomic }) > 0; } catch { hasArchive = true; }
  return { actions, candidates, hasArchive, keyRestoreFailed };
}

/** 되살릴 수 있는 보관 원본인가(지우지 않았고 · 바뀐 것으로 판명되지 않았고 · 옛 경로가 데이터 폴더 아래의 상대 경로) */
function restorableEntry(e) {
  if (!e || e.deletedAt || e.stray || e.resolvedAt || typeof e.srcRel !== 'string') return false;
  return e.srcRel.split('/').every((p) => p && p !== '.' && p !== '..' && !/[\\:]/.test(p));
}
/** 되살릴 원본의 수 — 목록이 없으면 0, 읽지 못하면 던진다 */
function countRestorable({ state, atomic }) {
  const r = atomic.readStrict(state.paths.archiveManifest);
  if (r.state === 'absent') return 0;
  if (r.state !== 'ok') throw new Error('manifest unreadable');
  const m = JSON.parse(r.data.toString('utf8'));
  if (!m || typeof m.items !== 'object' || m.items === null) throw new Error('manifest shape');
  let n = 0;
  for (const [key, e] of Object.entries(m.items)) {
    if (!restorableEntry(e)) continue;
    if (atomic.existsStrict(path.join(state.paths.dataDir, ...key.split('/')))) n += 1;
  }
  return n;
}

/** 세대 고르기의 후보 — ACTIVE가 있고 내려놓지 않은 세대, 세대마다 항목 수와 마지막 쓴 때 */
function listCandidates({ state, atomic, fs }) {
  const lg = state.listGens();
  if (lg.state !== 'ok') return [];
  const pr = state.readPointer();
  const pointer = pr.state === 'ok' ? pr.pointer : null;
  const retired = new Set(pointer ? pointer.retired : []);
  const keptPrev = keptPreviousGen(pointer, lg.gens); // 직전 상태가 있으면 그것은 후보가 아니다(U4 — chooseGeneration과 같은 판정)
  const out = [];
  for (const g of lg.gens) {
    if (!g.active || retired.has(g.n) || g.n === keptPrev) continue;
    const dir = state.paths.genDir(g.n);
    let items = 0;
    let last = null;
    const see = (p) => { try { const m = fs.statSync(p).mtimeMs; if (last === null || m > last) last = m; } catch { /* 없음 */ } };
    for (const sub of ['saved', 'patients']) {
      const l = atomic.listDir(path.join(dir, sub));
      if (l.state !== 'ok') continue;
      for (const n of l.names) if (n.endsWith('.enc')) { items += 1; see(path.join(dir, sub, n)); }
    }
    for (const n of ['index.enc', 'autosave.enc', 'settings.enc', 'custom-presets.enc']) see(path.join(dir, n));
    // 직전 상태가 있을 때만(U4): current = 포인터가 가리키는 지금 세대인가 · keptPrevGen = 그대로 둘 직전 상태(확인 창 문구가 다르다)
    out.push({ gen: g.n, items, lastWriteAt: last === null ? null : Math.round(last), ...(keptPrev !== null ? { current: pointer.gen === g.n, keptPrevGen: keptPrev } : {}) });
  }
  return out;
}

/** 저장소 잠금을 잡고 fn을 한다(잡지 못하면 store_busy) */
function withStoreLock(env, fn) {
  const lock = acquireStoreLock({
    atomic: env.atomic, fs: env.fs, lockPath: env.state.paths.lock, pid: env.pid, isPidAlive: env.isPidAlive,
    packaged: env.packaged, ownsUserData: env.ownsUserData,
  });
  if (!lock.acquired) return { ok: false, reason: 'store_busy' };
  try {
    return fn();
  } finally {
    lock.release();
  }
}

/** 세대 고르기(store_ambiguous) — 저장소 잠금을 잡고 부른다(P3-24b 넘김) */
function chooseGenerationLocked(env, gen) {
  if (!Number.isInteger(gen) || gen < 1) return { ok: false, reason: 'bad_request' };
  return withStoreLock(env, () => {
    try {
      const r = chooseGeneration({ state: env.state, gen, now: env.now, uptimeMs: env.uptimeMs, hrMs: env.hrMs });
      return { ok: true, action: 'choose_generation', ...r };
    } catch (err) {
      if (err?.code === 'STORE_BLOCKED') return { ok: false, reason: err.blockCode };
      throw err;
    }
  });
}

/**
 * 떼어 두고 새로 시작 — 잠긴 저장소(secure\ · 상태 파일 · 보관 폴더)와 옛 경로에 남은 평문 입력을 지우지 않고 secure-locked-<표시>\로
 * 옮긴다. remigrate면 평문 입력을 옮긴 뒤 보관 원본(지우지 않았고 · 바뀐 것으로 판명되지 않은 것)을 옛 경로로 복사해 다음 준비가
 * 이전을 다시 한다(그 원본만 — 옛 경로에 파일이 있으면 덮지 않는다).
 * @returns {{ ok: true, action: 'detach', movedTo: string, restored: number } | { ok: false, reason: string }}
 */
function detachLocked(env, { remigrate = false } = {}) {
  const { state, atomic, fs } = env;
  const dataDir = state.paths.dataDir;
  return withStoreLock(env, () => {
    const name = `secure-locked-${env.now()}`;
    const target = path.join(dataDir, name);
    if (atomic.existsStrict(target)) return { ok: false, reason: 'target_exists' };
    // 보관 목록을 읽지 못해 거부할 것이면 아무것도 옮기기 전에 거부한다(멈춤 ② T4)
    let manifest = null;
    if (remigrate && env.archive) {
      const mr = env.archive.readManifest();
      if (mr.state === 'unreadable') return { ok: false, reason: 'archive_unreadable' };
      if (mr.state === 'ok') manifest = mr.manifest;
    }
    // 되살릴 보관 원본은 옮기기 전에 고른다 — 보관 파일이 없는 항목은 건너뛴다(U6 — 옮긴 뒤에 던지지 않게). 존재 확인 오류는 여기서 던진다
    const restores = Object.entries(manifest?.items ?? {}).filter(([key, e]) => restorableEntry(e) && atomic.existsStrict(path.join(dataDir, ...key.split('/'))));
    atomic.ensureDir(target);
    // 옛 경로에 남은 평문 입력(이전 뒤 새로 생긴 평문 · 평문 지연 삭제함)을 먼저 떼어 둔다 — 남기면 다음 준비가 사용자가 들이지 않은
    // 항목을 다시 이전한다(P3-24c-3 검토). 다시 이전하는 것은 아래에서 되살리는 보관 원본뿐이다
    for (const rel of PLAIN_INPUTS) atomic.moveAside(path.join(dataDir, rel), path.join(target, 'plain-inputs', rel));
    let restored = 0;
    for (const [key, e] of restores) {
      const dest = path.join(dataDir, ...e.srcRel.split('/'));
      if (atomic.existsStrict(dest)) continue; // 옛 경로의 지금 파일을 덮지 않는다(같은 경로의 원본은 한 번만)
      atomic.ensureDir(path.dirname(dest));
      fs.copyFileSync(path.join(dataDir, ...key.split('/')), dest, fs.constants.COPYFILE_EXCL);
      restored += 1;
    }
    // 옮기는 순서: 세대 폴더 → 메타 → 포인터 → 보관 폴더(멈춤 ② T4). 어디서 끊겨도 다음 준비가 잠그고(포인터가 남거나 보관 목록이 남아
    // 이력으로 보인다) 다시 떼어 둘 수 있다 — 보관 폴더는 맨 뒤라 끊겨도 원본으로 다시 시작을 계속 고를 수 있고, 메타가 포인터보다
    // 먼저라 옛 메타가 새 저장소로 이어지지 않는다
    const moves = [['secure', state.paths.secureDir], ['store-meta.json', state.paths.meta], ['store-pointer.json', state.paths.pointer], ['plain-archive', state.paths.archiveDir]];
    for (const [rel, src] of moves) atomic.moveAside(src, path.join(target, rel));
    return { ok: true, action: 'detach', movedTo: name, restored };
  });
}

// ── 열쇠 사본과 원래 열쇠로 되돌리기(3절 · 5절 — 멈춤 ①의 사용자 결정 M, P3-24d) ───────────────────────────────────
// 실측(scripts/dev/keyrestore-probe.cjs, Electron 22): Local State의 열쇠 칸을 되써 넣으면 앱이 꺼진 동안이든 실행 중에 쓰고
// quit · exit · 강제 종료 · relaunch로 끝내든 다음 시작에서 그 열쇠가 남고 옛 암호문이 풀렸다. 되써 넣은 직후 relaunch + exit로 끝낸다
// (바탕 프로그램이 Local State의 다른 칸을 바꿔 다시 쓰는 틈을 줄인다).
const sha12 = (t) => require('crypto').createHash('sha256').update(String(t)).digest('hex').slice(0, 12);
function keyPaths(state) {
  const d = state.paths.secureDir;
  return { backup: path.join(d, 'keybackup'), pending: path.join(d, 'keyrestore-pending.json'), failed: path.join(d, 'keyrestore-failed.json') };
}
/** JSON 파일(엄격) — 없으면 null, 읽지 못하면 { unreadable: true } */
function readJsonFile(atomic, p) {
  const r = atomic.readStrict(p);
  if (r.state === 'absent') return null;
  if (r.state !== 'ok') return { unreadable: true };
  try { return JSON.parse(r.data.toString('utf8')); } catch { return { unreadable: true }; }
}

/** 열쇠 사본의 값(없거나 읽지 못하면 null) */
function readKeyBackup({ state, atomic }) {
  const j = readJsonFile(atomic, keyPaths(state).backup);
  return j && typeof j.key === 'string' ? j.key : null;
}

/**
 * 키 확인이 통과한(암호화로 열린) 시작마다 Local State의 열쇠 칸 사본을 둔다(3절 — 원칙 4의 쓰기). 값이 같으면 쓰지 않는다.
 * key는 DPAPI 형식으로 확인된 값만(storeRuntime.localStateKeyValue).
 */
function writeKeyBackupIfChanged({ state, atomic, key, now }) {
  if (typeof key !== 'string' || !key) return false;
  if (readKeyBackup({ state, atomic }) === key) return false;
  atomic.ensureDir(state.paths.secureDir);
  atomic.writeAtomic(keyPaths(state).backup, `${JSON.stringify({ v: 1, key, savedAt: now() })}\n`);
  return true;
}

/**
 * 되돌리기를 쓸 수 있는가: key_changed이고 · 열쇠 사본이 있고 · 지금 Local State의 열쇠와 다르고 · 같은 사본으로 앞서 실패하지 않았다.
 * @returns {{ available: boolean, failedBefore: boolean }}
 */
function keyRestoreInfo({ state, atomic, currentKey }) {
  const backup = readKeyBackup({ state, atomic });
  const failed = readJsonFile(atomic, keyPaths(state).failed);
  const failedBefore = !!(backup && failed && failed.backupHash === sha12(backup));
  // 앞선 되돌리기의 끝맺음이 남아 있으면(되돌림을 다시 해야 함) 새로 제안하지 않는다
  const inFlight = readJsonFile(atomic, keyPaths(state).pending) !== null;
  return { available: !!backup && backup !== currentKey && !failedBefore && !inFlight, failedBefore };
}

/**
 * 원래 열쇠로 되돌리기 — 지금 Local State를 사본으로 남기고 → 표식(keyrestore-pending)을 쓰고 → 열쇠 칸을 열쇠 사본으로 되써 넣는다.
 * 부른 쪽이 곧바로 다시 시작한다(relaunch + exit). 다음 준비가 키 확인 결과로 끝을 맺는다(finishKeyRestore).
 */
function restoreKeyLocked(env, { userDataDir }) {
  const { state, atomic, fs } = env;
  const backup = readKeyBackup({ state, atomic });
  if (!backup) return { ok: false, reason: 'no_backup' };
  return withStoreLock(env, () => {
    const p = keyPaths(state);
    const ls = path.join(userDataDir, 'Local State');
    const saved = path.join(state.paths.secureDir, `localstate-before-restore-${env.now()}.json`);
    const cur = atomic.readStrict(ls);
    if (cur.state === 'unreadable') return { ok: false, reason: 'local_state_unreadable' };
    atomic.ensureDir(state.paths.secureDir);
    if (cur.state === 'ok') atomic.writeAtomic(saved, cur.data);
    atomic.writeAtomic(p.pending, `${JSON.stringify({ v: 1, saved: cur.state === 'ok' ? path.basename(saved) : null, backupHash: sha12(backup), at: env.now() })}\n`);
    let j = {};
    if (cur.state === 'ok') { try { j = JSON.parse(cur.data.toString('utf8')); } catch { j = {}; } }
    if (!j || typeof j !== 'object' || Array.isArray(j)) j = {};
    j.os_crypt = { ...(j.os_crypt && typeof j.os_crypt === 'object' ? j.os_crypt : {}), encrypted_key: backup };
    try {
      atomic.writeAtomic(ls, JSON.stringify(j));
    } catch (err) {
      // 열쇠 칸을 바꾸지 못했다 — 적용하지 않은 시도이므로 표식을 지운다(다음 준비가 실패로 보지 않게 · P3-24d 검토)
      try { fs.rmSync(p.pending, { force: true }); } catch { /* 끝맺음이 열쇠 칸을 보고 가린다 */ }
      return { ok: false, reason: 'local_state_write_failed', code: err?.code || 'EIO' };
    }
    return { ok: true, action: 'restore_key' };
  });
}

/**
 * 준비 뒤: 되돌리기 표식이 있으면 끝을 맺는다. 열렸으면(키 확인 통과) 성공 — 표식과 실패 기록을 지운다. 여전히 key_changed면 남겨 둔
 * Local State로 되돌리고 실패 기록을 남긴다(같은 사본으로는 다시 제안하지 않는다) — 부른 쪽이 다시 시작해 되돌린 Local State로 연다.
 * @returns {'none' | 'succeeded' | 'failed' | 'not_applied' | 'left'}
 */
function finishKeyRestore(env, { userDataDir, mode, lockedReason, currentKey = null }) {
  const { state, atomic, fs } = env;
  const p = keyPaths(state);
  const pending = readJsonFile(atomic, p.pending);
  if (mode === 'encrypted') {
    // 열렸다 — 앞선 실패 기록은 더 쓸모없다
    try { fs.rmSync(p.failed, { force: true }); } catch { /* 다음에 */ }
    if (!pending) return 'none';
    fs.rmSync(p.pending, { force: true });
    return 'succeeded';
  }
  if (!pending) return 'none';
  if (lockedReason !== 'key_changed') return 'left'; // 다른 잠김 — 표식은 그대로 두고 다음에 본다
  // 표식을 읽지 못하면 되돌릴 곳을 모른다 — 지우지 않고 남긴다(잠긴 채로, 다음에 다시 본다)
  if (pending.unreadable) return 'left';
  // 열쇠 칸이 사본 값이 아니면 사본을 실제로 적용해 본 것이 아니다 — 실패로 기록하지 않고 표식만 치운다(P3-24d 검토)
  if (sha12(currentKey ?? '') !== pending.backupHash) {
    fs.rmSync(p.pending, { force: true });
    return 'not_applied';
  }
  if (pending.saved) {
    // 남겨 둔 Local State로 되돌린다 — 되돌린 뒤에만 끝을 맺는다(읽지 못하거나 쓰지 못하면 표식을 남겨 다음에 다시)
    const saved = path.join(state.paths.secureDir, path.basename(pending.saved));
    const r = atomic.readStrict(saved);
    if (r.state !== 'ok') return 'left';
    try { atomic.writeAtomic(path.join(userDataDir, 'Local State'), r.data); } catch { return 'left'; }
  }
  atomic.writeAtomic(p.failed, `${JSON.stringify({ v: 1, backupHash: pending.backupHash ?? null, at: env.now() })}\n`);
  fs.rmSync(p.pending, { force: true });
  return 'failed';
}

module.exports = {
  lockInfo, listCandidates, chooseGenerationLocked, detachLocked, DETACHABLE,
  readKeyBackup, writeKeyBackupIfChanged, keyRestoreInfo, restoreKeyLocked, finishKeyRestore,
};
