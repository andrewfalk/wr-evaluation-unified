'use strict';
// electron/main/fs/storeState.js — 독립형 저장소의 상태 파일·세대·시작 판정·재부팅 확인(REFACTORING_ROADMAP Phase 3 P3-23d)
//
// 구간 B 계획 1절(디스크 배치·세대 규칙) · 3절(상태 모델·시작 판정) · 원칙 4(영속성 조건 = 재부팅 확인)를 순수 함수와 얇은 파일
// 연산으로 둔다. fs·시계·가동 시간은 주입받는다. 이 파일은 아직 어디에도 연결하지 않는다(원칙 6).
//
//   store-pointer.json  정본 전환·세대 포인터(드물게 쓴다) — 쓰기 = 원자적 쓰기 + 최종 이름 fsync + 되읽어 대조
//   store-meta.json     자주 바뀌는 기록 — 읽지 못하거나 없으면 보수적인 빈 값으로 다시 만든다(지우지 않는 쪽)
//   secure\gen-<n>\     데이터 세대 — ACTIVE(포인터가 가리키도록 쓴 뒤에만 만든다) · PREPARED(가져오기 준비 완료 목록)
const path = require('path');

const POINTER_FILE = 'store-pointer.json';
const META_FILE = 'store-meta.json';
const LOCK_FILE = 'store.lock';
const SECURE_DIR = 'secure';
const ARCHIVE_DIR = 'plain-archive';
const ARCHIVE_MANIFEST = 'manifest.json';
const ACTIVE_FILE = 'ACTIVE';
const PREPARED_FILE = 'PREPARED';
const GEN_PATTERN = /^gen-(\d+)$/;
const POINTER_VERSION = 1;
const META_VERSION = 1;

const MODES = Object.freeze(['encrypted', 'plain']);
const PHASES = Object.freeze(['migrating', 'committed', 'done']);
const TRI = Object.freeze([true, false, 'unknown']);


const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isGenNo = (v) => Number.isInteger(v) && v >= 1;

/** 포인터 모양 검사 — 맞지 않으면 null(= 읽지 못함으로 다룬다, 다시 만들지 않는다). */
function validatePointer(p) {
  if (!isObj(p) || p.v !== POINTER_VERSION) return null;
  if (!MODES.includes(p.mode) || !PHASES.includes(p.phase)) return null;
  if (typeof p.everEncrypted !== 'boolean') return null;
  if (!(p.gen === null || isGenNo(p.gen)) || !(p.prevGen === null || isGenNo(p.prevGen))) return null;
  if (!Array.isArray(p.retired) || !p.retired.every(isGenNo)) return null;
  if (!TRI.includes(p.fileStoreInitialized) || !TRI.includes(p.presetsInitialized)) return null;
  if (typeof p.pendingSettingsResync !== 'boolean') return null;
  // gen · prevGen · retired는 서로 겹치지 않는다(지금 세대가 내려놓은 목록에 들어가 지워지는 일이 없게)
  if (p.gen !== null && (p.gen === p.prevGen || p.retired.includes(p.gen))) return null;
  if (p.prevGen !== null && p.retired.includes(p.prevGen)) return null;
  return p;
}

function defaultPointer(overrides = {}) {
  return {
    v: POINTER_VERSION,
    mode: 'plain',
    phase: 'done',
    everEncrypted: false,
    gen: null,
    prevGen: null,
    prevGenAt: null,
    retired: [],
    runId: null,
    fileStoreInitialized: false,
    presetsInitialized: false,
    pendingSettingsResync: false,
    ...overrides,
  };
}

/** 메타의 보수적인 빈 값(대조 해시가 비므로 옛 경로의 평문은 전부 "새로 생긴 평문"으로 남는다 — 지우지 않는 쪽). */
function defaultMeta() {
  return {
    v: META_VERSION,
    verified: {},
    unresolved: [],
    archive: { archivedAt: null, lastSeenAt: null, dueObservedAt: [] },
    replacements: {},
    userDeleted: {},
    durability: {},
    migratedAt: null,
    lastBackupAt: null,
    backupPromptPending: false,
  };
}

