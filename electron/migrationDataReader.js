'use strict';
// migrationDataReader.js — 인트라넷 이관용 로컬 데이터 읽기(계획 정본 10절, P3-26a). 인트라넷 셸이 부른다. 읽기만 한다.
//
// 독립형 저장소(electron/main/fs/)와 **같은 시작 판정**(storeState.decideStart)을 읽기 전용으로 한 뒤 분기를 고른다:
//   - 평문(암호화 이력이 전혀 없을 때만): 올릴 것(저장 목록 · 목록 · 목록이 가리키는 환자 · 자동저장 · 프리셋)을 엄격하게 읽고 목록 대조까지
//     통과하면 데이터 + storeFormat:'plain'. 올리지 않는 파일(목록 밖 환자 · 설정)이 깨져 있어도 막지 않는다(U1 — 구간 B 최종 확인)
//   - 암호화(정본 전환 committed·done): 키 확인 → 전체 검증 → 정합 검사(옛 경로 평문) → 목록 대조를 통과하면 데이터 + storeFormat:'encrypted'
//   - 그 밖은 전체를 막는다: { …빈 값, blocked:true, reason:'store_migrating'|'store_unresolved'|'store_locked', items } — 일부만 내주지 않는다
// 데이터 읽기는 독립형의 이관 스냅샷(storeFacade.migrationSnapshot — store-migration-snapshot 채널)과 같은 코드다.
// 설정(settings)은 돌려주지 않는다(API 키가 실리지 않게). 남은 임시 파일·잠금 파일을 고치거나 지우지 않는다 — 독립형의 다음 시작이 한다.
//
// patients/는 index.json이 가리키는 것만 읽는다(정리되지 않은 옛 파일이 서버에서 되살아나지 않게).
const fsReal = require('fs');
const path = require('path');
const { createAtomicFile, TMP_SUFFIX, TMP_PATTERN } = require('./main/fs/atomicFile');
const { createStoreState, decideStart, STATE_FILE_NAMES, GEN_PATTERN } = require('./main/fs/storeState');
const { createSecureStore, checkKey, COLLECTION_KINDS, KINDS } = require('./main/fs/secureStore');
const { createPlainStore } = require('./main/fs/plainStore');
const { createStoreFacade, scopeUnresolvedToGen } = require('./main/fs/storeFacade');
const { collectPlainSources, itemKey } = require('./main/fs/plainMigration');

const EMPTY = Object.freeze({
  savedItems: [], indexedPatients: [], autoSave: null, customPresets: [],
  summary: { savedItemCount: 0, indexedPatientCount: 0, hasAutosave: false },
});
const emptyValue = () => ({ ...EMPTY, savedItems: [], indexedPatients: [], customPresets: [], summary: { ...EMPTY.summary } });

/** 막힘 — 항목은 kind·id·reason·detail만(파일 내용은 싣지 않는다). */
function blockedResult(reason, items = [], extra = {}) {
  const clean = items.map((u) => ({ kind: u.kind, id: u.id ?? null, reason: u.reason, ...(u.detail !== undefined ? { detail: String(u.detail) } : {}) }));
  return { ...emptyValue(), blocked: true, reason, items: clean, ...extra };
}

function cryptoRoundTrip(safeStorage) {
  try {
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) return false;
    const probe = 'wr-store-roundtrip';
    return safeStorage.decryptString(safeStorage.encryptString(probe)) === probe;
  } catch {
    return false;
  }
}

