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
const { chooseGeneration } = require('./storeFacade');
const { acquireStoreLock } = require('./plainMigration');

/** 옛 경로의 평문 입력(4절의 이전이 읽는 것 · 평문 모드의 지연 삭제함) */
const PLAIN_INPUTS = ['saved', 'patients', 'index.json', 'autosave.json', 'settings.json', 'custom-presets.json', 'pending-delete'];

/** 떼어 두고 새로 시작할 수 있는 잠김(지나가는 잠김 · 다른 프로세스가 쓰는 중 · 개발 실행 보호는 아니다) */
const DETACHABLE = new Set(['state_unreadable', 'store_missing', 'store_ambiguous', 'crypto_unavailable', 'key_changed', 'migration_failed', 'switch_incomplete', 'prepare_failed']);

/**
 * 잠김 화면에 보일 푸는 동작과 세대 고르기의 후보(준비 때 한 번 센다 — 상태를 부를 때마다 디스크를 읽지 않게).
 * @returns {{ actions: string[], candidates: Array<{ gen: number, items: number, lastWriteAt: number|null }>, hasArchive: boolean }}
 */
function lockInfo({ reason, state, atomic, fs }) {
  const actions = reason === 'dev_default_userdata' ? [] : ['retry'];
  let candidates = [];
  if (reason === 'store_ambiguous') {
    candidates = listCandidates({ state, atomic, fs });
    if (candidates.length >= 1) actions.push('choose_generation');
  }
  if (DETACHABLE.has(reason)) actions.push('detach');
  let hasArchive = false;
  try { hasArchive = state.archiveManifestExists(); } catch { hasArchive = true; } // 모르면 있다고 보고 묻는다
  return { actions, candidates, hasArchive };
}

/** 세대 고르기의 후보 — ACTIVE가 있고 내려놓지 않은 세대, 세대마다 항목 수와 마지막 쓴 때 */
function listCandidates({ state, atomic, fs }) {
  const lg = state.listGens();
  if (lg.state !== 'ok') return [];
  const pr = state.readPointer();
  const retired = new Set(pr.state === 'ok' ? pr.pointer.retired : []);
  const out = [];
  for (const g of lg.gens) {
    if (!g.active || retired.has(g.n)) continue;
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
    out.push({ gen: g.n, items, lastWriteAt: last === null ? null : Math.round(last) });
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
    atomic.ensureDir(target);
    // 옛 경로에 남은 평문 입력(이전 뒤 새로 생긴 평문 · 평문 지연 삭제함)을 먼저 떼어 둔다 — 남기면 다음 준비가 사용자가 들이지 않은
    // 항목을 다시 이전한다(P3-24c-3 검토). 다시 이전하는 것은 아래에서 되살리는 보관 원본뿐이다
    for (const rel of PLAIN_INPUTS) atomic.moveAside(path.join(dataDir, rel), path.join(target, 'plain-inputs', rel));
    let restored = 0;
    if (remigrate && env.archive) {
      const mr = env.archive.readManifest();
      if (mr.state === 'unreadable') return { ok: false, reason: 'archive_unreadable' };
      if (mr.state === 'ok') {
        for (const [key, e] of Object.entries(mr.manifest.items)) {
          if (e.deletedAt || e.stray || e.resolvedAt || typeof e.srcRel !== 'string') continue;
          const parts = e.srcRel.split('/');
          if (!parts.every((p) => p && p !== '.' && p !== '..' && !/[\\:]/.test(p))) continue;
          const dest = path.join(dataDir, ...parts);
          if (atomic.existsStrict(dest)) continue; // 옛 경로의 지금 파일을 덮지 않는다
          atomic.ensureDir(path.dirname(dest));
          fs.copyFileSync(path.join(dataDir, ...key.split('/')), dest, fs.constants.COPYFILE_EXCL);
          restored += 1;
        }
      }
    }
    // 세대 폴더를 먼저, 상태 파일은 그 뒤에(중간에 끊기면 다음 준비가 store_missing으로 잠근다 — 다시 떼어 둘 수 있다)
    const moves = [['secure', state.paths.secureDir], ['plain-archive', state.paths.archiveDir], ['store-pointer.json', state.paths.pointer], ['store-meta.json', state.paths.meta]];
    for (const [rel, src] of moves) atomic.moveAside(src, path.join(target, rel));
    return { ok: true, action: 'detach', movedTo: name, restored };
  });
}

module.exports = { lockInfo, listCandidates, chooseGenerationLocked, detachLocked, DETACHABLE };