/** 메타를 읽은 값과 빈 값으로 합친다(모르는 칸은 버리지 않는다, 모양이 틀린 칸은 빈 값). */
function normalizeMeta(m) {
  const base = defaultMeta();
  if (!isObj(m) || m.v !== META_VERSION) return base;
  const out = { ...base, ...m };
  for (const k of ['verified', 'replacements', 'userDeleted', 'durability']) if (!isObj(out[k])) out[k] = {};
  if (!Array.isArray(out.unresolved)) out.unresolved = [];
  if (!isObj(out.archive)) out.archive = base.archive;
  if (!Array.isArray(out.archive.dueObservedAt)) out.archive = { ...out.archive, dueObservedAt: [] };
  return out;
}

/**
 * @param {{ atomic: ReturnType<import('./atomicFile').createAtomicFile>, dataDir: string }} opts
 */
function createStoreState({ atomic, dataDir }) {
  const paths = {
    dataDir,
    pointer: path.join(dataDir, POINTER_FILE),
    meta: path.join(dataDir, META_FILE),
    lock: path.join(dataDir, LOCK_FILE),
    secureDir: path.join(dataDir, SECURE_DIR),
    archiveDir: path.join(dataDir, ARCHIVE_DIR),
    archiveManifest: path.join(dataDir, ARCHIVE_DIR, ARCHIVE_MANIFEST),
    genDir: (n) => path.join(dataDir, SECURE_DIR, `gen-${n}`),
    genPendingDir: (n) => path.join(dataDir, SECURE_DIR, `gen-${n}`, 'pending-delete'),
    plainPendingDir: path.join(dataDir, 'pending-delete'),
  };

  function readJson(p) {
    const r = atomic.readStrict(p);
    if (r.state !== 'ok') return r;
    try { return { state: 'ok', value: JSON.parse(r.data.toString('utf8')) }; } catch { return { state: 'unreadable', reason: 'json' }; }
  }

  /** @returns {{ state: 'absent' } | { state: 'ok', pointer: object } | { state: 'unreadable', reason: string }} */
  function readPointer() {
    const r = readJson(paths.pointer);
    if (r.state !== 'ok') return r;
    const p = validatePointer(r.value);
    return p ? { state: 'ok', pointer: p } : { state: 'unreadable', reason: 'shape' };
  }

  /** 포인터를 한 번 원자적으로 쓰고(최종 이름 fsync까지) 되읽어 대조한다. 맞지 않으면 던진다. */
  function writePointer(next) {
    const p = validatePointer(next);
    if (!p) throw new Error('store: invalid pointer');
    const text = `${JSON.stringify(p)}\n`;
    atomic.ensureDir(dataDir);
    atomic.writeAtomic(paths.pointer, text);
    const back = atomic.readStrict(paths.pointer);
    if (back.state !== 'ok' || back.data.toString('utf8') !== text) {
      const err = new Error('store: pointer readback mismatch');
      err.code = 'POINTER_READBACK';
      throw err;
    }
    return p;
  }

  /** @returns {{ meta: object, rebuilt: boolean, reason?: string }} */
  function readMeta() {
    const r = readJson(paths.meta);
    if (r.state === 'ok' && isObj(r.value) && r.value.v === META_VERSION) return { meta: normalizeMeta(r.value), rebuilt: false };
    return { meta: defaultMeta(), rebuilt: true, reason: r.state === 'ok' ? 'shape' : r.state === 'absent' ? 'absent' : r.reason };
  }

  function writeMeta(meta) {
    atomic.ensureDir(dataDir);
    atomic.writeAtomic(paths.meta, `${JSON.stringify(meta)}\n`);
  }

  function writeMarker(n, file, value) {
    const dir = paths.genDir(n);
    atomic.ensureDir(dir);
    atomic.writeAtomic(path.join(dir, file), `${JSON.stringify(value)}\n`);
  }
  const writeActive = (n, at) => writeMarker(n, ACTIVE_FILE, { gen: n, at });
  const writePrepared = (n, prepared) => writeMarker(n, PREPARED_FILE, { gen: n, ...prepared });

  /**
   * 세대 목록(엄격). 각 세대: 번호 · ACTIVE 유무 · PREPARED 내용(없거나 읽지 못하면 null) · 암호화 데이터 파일이 있는지.
   * secure\ 폴더가 없으면 secureExists=false.
   */
  function listGens() {
    const l = atomic.listDir(paths.secureDir);
    if (l.state !== 'ok') return l;
    let secureExists;
    try { secureExists = atomic.existsStrict(paths.secureDir); } catch (err) { return { state: 'unreadable', reason: err?.code || 'EIO' }; }
    const gens = [];
    for (const name of l.names) {
      const m = GEN_PATTERN.exec(name);
      if (!m) continue;
      const n = Number(m[1]);
      const dir = paths.genDir(n);
      let active;
      try { active = atomic.existsStrict(path.join(dir, ACTIVE_FILE)); } catch (err) { return { state: 'unreadable', reason: err?.code || 'EIO' }; }
      const prep = readJson(path.join(dir, PREPARED_FILE));
      const hasEncData = genHasEncData(dir);
      if (hasEncData === null) return { state: 'unreadable', reason: 'gen_list' };
      gens.push({ n, dir, active, prepared: prep.state === 'ok' && isObj(prep.value) ? prep.value : null, hasEncData });
    }
    gens.sort((a, b) => a.n - b.n);
    return { state: 'ok', secureExists, gens };
  }

  /** 세대 폴더에 암호화 데이터 파일(.enc)이 하나라도 있는지. 목록을 읽지 못하면 null. */
  function genHasEncData(dir) {
    for (const sub of ['', 'saved', 'patients']) {
      const l = atomic.listDir(sub ? path.join(dir, sub) : dir);
      if (l.state !== 'ok') return null;
      if (l.names.some((n) => n.endsWith('.enc'))) return true;
    }
    return false;
  }

  function archiveManifestExists() {
    return atomic.existsStrict(paths.archiveManifest);
  }

  return { paths, readPointer, writePointer, readMeta, writeMeta, writeActive, writePrepared, listGens, archiveManifestExists, readJson };
}