function defaultIsPidAlive(p) {
  try { process.kill(p, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
}

/**
 * 독립형이 저장소를 쥐고 있는가(store.lock — plainMigration.acquireStoreLock의 형식 `<pid>:<p|d>:<난수>`).
 * 살아 있는 다른 프로세스가 쥐었거나 잠금 파일을 읽지 못하면 바쁨. 형식이 틀린 잠금은 주인을 알 수 없으므로 바쁨으로 보지 않는다.
 */
function storeBusy({ fs, lockPath, pid, isPidAlive }) {
  let content;
  try {
    content = String(fs.readFileSync(lockPath, 'utf8'));
  } catch (err) {
    return err?.code !== 'ENOENT';
  }
  const owner = Number(content.split(':')[0]);
  if (!Number.isInteger(owner) || owner <= 0 || owner === pid) return false;
  return !!isPidAlive(owner);
}

/**
 * 상태 파일의 남은 임시 파일 가운데 독립형의 다음 시작이 **승격하거나 남겨 둘** 것(storeState.recoverStateTemps와 같은 판정 —
 * 최종 파일이 있고 온전하면 그 임시 파일은 버려질 뿐이라 막지 않는다).
 */
function pendingStateTemps({ atomic, state }) {
  const out = [];
  const dirs = [state.paths.dataDir, state.paths.secureDir, state.paths.archiveDir];
  const gl = atomic.listDir(state.paths.secureDir);
  if (gl.state === 'ok') for (const name of gl.names) if (GEN_PATTERN.test(name)) dirs.push(path.join(state.paths.secureDir, name));
  for (const dir of dirs) {
    const l = atomic.listDir(dir);
    if (l.state !== 'ok') {
      out.push({ kind: 'store', id: null, reason: 'state_unreadable', detail: `list:${l.reason}` });
      continue;
    }
    for (const name of l.names) {
      const m = TMP_PATTERN.exec(name);
      if (!m || !STATE_FILE_NAMES.includes(m[1])) continue;
      const fin = atomic.readStrict(path.join(dir, m[1]));
      let intact = false;
      if (fin.state === 'ok') {
        try { const v = JSON.parse(fin.data.toString('utf8')); intact = v !== null && typeof v === 'object'; } catch { intact = false; }
      }
      if (!intact) out.push({ kind: 'store', id: null, reason: 'orphan_tmp', detail: path.relative(state.paths.dataDir, path.join(dir, name)).split(path.sep).join('/') });
    }
  }
  return out;
}

/** 데이터 폴더(백엔드)의 남은 임시 파일 — 독립형의 다음 시작이 승격하거나 미해결로 올린다(storeFacade.recoverBackendTemps). 어느 쪽이든 지금 읽으면 빠진다. */
function pendingBackendTemps({ atomic, rootDir }) {
  const out = [];
  const dirs = [rootDir, ...COLLECTION_KINDS.map((k) => path.join(rootDir, KINDS[k].dir))];
  for (const dir of dirs) {
    const l = atomic.listDir(dir);
    if (l.state !== 'ok') {
      out.push({ kind: dir === rootDir ? 'store' : path.basename(dir), id: null, reason: 'source_unreadable', detail: `list:${l.reason}` });
      continue;
    }
    for (const name of l.names) {
      if (!name.endsWith(TMP_SUFFIX)) continue;
      const m = TMP_PATTERN.exec(name);
      if (m && STATE_FILE_NAMES.includes(m[1])) continue; // 상태 파일은 위(pendingStateTemps)에서 본다
      out.push({ kind: dir === rootDir ? 'store' : path.basename(dir), id: null, reason: 'orphan_tmp', detail: name });
    }
  }
  return out;
}

/**
 * 평문 분기(U1 — 구간 B 최종 확인): 올릴 것(저장 목록 · 목록 · 목록이 가리키는 환자 · 자동저장 · 프리셋)의 남은 임시 파일만 막는다 —
 * 끊긴 쓰기의 새 내용이 그 자리에 있을 수 있다. 목록 밖 환자 · 설정 · 대상을 알 수 없는 임시 파일은 올리지 않으므로 막지 않는다.
 * 대소문자를 가리지 않는다(Windows 폴더).
 */
const ROOT_UPLOAD_FILES = new Set(['index.json', 'autosave.json', 'custom-presets.json']);
function pendingUploadTemps({ atomic, rootDir, indexIds }) {
  const out = [];
  const tmpTarget = (name) => { const m = TMP_PATTERN.exec(name); return m ? m[1].toLowerCase() : null; };
  const root = atomic.listDir(rootDir);
  if (root.state !== 'ok') return [{ kind: 'store', id: null, reason: 'source_unreadable', detail: `list:${root.reason}` }];
  for (const name of root.names) if (name.endsWith(TMP_SUFFIX) && ROOT_UPLOAD_FILES.has(tmpTarget(name))) out.push({ kind: 'store', id: null, reason: 'orphan_tmp', detail: name });
  const saved = atomic.listDir(path.join(rootDir, KINDS.saved.dir));
  if (saved.state !== 'ok') out.push({ kind: 'saved', id: null, reason: 'source_unreadable', detail: `list:${saved.reason}` });
  else for (const name of saved.names) if (name.endsWith(TMP_SUFFIX)) out.push({ kind: 'saved', id: null, reason: 'orphan_tmp', detail: name });
  if (indexIds.length) {
    const want = new Set(indexIds.map((id) => `${id}.json`.toLowerCase()));
    const pl = atomic.listDir(path.join(rootDir, KINDS.patients.dir));
    if (pl.state !== 'ok') out.push({ kind: 'patients', id: null, reason: 'source_unreadable', detail: `list:${pl.reason}` });
    else for (const name of pl.names) if (name.endsWith(TMP_SUFFIX) && want.has(tmpTarget(name))) out.push({ kind: 'patients', id: null, reason: 'orphan_tmp', detail: name });
  }
  return out;
}

/**
 * 미해결 기록 가운데 올릴 것에 닿는 것(평문 분기 — #600 검토): 설정 · 설정의 임시 파일 · 목록 밖 환자(와 그 파일 이름의 기록)는 뺀다.
 * 환자 폴더 목록 오류는 목록이 환자를 가리킬 때만. 그 밖(저장 목록 · 목록 · 자동저장 · 프리셋 · 데이터 폴더 · 옛 브라우저 데이터)은 그대로 막는다.
 */
function uploadScopedUnresolved(list, indexIds) {
  const ids = new Set(indexIds.map((id) => id.toLowerCase()));
  const target = (d) => { const s = String(d ?? ''); const m = TMP_PATTERN.exec(s); return (m ? m[1] : s).toLowerCase(); };
  return list.filter((u) => {
    if (u.kind === 'settings') return false;
    if (u.kind === 'store') return target(u.detail) !== 'settings.json';
    if (u.kind !== 'patients') return true;
    if (u.id) return ids.has(String(u.id).toLowerCase());
    if (String(u.detail ?? '').startsWith('list:')) return ids.size > 0;
    const t = target(u.detail);
    return [...ids].some((id) => `${id}.json` === t);
  });
}

/** 전체 검증(secureStore.verifyAll) — 읽지 못한 항목 · 규칙에 안 맞는 이름 · 목록을 읽지 못한 폴더가 하나라도 있으면 그 목록. */
function verifyProblems(backend, unreadableReason) {
  const v = backend.verifyAll();
  return [
    ...v.listErrors.map((e) => ({ kind: e.kind, id: null, reason: unreadableReason, detail: `list:${e.reason}` })),
    ...v.badNames.map((b) => ({ kind: b.kind, id: null, reason: 'bad_name', detail: b.name })),
    ...v.items.filter((i) => i.state !== 'ok').map((i) => ({ kind: i.kind, id: i.id ?? null, reason: unreadableReason, ...(i.reason ? { detail: i.reason } : {}) })),
  ];
}

/**
 * 이관 스냅샷(동기 — 한 구간에서 전부 읽는다).
 * @param {{
 *   dataDir: string,
 *   safeStorage: { isEncryptionAvailable: () => boolean, encryptString: (s: string) => Buffer, decryptString: (b: Buffer) => string },
 *   fs?: typeof import('fs'), pid?: number, isPidAlive?: (pid: number) => boolean,
 * }} o
 */
function readMigrationSnapshot({ dataDir, safeStorage, fs = fsReal, pid = process.pid, isPidAlive = defaultIsPidAlive }) {
  const atomic = createAtomicFile({ fs });
  const state = createStoreState({ atomic, dataDir });
  if (storeBusy({ fs, lockPath: state.paths.lock, pid, isPidAlive })) return blockedResult('store_locked', [], { lockedReason: 'store_busy' });

  const tmpState = pendingStateTemps({ atomic, state });
  if (tmpState.length) return blockedResult('store_unresolved', tmpState);

  const pointerRead = state.readPointer();
  const gensRead = state.listGens();
  let archiveExists;
  try { archiveExists = state.archiveManifestExists(); } catch { return blockedResult('store_locked', [], { lockedReason: 'state_unreadable' }); }
  const decryptString = (buf) => safeStorage.decryptString(buf);
  const cryptoOk = cryptoRoundTrip(safeStorage);
  const keyCheck = cryptoOk ? checkKey({ atomic, secureDir: state.paths.secureDir, decryptString }) : { state: 'unreadable', reason: 'crypto' };
  const d = decideStart({ pointerRead, gensRead, archiveExists, cryptoOk, keyCheck });
  if (d.action === 'locked') return blockedResult('store_locked', [], { lockedReason: d.reason });

  const pointer = d.pointer ?? null;
  const metaRead = state.readMeta();
  if (metaRead.rebuilt && metaRead.reason !== 'absent') return blockedResult('store_locked', [], { lockedReason: 'state_unreadable' });
  const { meta } = metaRead;

  if (d.action === 'plain' || d.action === 'migrate') {
    // 평문 분기는 암호화 이력이 전혀 없을 때만 — 이전 중(포인터 migrating · 세대 폴더가 있음)이면 막는다
    if (pointer?.phase === 'migrating' || gensRead.gens.length > 0) return blockedResult('store_migrating');
    // 막는 것은 올릴 것뿐(U1): 저장 목록(이름 규칙 밖 파일 포함) · 목록 · 목록이 가리키는 환자 · 자동저장 · 프리셋을 읽지 못하거나,
    // 목록이 가리키는 환자가 없거나, 그것들의 남은 임시 파일이 있을 때. 목록 밖 환자 · 설정은 보내지 않으므로 보지 않는다(일부만
    // 올라가는 것이 아니다). 판정은 이관 스냅샷(storeFacade.migrationSnapshot)이 한다
    const plain = createPlainStore({ atomic, dataDir });
    const ir = plain.read('index');
    const indexIds = ir.state === 'ok' && Array.isArray(ir.value) ? ir.value.map((m) => m?.id).filter((id) => typeof id === 'string') : [];
    // 독립형(평문 유지 모드)이 남긴 미해결 기록도 올릴 것에 닿는 것만 막는다(#600 검토 — 설정 · 목록 밖 환자의 기록은 막지 않는다)
    const scopedUnresolved = uploadScopedUnresolved(meta.unresolved, indexIds);
    if (scopedUnresolved.length) return blockedResult('store_unresolved', scopedUnresolved);
    const facade = createStoreFacade({ state, atomic, fs, mode: 'plain', backend: plain, pointer, meta: { ...meta, unresolved: [] }, now: () => Date.now(), uptimeMs: () => 0, hrMs: () => 0, startId: 'migration-reader' });
    const snap = facade.migrationSnapshot();
    if (snap.blocked) return blockedResult(snap.reason, snap.items);
    const temps = pendingUploadTemps({ atomic, rootDir: dataDir, indexIds });
    if (temps.length) return blockedResult('store_unresolved', temps);
    return { ...snap, storeFormat: 'plain' };
  }

  // 암호화(open_encrypted) — 정본 전환 전(migrating)이면 막는다
  if (!pointer || pointer.phase === 'migrating') return blockedResult('store_migrating');
  const scopedMeta = scopeUnresolvedToGen(meta, pointer.gen); // 포인터가 가리키는 세대의 미해결만(독립형이 열 때와 같은 판정 — 쓰지 않는다)
  if (scopedMeta.unresolved.length) return blockedResult('store_unresolved', scopedMeta.unresolved);
  const genDir = state.paths.genDir(pointer.gen);
  const gen = createSecureStore({ atomic, genDir, encryptString: (t) => safeStorage.encryptString(t), decryptString });
  const problems = [...pendingBackendTemps({ atomic, rootDir: genDir }), ...verifyProblems(gen, 'enc_unreadable')];
  if (problems.length) return blockedResult('store_unresolved', problems);
  // 정합 검사(읽기 전용 — storeFacade.integrityCheck/reconcileLegacy의 판정): 옛 경로에 남은 평문이 대조된 해시와 다르면 이 세대에
  // 없는 내용일 수 있다 — 막는다(독립형의 다음 시작이 다시 읽거나 미해결로 올린다)
  const sources = collectPlainSources(createPlainStore({ atomic, dataDir }));
  const strays = [
    ...sources.unresolved,
    ...sources.items.filter((s) => scopedMeta.verified[itemKey(s.kind, s.id)] !== s.sha256).map((s) => ({ kind: s.kind, id: s.id ?? null, reason: 'stray_plain' })),
    ...pendingBackendTemps({ atomic, rootDir: dataDir }),
  ];
  if (strays.length) return blockedResult('store_unresolved', strays);
  const facade = createStoreFacade({ state, atomic, fs, mode: 'encrypted', backend: gen, pointer, meta: scopedMeta, now: () => Date.now(), uptimeMs: () => 0, hrMs: () => 0, startId: 'migration-reader' });
  const snap = facade.migrationSnapshot();
  return snap.blocked ? snap : { ...snap, storeFormat: 'encrypted' };
}

module.exports = { readMigrationSnapshot };