/** 엄격 읽기 결과가 한 덩어리 JSON 객체(상태 파일의 모양 — 봉투 포함)인가. */
function isStateObject(r) {
  if (!r || r.state !== 'ok') return false;
  try { const v = JSON.parse(r.data.toString('utf8')); return v !== null && typeof v === 'object' && !Array.isArray(v); } catch { return false; }
}

/** 상태 파일(사용자 데이터가 아님)의 이름 — 남은 임시 파일을 데이터와 다르게 다룬다. */
const STATE_FILE_NAMES = Object.freeze([POINTER_FILE, META_FILE, 'keycheck.enc', 'keybackup', ARCHIVE_MANIFEST, ACTIVE_FILE, PREPARED_FILE, 'BATCH.json']);

/**
 * 상태 파일의 남은 임시 파일 복구(시작 때). 최종 파일이 없고 JSON으로 온전하면 이름 바꾸기를 마저 한다(임시 파일 fsync 포함).
 * 최종 파일이 읽히고 모양이 맞거나(끊긴 덮어쓰기 — 옛 최종 파일이 정본이다) 임시 파일의 내용이 온전하지 않으면 그 임시 파일을 지운다 —
 * 상태 파일은 사용자 데이터가 아니다(해석 1). 최종 파일이 있는데 깨졌으면 임시 파일을 지우지도 승격하지도 않는다(kept). 데이터 항목의
 * 임시 파일은 건드리지 않는다(백엔드의 recoverTemps가 지우지 않고 다룬다).
 * @returns {{ recovered: string[], discarded: string[], kept: string[], errors: Array<{ dir: string, reason: string }> }}
 */
function recoverStateTemps({ atomic, fs, state }) {
  const { TMP_PATTERN } = require('./atomicFile');
  const out = { recovered: [], discarded: [], kept: [], errors: [] };
  const dirs = [state.paths.dataDir, state.paths.secureDir, state.paths.archiveDir];
  const gl = atomic.listDir(state.paths.secureDir);
  if (gl.state === 'ok') for (const name of gl.names) if (GEN_PATTERN.test(name)) dirs.push(path.join(state.paths.secureDir, name));
  // 지연 삭제함 묶음 폴더(BATCH.json — 묶음 기록을 쓰다 끊긴 경우)
  const genPending = gl.state === 'ok' ? gl.names.filter((n) => GEN_PATTERN.test(n)).map((n) => path.join(state.paths.secureDir, n, 'pending-delete')) : [];
  for (const root of [state.paths.plainPendingDir, ...genPending]) {
    const pl = atomic.listDir(root);
    if (pl.state === 'ok') for (const name of pl.names) dirs.push(path.join(root, name));
  }
  for (const dir of dirs) {
    const l = atomic.listDir(dir);
    if (l.state !== 'ok') { out.errors.push({ dir, reason: l.reason }); continue; }
    for (const name of l.names) {
      const m = TMP_PATTERN.exec(name);
      if (!m || !STATE_FILE_NAMES.includes(m[1])) continue;
      const tmpPath = path.join(dir, name);
      const finalPath = path.join(dir, m[1]);
      try {
        const rel = path.relative(state.paths.dataDir, tmpPath).split(path.sep).join('/');
        if (atomic.existsStrict(finalPath)) {
          // 끊긴 덮어쓰기 — 옛 최종 파일이 정본이다. 다만 최종 파일이 읽히고 모양이 맞을 때만 임시 파일을 버린다(최종 파일이 깨졌으면
          // 온전한 임시 파일이 남은 유일한 사본일 수 있다 — 지우지도 승격하지도 않고 그 자리에 둔다)
          if (!isStateObject(atomic.readStrict(finalPath))) { out.kept.push(rel); continue; }
          fs.unlinkSync(tmpPath);
          out.discarded.push(rel);
          continue;
        }
        const r = atomic.readStrict(tmpPath);
        let valid = false;
        if (r.state === 'ok') {
          // 상태 파일은 모두 한 덩어리 JSON 객체다(봉투 포함) — 잘린 앞부분은 해석되지 않는다
          try { const v = JSON.parse(r.data.toString('utf8')); valid = v !== null && typeof v === 'object'; } catch { valid = false; }
        }
        if (!valid) { fs.unlinkSync(tmpPath); out.discarded.push(rel); continue; }
        atomic.fsyncPath(tmpPath);
        atomic.renameWithRetry(tmpPath, finalPath);
        atomic.fsyncPath(finalPath);
        out.recovered.push(rel);
      } catch (err) {
        out.errors.push({ dir, reason: err?.code || 'EIO' });
      }
    }
  }
  return out;
}

/**
 * "암호화 이력 있음"(3절): 포인터의 everEncrypted ∨ 암호화 데이터 파일이 든 세대가 하나라도 있음(ACTIVE와 무관) ∨ 보관 목록이 있음.
 */
function hasEncryptionHistory({ pointer, gens, archiveExists }) {
  return !!(pointer?.everEncrypted || gens.some((g) => g.hasEncData) || archiveExists);
}

/**
 * 포인터가 가리키지 않는 세대의 분류(1절). 포인터가 없으면(=null) 모두 "가리키지 않음"으로 본다.
 * - retired: 포인터의 retired 목록에 있는 것 · ambiguous: ACTIVE가 있는데 가리키지 않음(포인터가 옛 값으로 돌아간 흔적)
 * - unapplied: ACTIVE가 없음 — 준비 완료 목록과의 대조는 백엔드를 읽는 쪽(storeFacade)이 한다
 */
function classifyGens(pointer, gens) {
  const pointed = new Set([pointer?.gen, pointer?.prevGen].filter(isGenNo));
  const retiredSet = new Set(pointer?.retired ?? []);
  const out = { pointed: [], retired: [], ambiguous: [], unapplied: [] };
  for (const g of gens) {
    if (pointed.has(g.n)) out.pointed.push(g.n);
    else if (retiredSet.has(g.n)) out.retired.push(g.n);
    else if (g.active) out.ambiguous.push(g.n);
    else out.unapplied.push(g.n);
  }
  return out;
}

/**
 * 시작 판정(3절 표). 순수 함수.
 * @param {{
 *   pointerRead: { state: 'absent' } | { state: 'ok', pointer: object } | { state: 'unreadable', reason: string },
 *   gensRead: { state: 'ok', secureExists: boolean, gens: Array<object> } | { state: 'unreadable', reason: string },
 *   archiveExists: boolean,
 *   cryptoOk: boolean,          시험 왕복(암호화 → 복호화가 같은 글자)
 *   keyCheck: { state: 'ok'|'mismatch'|'absent'|'unreadable' },
 * }} input
 * @returns {{ action: 'locked', reason: string }
 *   | { action: 'plain', pointer: object|null }
 *   | { action: 'migrate', pointer: object|null }        평문이 있으면 이전, 없으면 빈 암호화 저장소(4절)
 *   | { action: 'open_encrypted', pointer: object, rebuiltPointer: boolean }}
 */
function decideStart({ pointerRead, gensRead, archiveExists, cryptoOk, keyCheck }) {
  if (pointerRead.state === 'unreadable') return { action: 'locked', reason: 'state_unreadable' };
  if (gensRead.state !== 'ok') return { action: 'locked', reason: 'state_unreadable' };
  const { gens, secureExists } = gensRead;
  let pointer = pointerRead.state === 'ok' ? pointerRead.pointer : null;
  let rebuiltPointer = false;

  if (!pointer && gens.length > 0) {
    // 포인터 없음: ACTIVE가 있는 세대 하나뿐이면 그것으로 다시 만든다. 그 밖의 모든 경우는 모호
    const active = gens.filter((g) => g.active);
    if (active.length === 1 && gens.length === 1) {
      pointer = defaultPointer({
        mode: 'encrypted', phase: 'done', everEncrypted: true, gen: active[0].n,
        fileStoreInitialized: 'unknown', presetsInitialized: 'unknown',
      });
      rebuiltPointer = true;
    } else {
      return { action: 'locked', reason: 'store_ambiguous' };
    }
  }

  const history = hasEncryptionHistory({ pointer, gens, archiveExists });
  const migratingResume = pointer?.phase === 'migrating' && !pointer.everEncrypted && !archiveExists && gens.every((g) => !g.active);

  if (!history || (migratingResume && gens.every((g) => g.n === 1))) {
    // 이력 없음(또는 정본 전환 전의 만들다 만 첫 복사본만 있음 — 4절 1단계가 원본과 대조해 이어 간다)
    if (!cryptoOk) {
      if (history) return { action: 'locked', reason: 'crypto_unavailable' }; // 만들다 만 복사본은 풀어 대조할 수 없다
      return { action: 'plain', pointer };
    }
    return { action: 'migrate', pointer };
  }

  // 암호화 이력 있음 — 평문으로 열지 않는다
  if (!secureExists) return { action: 'locked', reason: 'store_missing' };
  if (!cryptoOk) return { action: 'locked', reason: 'crypto_unavailable' };
  if (keyCheck.state !== 'ok') return { action: 'locked', reason: 'key_changed' };
  if (!pointer || pointer.mode !== 'encrypted' || !isGenNo(pointer.gen)) return { action: 'locked', reason: 'store_ambiguous' };
  if (!gens.some((g) => g.n === pointer.gen)) return { action: 'locked', reason: 'store_missing' };
  if (classifyGens(pointer, gens).ambiguous.length > 0) return { action: 'locked', reason: 'store_ambiguous' };
  return { action: 'open_encrypted', pointer, rebuiltPointer };
}

/**
 * 재부팅 확인(원칙 4 — 사용자 결정 2026-12-03, 강화 2026-12-04 "시계에 기대지 않게" · 두 원천 — 계획 정본 위험 14).
 * 새 사본을 쓸 때 { wallAt, uptimeAt, hrAt }를 적어 두고, 뒤의 시작(과 주기 작업)마다 관찰한다. 벽시계는 쓰지 않는다 — wallAt은
 * "쓴 지 하루" 조건에만 쓴다. 가동 시간 원천은 둘이다(electron/main/fs/bootClock.js): ① os.uptime ② process.hrtime.
 *   - 이미 확인됨 → 그대로
 *   - 지금 ① < uptimeAt 이고 지금 ② < hrAt, **그리고 직전 관찰보다 둘 다 줄었다**(같은 관찰 간격 안의 감소) → 확인됨(한 부팅 안에서
 *     둘 다 줄지 않는다 — 같은 간격에서 둘 다 줄었다면 그 사이에 부팅이 있었다). 서로 다른 관찰에서 한쪽씩 줄어든 것(앞에서 시계 후퇴,
 *     뒤에서 절전 복귀)은 합치지 않는다(PR 검토 — 계획보다 엄격한 쪽)
 *   - 그 밖 → 각 기준을 max(기준, 지금 값)으로 올린다(내리지 않는다). 한쪽만 줄어든 관찰은 확인이 아니다(시계를 뒤로 돌리거나
 *     절전 복귀 때 한 원천이 틀리게 줄어도 다른 쪽이 막는다). 같은 부팅일 수 있으므로 기준을 뒤로 민다 — 놓칠 뿐 틀리게 확인하지 않는다
 *   - ②의 기준이 없는 옛 기록 → 확인하지 않고 지금 값으로 채운다(옛 후보 칸은 버린다)
 * 빠른 시작·최대 절전으로 가동 시간이 이어지면 재부팅으로 세지 않는다(더 늦게 지워지는 쪽으로만 틀린다).
 * @param {{ wallAt: number, uptimeAt: number, hrAt?: number, lastUptime?: number, lastHr?: number, confirmed?: boolean }} record
 * @param {{ uptimeMs: number, hrMs: number }} obs
 * @returns {{ wallAt: number, uptimeAt: number, hrAt: number, lastUptime: number, lastHr: number, confirmed: boolean }}
 */
function observeReboot(record, { uptimeMs, hrMs }) {
  const lastUptime = typeof record.lastUptime === 'number' ? record.lastUptime : record.uptimeAt;
  const lastHr = typeof record.lastHr === 'number' ? record.lastHr : record.hrAt;
  const rec = { wallAt: record.wallAt, uptimeAt: record.uptimeAt, hrAt: record.hrAt, lastUptime, lastHr, confirmed: !!record.confirmed };
  if (rec.confirmed) return rec;
  if (typeof rec.hrAt !== 'number') {
    return { ...rec, uptimeAt: Math.max(rec.uptimeAt, uptimeMs), hrAt: hrMs, lastUptime: uptimeMs, lastHr: hrMs };
  }
  const droppedNow = uptimeMs < rec.lastUptime && hrMs < rec.lastHr; // 같은 관찰 간격 안에서 둘 다 줄었다
  if (droppedNow && uptimeMs < rec.uptimeAt && hrMs < rec.hrAt) return { ...rec, lastUptime: uptimeMs, lastHr: hrMs, confirmed: true };
  return { ...rec, uptimeAt: Math.max(rec.uptimeAt, uptimeMs), hrAt: Math.max(rec.hrAt, hrMs), lastUptime: uptimeMs, lastHr: hrMs };
}

/** 새 사본을 쓴 순간의 기록(재부팅 확인의 출발점 — 두 원천의 지금 값). */
function durabilityRecord({ now, uptimeMs, hrMs }) {
  return { wallAt: now, uptimeAt: uptimeMs, hrAt: hrMs, lastUptime: uptimeMs, lastHr: hrMs, confirmed: false };
}

module.exports = {
  POINTER_FILE, META_FILE, LOCK_FILE, SECURE_DIR, ARCHIVE_DIR, ARCHIVE_MANIFEST, ACTIVE_FILE, PREPARED_FILE, GEN_PATTERN,
  STATE_FILE_NAMES, recoverStateTemps,
  createStoreState, validatePointer, defaultPointer, defaultMeta, normalizeMeta,
  hasEncryptionHistory, classifyGens, decideStart, observeReboot, durabilityRecord,
};
