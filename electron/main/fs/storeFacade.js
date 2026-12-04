'use strict';
// electron/main/fs/storeFacade.js — 독립형 저장소의 상태 기계·쓰기 관문·16채널 연산·세대 전환(REFACTORING_ROADMAP Phase 3 P3-23d)
//
// 두 백엔드(secureStore 세대 · plainStore) 위에서 같은 규칙을 쓴다. 아직 어디에도 연결하지 않는다(원칙 6). 모든 연산은 동기(원칙 3).
//   - 잠김(locked): 읽기도 거부한다(빈 데이터로 열지 않는다) — Error('STORE_BLOCKED:locked')
//   - 미해결: 읽기는 허용(읽지 못한 항목은 빼고 상태로 알린다), 쓰기는 그 항목과 그 목록 단위로 거부(5절 표 · 해석 ②)
//   - 쓰기 관문: 세대 전환·설정 맞추기 대기 중에는 모든 쓰기를 거부(STORE_BLOCKED:write_gate)
//   - 옛 사본은 지우지 않는다: 지연 삭제함 묶음(pending-delete\<묶음>\)으로 옮기고, 묶음 기록(BATCH.json)에 옮긴 시각·가동 시간과
//     대신한 새 사본을 적는다. 비우기는 "옮긴 지 하루 + 재부팅 확인 + 대신한 새 사본이 지금 읽힘"일 때만(원칙 4)
//   - 세대를 바꾸는 길은 하나(8절): 쓰기 관문을 닫고 → 포인터 한 번(pendingSettingsResync 포함) → ACTIVE → 설정 맞추기 →
//     다시 불러온 뒤에만 연다
const path = require('path');
const crypto = require('crypto');
const { validId } = require('./secureStore');
const { classifyGens, durabilityRecord, observeReboot, defaultPointer, ACTIVE_FILE, PREPARED_FILE } = require('./storeState');
const { mergeUnresolved, itemKey, reconcileLegacy } = require('./plainMigration');
const { createResolver, actionsFor, redactSettingsText } = require('./storeResolve');
const { stripKeyFields, carryKeyFields, ALL_FIELDS, KEY_FIELD } = require('../secrets/keyFields');

const DAY_MS = 24 * 60 * 60 * 1000;
/** 직전 세대를 자동으로 내려놓기까지(8절 "직전 세대의 정리" — 확인받는 것 B) */
const PREV_GEN_KEEP_MS = 14 * DAY_MS;
const BATCH_FILE = 'BATCH.json';
/** 지연 삭제 묶음 기록의 항목 이유 — 이 밖의 값은 손대지 않는다 */
const KNOWN_WHY = new Set(['replaced', 'user_deleted', 'cleared', 'key_cleanup']);
const isContainer = (v) => v !== null && typeof v === 'object';

function blocked(code) {
  const err = new Error(`STORE_BLOCKED:${code}`);
  err.code = 'STORE_BLOCKED';
  err.blockCode = code;
  return err;
}

/** 저장 목록 정렬 — 지금 fs-load-items와 같다(savedAt 내림차순, localeCompare). */
const sortItems = (items) => items.sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
const indexMeta = (p) => ({ id: p.id, name: p.data?.shared?.name || '', createdAt: p.createdAt || '', updatedAt: p.updatedAt || '' });

/** 같은 내용인가 — JSON 글자로 비교(키 순서까지 같아야 같다고 본다: 다르면 덮지 않는 쪽으로 틀린다). */
const sameContent = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * @param {{
 *   mode: 'encrypted' | 'plain' | 'locked', lockedReason?: string,
 *   backend?: object,                               지금 정본의 백엔드(잠김이면 없음)
 *   state: ReturnType<import('./storeState').createStoreState>,
 *   pointer: object|null, meta: object,
 *   atomic: object, fs: typeof import('fs'),
 *   openGen?: (n: number) => object,                암호화 세대 백엔드 만들기
 *   plain?: object, archive?: object,                옛 경로 평문 · 보관 폴더(정합 검사 · 보관본 삭제 — P3-24c)
 *   now: () => number, uptimeMs: () => number, hrMs: () => number, startId: string,
 *   randomHex?: () => string,
 * }} opts
 */
/**
 * 미해결 목록을 세대별로 나눈다(멈춤 ② 넘김 — "미해결이 세대를 가리지 않음"). 지금 목록이 어느 세대 것인지를 unresolvedGen에 적어 두고,
 * 열 때(그리고 전환 직후) **포인터가 가리키는 세대**와 다르면 지금 목록을 unresolvedStash['gen-<주인>']에 맡기고 그 세대에 맡겨 둔 것을
 * 꺼낸다. 포인터에서 판정하므로 메타와 포인터 사이에서 끊겨도 잃지 않는다(전환은 메타의 목록을 먼저 바꾸지 않는다).
 * 주인을 모르면(이 기능 전의 메타) 지금 목록을 그 세대 것으로 삼는다(지금까지의 동작). 바뀐 것이 없으면 같은 객체를 돌려준다.
 * @param {object} meta
 * @param {number} gen  포인터가 가리키는 세대
 */
function scopeUnresolvedToGen(meta, gen) {
  const owner = Number.isInteger(meta.unresolvedGen) ? meta.unresolvedGen : null;
  if (owner === gen) return meta;
  if (owner === null) return { ...meta, unresolvedGen: gen };
  const stash = meta.unresolvedStash && typeof meta.unresolvedStash === 'object' && !Array.isArray(meta.unresolvedStash) ? { ...meta.unresolvedStash } : {};
  if (meta.unresolved.length) stash[`gen-${owner}`] = meta.unresolved;
  else delete stash[`gen-${owner}`];
  const back = Array.isArray(stash[`gen-${gen}`]) ? stash[`gen-${gen}`] : [];
  delete stash[`gen-${gen}`];
  return { ...meta, unresolved: back, unresolvedStash: stash, unresolvedGen: gen };
}

/** 복구 원천에서 하나씩 들일 수 있는 종류(1절 — 목록 · 설정 · 프리셋은 들이지 않는다) */
const RECOVERABLE_KINDS = Object.freeze(['saved', 'patients', 'autosave']);
/** 복구 원천 항목의 이름(화면에서 고르는 데 — 로컬 화면에만 간다) */
function itemLabel(kind, value) {
  if (!value || typeof value !== 'object') return null;
  if (kind === 'saved') return typeof value.name === 'string' ? value.name : null;
  if (kind === 'patients') return typeof value.data?.shared?.name === 'string' ? value.data.shared.name : null;
  if (kind === 'autosave') return Array.isArray(value.patients) ? `자동저장 · 환자 ${value.patients.length}명` : null;
  return null;
}

function createStoreFacade(opts) {
  const { state, atomic, fs, openGen, now, uptimeMs, hrMs, startId } = opts;
  const randomHex = opts.randomHex ?? (() => crypto.randomBytes(4).toString('hex'));
  let mode = opts.mode;
  let lockedReason = opts.lockedReason ?? null;
  let backend = opts.backend ?? null;
  let pointer = opts.pointer;
  let meta = opts.meta;
  let gate = pointer?.pendingSettingsResync ? 'closed' : 'open';
  /** secrets.enc가 지금 읽히는가(키가 든 옛 설정 사본을 지워도 되는지 — P3-25b-2). 연결부가 정한다 */
  let secretsReadable = null;
  let reloadPending = false;
  const createdThisRun = new Set();
  const retiredThisRun = new Set();

  // 지연 삭제함은 세대마다(그 세대 폴더 안) — 묶음의 교체본 확인·되살리기가 그 묶음이 속한 세대에서만 일어난다
  // (가져온 세대에 옛 세대의 사본이 섞이지 않게). 평문 모드는 wr-eval-data\pending-delete\.
  const pendingRoot = () => (mode === 'plain' ? state.paths.plainPendingDir : path.join(state.paths.genDir(pointer.gen), 'pending-delete'));
  const unreadableReason = () => (mode === 'plain' ? 'source_unreadable' : 'enc_unreadable');
  // 교체 사슬·사용자 지움·항목의 재부팅 확인 기록은 정본 범위(세대 또는 평문)마다 — 다른 세대의 기록이 이 세대의 삭제·되살리기
  // 근거가 되지 않게. 키 = '<범위>:<kind/id>'
  const scope = () => (mode === 'plain' ? 'plain' : `gen-${pointer.gen}`);
  const sk = (key) => `${scope()}:${key}`;

  // ── 상태 ────────────────────────────────────────────────────────────────
  // 잠긴 저장소는 상태 파일을 쓰지 않는다(잠금을 가진 다른 프로세스의 최신 값을 옛 사본으로 덮지 않게) — 마지막 방어
  function persistMeta(next) { if (mode === 'locked') throw blocked('locked'); meta = next; state.writeMeta(meta); }
  function persistPointer(next) { if (mode === 'locked') throw blocked('locked'); pointer = state.writePointer(next); return pointer; }

  function unresolvedFor(kind, id) {
    return meta.unresolved.filter((u) => u.kind === kind && (u.id ?? null) === (id ?? null));
  }
  function isUnresolved(kind, id) { return unresolvedFor(kind, id).length > 0; }
  /** 지우는 일을 막는 미해결이 있는가 — 그 항목 · 그 종류 전체(id 없음 — 목록 오류 등) · 알 수 없는 항목(store). */
  function blocksDeletion(kind, id) {
    return meta.unresolved.some((u) => u.kind === 'store' || (u.kind === kind && ((u.id ?? null) === null || u.id === (id ?? null))));
  }
  function addUnresolved(entries) {
    const next = mergeUnresolved(meta.unresolved, entries);
    if (next.length !== meta.unresolved.length) persistMeta({ ...meta, unresolved: next });
  }

  function assertReadable() {
    if (mode === 'locked') throw blocked('locked');
  }
  /** 쓰기 거부 판정 — 맨 앞에서 한 번. targets: [kind, id] 쌍 */
  function assertWritable(targets) {
    if (mode === 'locked') throw blocked('locked');
    if (gate !== 'open') throw blocked('write_gate');
    for (const [kind, id] of targets) if (isUnresolved(kind, id)) throw blocked('unresolved');
  }

  /** 읽기 — 읽지 못한 항목은 미해결로 올리고 null. */
  function readValue(kind, id) {
    const r = backend.read(kind, id);
    if (r.state === 'ok') return r.value;
    if (r.state === 'unreadable') addUnresolved([{ kind, id: id ?? null, reason: unreadableReason(), detail: r.reason }]);
    return null;
  }

  /** 삭제 근거로 쓰일 수 있는 항목(이전한 원본이 있거나 교체 사슬에 든 것)인가 — 그 항목의 재부팅 확인 기록을 다룬다. */
  function tracksDurability(key) {
    const prefix = `${scope()}:`;
    return !!(meta.durability[sk(key)] || (scope() === 'gen-1' && meta.verified[key])
      || Object.entries(meta.replacements).some(([k, v]) => k.startsWith(prefix) && v === key));
  }

  function writeValue(kind, id, value) {
    if (!isContainer(value)) throw new Error('store: value must be an object or array');
    const key = itemKey(kind, id ?? null);
    const stale = meta.userDeleted[sk(key)] !== undefined || meta.replacements[sk(key)] !== undefined;
    if (tracksDurability(key) || stale) {
      // 덮어쓰기 전에 재부팅 확인 기록을 새로 시작하고, 이 id의 옛 "지움"·"바뀜" 기록을 지운다 — 쓰다 끊겨도 옛 기록이 새 파일이나
      // 다시 쓴 같은 id의 삭제 근거가 되지 않게(원칙 4)
      const { [sk(key)]: _d, ...userDeleted } = meta.userDeleted;
      const { [sk(key)]: _r, ...replacements } = meta.replacements;
      persistMeta({ ...meta, userDeleted, replacements, durability: { ...meta.durability, [sk(key)]: durabilityRecord({ now: now(), uptimeMs: uptimeMs(), hrMs: hrMs() }) } });
    }
    return backend.write(kind, id, value);
  }

  // ── 지연 삭제함 묶음(원칙 4) ─────────────────────────────────────────────
  /**
   * 옛 사본들을 한 묶음으로 옮긴다. 묶음 기록을 먼저 쓰고 옮긴다(옮기다 끊겨도 기록이 있다).
   * @param {Array<{ kind: string, id?: string, why: 'replaced'|'user_deleted'|'cleared', replacedBy?: string }>} moves
   */
  function moveToPendingBatch(moves) {
    const present = moves.filter((m) => backend.read(m.kind, m.id).state !== 'absent');
    if (present.length === 0) return null;
    const t = now();
    const name = `${t}-${randomHex()}`;
    const dir = path.join(pendingRoot(), name);
    atomic.ensureDir(dir);
    atomic.writeAtomic(path.join(dir, BATCH_FILE), `${JSON.stringify({
      v: 1, movedAt: t, uptimeAt: uptimeMs(), hrAt: hrMs(),
      items: present.map((m) => ({ kind: m.kind, id: m.id ?? null, why: m.why, replacedBy: m.replacedBy ?? null })),
    })}\n`);
    // 재부팅 확인의 출발점 — 묶음을 만든 순간(그 직전에 새 사본을 썼다)
    persistMeta({ ...meta, durability: { ...meta.durability, [`pending/${scope()}/${name}`]: durabilityRecord({ now: t, uptimeMs: uptimeMs(), hrMs: hrMs() }) } });
    for (const m of present) backend.moveToPending(m.kind, m.id, dir);
    return { name, moved: present };
  }

  /**
   * 한 항목의 지금 파일을 지연 삭제함 묶음에 **복사**한다(옮기지 않는다 — 그 자리를 곧바로 새 내용으로 바꿀 때, 파일이 없는 순간이 없게).
   * 묶음 기록을 먼저 쓴다(원칙 4).
   */
  function copyToPendingBatch(kind, why) {
    const src = backend.pathOf(kind);
    const t = now();
    const name = `${t}-${randomHex()}`;
    const dir = path.join(pendingRoot(), name);
    atomic.ensureDir(dir);
    atomic.writeAtomic(path.join(dir, BATCH_FILE), `${JSON.stringify({ v: 1, movedAt: t, uptimeAt: uptimeMs(), hrAt: hrMs(), items: [{ kind, id: null, why, replacedBy: null }] })}
`);
    persistMeta({ ...meta, durability: { ...meta.durability, [`pending/${scope()}/${name}`]: durabilityRecord({ now: t, uptimeMs: uptimeMs(), hrMs: hrMs() }) } });
    const dest = path.join(dir, backend.relPathOf(kind));
    atomic.ensureDir(path.dirname(dest));
    // 사본을 원자적 쓰기(fsync까지)로 확정한 뒤에야 부른 쪽이 그 자리를 바꾼다(#589 검토 — copyFileSync는 fsync를 보장하지 않는다)
    const r = atomic.readStrict(src);
    if (r.state !== 'ok') throw blocked('settings_unreadable');
    atomic.writeAtomic(dest, r.data);
    const back = atomic.readStrict(dest);
    if (back.state !== 'ok' || !back.data.equals(r.data)) throw blocked('verify_failed');
    return name;
  }

  /** 교체 사슬의 끝(그 끝이 사용자가 지운 것인지·지금 읽히는지). */
  function followReplacement(key) {
    const seen = new Set();
    let cur = key;
    while (meta.replacements[sk(cur)] && !seen.has(cur)) { seen.add(cur); cur = meta.replacements[sk(cur)]; }
    return cur;
  }
  function keyToKindId(key) {
    const i = key.indexOf('/');
    return i < 0 ? [key, undefined] : [key.slice(0, i), key.slice(i + 1)];
  }
  /** 사슬 끝이 지금 읽히거나 사용자가 지운 것이면 ok. */
  function chainEndOk(key) {
    const end = followReplacement(key);
    if (meta.userDeleted[sk(end)]) return { ok: true, end, by: 'user_deleted' };
    const [kind, id] = keyToKindId(end);
    const r = backend.read(kind, id);
    return r.state === 'ok' ? { ok: true, end, by: 'readable' } : { ok: false, end, reason: r.state === 'absent' ? 'replacement_missing' : 'replacement_unreadable' };
  }

  /**
   * 시작 때: 정본에서 "읽지 못함"으로 올린 미해결을 다시 읽어 본다(5절의 "다시 읽기" — 쓰기 없음). 이제 읽히는 항목과 목록 오류는
   * 내린다(목록 오류는 이어지는 복구가 지금 결과로 다시 올린다). 다른 이유의 미해결은 건드리지 않는다.
   */
  function recheckUnreadable() {
    if (mode === 'locked' || !backend) return;
    const reason = unreadableReason();
    const next = meta.unresolved.filter((u) => {
      if (u.reason !== reason) return true;
      if (String(u.detail ?? '').startsWith('list:')) return false;
      if (u.kind === 'store') return false;
      let r;
      try { r = backend.read(u.kind, u.id ?? undefined); } catch { return true; }
      // 목록은 배열이어야 읽힌 것이다(U6 — 객체로 해석되는 목록을 "읽힘"으로 내리면 다시 쓰일 때마다 미해결로 돌아와 버릴 수 없게 된다)
      if (u.kind === 'index' && r.state === 'ok') return !Array.isArray(r.value);
      return r.state === 'unreadable';
    });
    if (next.length !== meta.unresolved.length) persistMeta({ ...meta, unresolved: next });
  }

  /** 시작 때: 재부팅 확인 기록들을 관찰한다(세대·지연 삭제 묶음·교체본). */
  function observeDurability() {
    if (mode === 'locked') return; // 잠기면 기록하지 않는다(다음 정상 시작이 관찰한다)
    const obs = { now: now(), uptimeMs: uptimeMs(), hrMs: hrMs(), startId };
    const next = {};
    let changed = false;
    for (const [k, rec] of Object.entries(meta.durability)) {
      const r = observeReboot(rec, obs);
      next[k] = r;
      if (JSON.stringify(r) !== JSON.stringify(rec)) changed = true;
    }
    if (changed) persistMeta({ ...meta, durability: next });
  }

  /** 묶음 폴더에 BATCH.json 밖의 파일이 남았는가(하위 폴더 포함). 목록을 읽지 못하면 남은 것으로 본다. */
  function batchHasLeftovers(dir) {
    const walk = (d, top) => {
      const l = atomic.listDir(d);
      if (l.state !== 'ok') return true;
      for (const name of l.names) {
        if (top && name === BATCH_FILE) continue;
        let st;
        try { st = fs.statSync(path.join(d, name)); } catch { return true; }
        if (!st.isDirectory() || walk(path.join(d, name), false)) return true;
      }
      return false;
    };
    return walk(dir, true);
  }

  function listBatches() {
    const l = atomic.listDir(pendingRoot());
    if (l.state !== 'ok') return { state: 'unreadable', reason: l.reason };
    const out = [];
    for (const name of l.names) {
      const r = state.readJson(path.join(pendingRoot(), name, BATCH_FILE));
      out.push({ name, dir: path.join(pendingRoot(), name), batch: r.state === 'ok' ? r.value : null });
    }
    return { state: 'ok', batches: out };
  }

  /**
   * 지연 삭제함 정리(원칙 4). 잠김·관문 닫힘이면 하지 않는다. 각 묶음:
   *   - 기록이 없거나 깨짐 → 그대로 둔다(알림)
   *   - 대신한 새 사본(교체 사슬 끝)이 읽히지 않으면 → 되살린다. 되살릴 자리에 파일이 있으면 덮지 않고 restore_conflict
   *   - 옮긴 지 하루 + 그 묶음의 재부팅 확인 + 사슬 끝이 읽히거나 사용자가 지움 → 그 항목을 지운다
   * @returns {{ purged: string[], restored: string[], kept: Array<{ batch: string, reason: string }> }}
   */
  function maintainPending() {
    const out = { purged: [], restored: [], kept: [] };
    if (mode === 'locked' || gate !== 'open') return out;
    const lb = listBatches();
    if (lb.state !== 'ok') { out.kept.push({ batch: '*', reason: lb.reason }); return out; }
    const t = now();
    for (const { name, dir, batch } of lb.batches) {
      if (!batch || !Array.isArray(batch.items)) { out.kept.push({ batch: name, reason: 'batch_unreadable' }); continue; }
      const recKey = `pending/${scope()}/${name}`;
      let rec = meta.durability[recKey];
      if (!rec) {
        // 잃은 기록은 묶음 기록의 두 기준을 지키되(지금 값보다 작으면 올린다) 직전 관찰값을 지금 두 값으로 두고 확인되지 않은 채로
        // 다시 시작한다 — 되살린 시작에서는 확인하지 않는다. 묶음의 처음 값을 직전 관찰로 쓰면 기록을 잃기 전·뒤의 서로 다른 감소가
        // 재부팅으로 합쳐진다. hrAt이 없는 옛 묶음은 지금 값으로 채운다
        const u = uptimeMs();
        const h = hrMs();
        rec = {
          wallAt: batch.movedAt,
          uptimeAt: typeof batch.uptimeAt === 'number' ? Math.max(batch.uptimeAt, u) : u,
          hrAt: typeof batch.hrAt === 'number' ? Math.max(batch.hrAt, h) : h,
          lastUptime: u,
          lastHr: h,
          confirmed: false,
        };
        persistMeta({ ...meta, durability: { ...meta.durability, [recKey]: rec } });
      }
      let remaining = 0;
      for (const it of batch.items) {
        // 묶음 기록의 이유가 아는 값이 아니면(또는 교체인데 새 사본이 적혀 있지 않으면) 지우지도 되살리지도 않는다
        if (!it || !KNOWN_WHY.has(it.why) || (it.why === 'replaced' && typeof it.replacedBy !== 'string')) {
          remaining += 1; out.kept.push({ batch: name, reason: 'batch_unknown_why' }); continue;
        }
        let fileRel;
        try { fileRel = backend.relPathOf(it.kind, it.id ?? undefined); } catch { remaining += 1; out.kept.push({ batch: name, reason: 'batch_unknown_why' }); continue; }
        const pendingFile = path.join(dir, fileRel);
        let exists;
        try { exists = atomic.existsStrict(pendingFile); } catch { remaining += 1; out.kept.push({ batch: name, reason: 'pending_unreadable' }); continue; }
        if (!exists) continue;
        if (it.why === 'key_cleanup') {
          // 키가 든 옛 설정 사본(P3-25b-2): 키가 secrets.enc에 있고 지금 읽힐 때만 지운다. 읽히지 않으면 되살리지 않고 남긴다(설정 자리는
          // 키를 뺀 새 설정이 차지한다 — 되살리면 덮을 곳이 없다)
          let secretsOk = false;
          try { secretsOk = !!secretsReadable?.(); } catch { secretsOk = false; }
          if (!secretsOk) { remaining += 1; out.kept.push({ batch: name, reason: 'secrets_unreadable' }); continue; }
        }
        const key = itemKey(it.kind, it.id);
        let evidence = { ok: true };
        if (it.why === 'replaced') evidence = chainEndOk(it.replacedBy);
        if (!evidence.ok) {
          // 새 사본이 읽히지 않는다 — 되살린다(덮지 않는다)
          const target = backend.pathOf(it.kind, it.id ?? undefined);
          let occupied;
          try { occupied = atomic.existsStrict(target); } catch { occupied = true; }
          if (occupied) {
            addUnresolved([{ kind: it.kind, id: it.id ?? null, reason: 'restore_conflict', detail: name }]);
            remaining += 1;
            out.kept.push({ batch: name, reason: 'restore_conflict' });
          } else {
            atomic.moveAside(pendingFile, target);
            out.restored.push(key);
          }
          continue;
        }
        // 그 항목·그 종류·대신한 새 사본이 미해결이면 지우지 않는다(되살리기는 빈 자리에만 하므로 위에서 그대로 한다)
        const endBlocked = it.why === 'replaced' && evidence.by === 'readable' && blocksDeletion(...keyToKindId(evidence.end));
        if (blocksDeletion(it.kind, it.id) || endBlocked) { remaining += 1; out.kept.push({ batch: name, reason: 'unresolved' }); continue; }
        const old = t - batch.movedAt >= DAY_MS && t >= batch.movedAt;
        let confirmed = !!meta.durability[recKey]?.confirmed;
        // 대신한 새 사본(사슬 끝)의 최신 쓰기도 하루·재부팅 확인을 거쳐야 한다. 그 기록이 없으면(메타를 다시 만든 뒤 등) 지금부터
        // 새로 센다 — 기록 없음을 확인된 것으로 보지 않는다
        if (confirmed && it.why === 'replaced' && evidence.by === 'readable') {
          const endKey = sk(evidence.end);
          const endRec = meta.durability[endKey];
          if (!endRec) {
            persistMeta({ ...meta, durability: { ...meta.durability, [endKey]: durabilityRecord({ now: t, uptimeMs: uptimeMs(), hrMs: hrMs() }) } });
            confirmed = false;
          } else if (!(endRec.confirmed && t >= endRec.wallAt && t - endRec.wallAt >= DAY_MS)) {
            confirmed = false;
          }
        }
        if (!old || !confirmed) { remaining += 1; out.kept.push({ batch: name, reason: !old ? 'too_recent' : 'reboot_unconfirmed' }); continue; }
        fs.unlinkSync(pendingFile);
        out.purged.push(key);
      }
      if (remaining === 0 && batchHasLeftovers(dir)) {
        // 항목은 다 처리했는데 묶음 기록 밖의 파일(함께 옮겨 온 임시 파일 등)이 남았다 — 지우지 않고 묶음째 둔다
        out.kept.push({ batch: name, reason: 'batch_leftover' });
      } else if (remaining === 0) {
        // 묶음이 비었다 — 기록과 빈 폴더를 치운다(데이터가 아니다)
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 다음에 다시 */ }
        const { [recKey]: _gone, ...rest } = meta.durability;
        persistMeta({ ...meta, durability: rest });
      }
    }
    return out;
  }

  // ── 보관본 삭제(6절) ─────────────────────────────────────────────────────
  /**
   * 보관한 평문 원본의 삭제(자동 — 14일·두 번의 검사·재부팅 확인 / 바로 지우기 — manual). 항목별 근거(6절 3번):
   *   (a) 대응하는 암호화본을 지금 읽을 수 있다 (b) 암호화본이 없고 사용자가 지운 기록 (c) 암호화본이 없고 "새 id로 바뀜" 사슬의 끝이
   *   지금 읽히거나 사용자가 지운 것. (a)·(c)의 근거 사본은 쓴 지 하루가 지났고 재부팅이 확인된 것(자동만 — 바로 지우기는 사용자가
   *   확인한 것이라 이 조건을 보지 않는다: 해석, 멈춤 ②에서 확인).
   * @param {{ archive: ReturnType<import('./plainArchive').createPlainArchive>, manual?: boolean, keys?: string[] }} o
   */
  function archiveMaintenance({ archive, manual = false, keys = null, dryRun = false }) {
    const out = { due: false, deleted: [], kept: [] };
    // 바로 지우기는 쓰기 관문이 닫혀 있으면(세대 전환 뒤 설정 맞추기 전) 하지 않는다(멈춤 ② T7). 자동은 주기 작업이 이미 막는다
    if (manual && mode !== 'locked' && gate !== 'open') throw blocked('write_gate');
    if (mode !== 'encrypted') return out;
    const mr = archive.readManifest();
    if (mr.state !== 'ok') { out.kept.push({ key: '*', reason: mr.state === 'absent' ? 'no_archive' : 'manifest_unreadable' }); return out; }
    const t = now();
    const unresolvedKeys = new Set(meta.unresolved.map((u) => itemKey(u.kind, u.id)));
    // 근거 사본의 조건(6절 3번): 쓴 지 하루 — 자동·바로 지우기 공통. 재부팅 확인은 자동만(바로 지우기는 사용자가 확인한 것).
    // 기록이 없으면 지금부터 센다(그때는 지우지 않는다)
    const started = {};
    const durable = (key) => {
      const k = sk(key);
      const r = meta.durability[k];
      if (!r) { started[k] = durabilityRecord({ now: t, uptimeMs: uptimeMs(), hrMs: hrMs() }); return false; }
      const dayOk = t >= r.wallAt && t - r.wallAt >= DAY_MS;
      return manual ? dayOk : !!(r.confirmed && dayOk);
    };
    const evidenceFor = (entry) => {
      const key = itemKey(entry.kind, entry.id);
      const cur = backend.read(entry.kind, entry.id ?? undefined);
      if (cur.state === 'ok') return durable(key) ? { ok: true } : { ok: false, reason: 'not_durable_yet' };
      if (cur.state === 'unreadable') return { ok: false, reason: 'current_unreadable' };
      if (meta.userDeleted[sk(key)]) return { ok: true };
      if (meta.replacements[sk(key)]) {
        const end = followReplacement(key);
        if (meta.userDeleted[sk(end)]) return { ok: true };
        const [k, i] = keyToKindId(end);
        const r = backend.read(k, i);
        if (r.state !== 'ok') return { ok: false, reason: 'replacement_unreadable' };
        return durable(end) ? { ok: true } : { ok: false, reason: 'not_durable_yet' };
      }
      return { ok: false, reason: 'no_evidence' };
    };
    const d = archive.decideDeletion({
      manifest: mr.manifest, archive: meta.archive, now: t, locked: false, unresolvedKeys, manual,
      autoDisabled: !manual && !!meta.archive.autoDisabled, evidenceFor,
    });
    persistMeta({
      ...meta,
      archive: { ...meta.archive, lastSeenAt: d.archive.lastSeenAt, dueObservedAt: d.archive.dueObservedAt },
      durability: { ...meta.durability, ...started },
    });
    out.due = d.due;
    out.kept = d.kept;
    if (!d.due) return out;
    const targets = keys ? d.deletable.filter((k) => keys.includes(k)) : d.deletable;
    // 미리 보기(바로 지우기의 확인 창에 보일 수) — 지우지 않는다. 확인 창이 닫힌 뒤 다시 판정한다(5절)
    if (dryRun) return { ...out, deletable: targets };
    const res = archive.deleteArchived({ manifest: mr.manifest, keys: targets, now: t, by: manual ? 'user' : 'auto' });
    archive.writeManifest(res.manifest);
    out.deleted = res.deleted;
    out.kept = [...out.kept, ...res.skipped];
    return out;
  }

  // ── 주기 작업 · 정합 검사 · 요약(P3-24c) ────────────────────────────────
  /**
   * 정합 검사(4절 끝 — 시작 때 · 6시간마다 · 바로 지우기 전): 암호화 정본에서 옛 경로의 평문을 본다(대조된 원본은 보관, 이전 때 읽지
   * 못했던 원본이 이제 읽히면 다시 읽기, 그 밖은 새로 생긴 평문으로 미해결). 시작 때와 같은 코드(reconcileLegacy)다.
   */
  function integrityCheck() {
    if (mode !== 'encrypted' || gate !== 'open' || !opts.plain || !opts.archive) return { archived: [], reread: [] };
    const rec = reconcileLegacy({ plain: opts.plain, archive: opts.archive, gen: backend, scope: scope(), meta, runId: pointer.runId ?? startId, now, uptimeMs, hrMs });
    if (JSON.stringify(rec.meta) !== JSON.stringify(meta)) persistMeta(rec.meta);
    return { archived: rec.archived, reread: rec.reread };
  }

  /**
   * 직전 세대를 14일 뒤 자동으로 내려놓는다(8절 "직전 세대의 정리" — 확인받는 것 B). 보관본 자동 삭제와 같은 시계 조건(시계가 뒤로
   * 가지 않음 · 기한 경과를 서로 다른 두 번의 검사에서 봄)에 저장소의 직접 판정(canRetirePrevious — 지금 세대의 재부팅 확인 · 온전함)을
   * 더한다. 내려놓은 세대는 다음 시작의 정리(cleanupRetired)가 같은 확인을 다시 하고 지운다.
   */
  function retirePreviousIfDue() {
    if (mode !== 'encrypted' || !pointer || pointer.prevGen === null || gate !== 'open') return { retired: null, reason: 'not_applicable' };
    const t = now();
    const at = Date.parse(pointer.prevGenAt ?? '');
    const prev = meta.prevGenRetire?.gen === pointer.prevGen ? meta.prevGenRetire : { gen: pointer.prevGen, lastSeenAt: null, dueObservedAt: [] };
    const clockBack = prev.lastSeenAt !== null && t < prev.lastSeenAt;
    const reached = Number.isFinite(at) && t >= at && t - at >= PREV_GEN_KEEP_MS;
    const rec = { gen: prev.gen, lastSeenAt: clockBack ? prev.lastSeenAt : t, dueObservedAt: clockBack ? [] : [...prev.dueObservedAt] };
    if (!clockBack && reached && !rec.dueObservedAt.includes(t)) rec.dueObservedAt.push(t);
    if (JSON.stringify(rec) !== JSON.stringify(meta.prevGenRetire ?? null)) persistMeta({ ...meta, prevGenRetire: rec });
    if (clockBack) return { retired: null, reason: 'clock_back' };
    if (!reached) return { retired: null, reason: 'not_due' };
    if (rec.dueObservedAt.length < 2) return { retired: null, reason: 'due_once' };
    const can = gens.canRetirePrevious();
    if (!can.ok) return { retired: null, reason: can.reason };
    const n = pointer.prevGen;
    persistPointer({ ...pointer, prevGen: null, prevGenAt: null, retired: [...pointer.retired, n] });
    retiredThisRun.add(n); // 이번 실행에서는 지우지 않는다(1절)
    return { retired: n };
  }

  // 화면에 보일 요약(보관본 · 암호화 뒤 관리 밖 평문 지연 삭제함 — 위험 15). 상태를 부를 때마다 디스크를 읽지 않게 여기 둔다
  let summary = { archive: null, plainPending: null, discarded: null, strays: null };
  function refreshSummary() {
    const next = { archive: null, plainPending: null, discarded: null, strays: null };
    if (mode === 'encrypted' && opts.archive) {
      const mr = opts.archive.readManifest();
      if (mr.state === 'ok') {
        const live = Object.values(mr.manifest.items).filter((e) => !e.deletedAt && !e.resolvedAt);
        next.archive = { items: live.filter((e) => !e.stray).length, strays: live.filter((e) => e.stray).length };
      } else if (mr.state === 'unreadable') {
        next.archive = { unreadable: true };
      }
    }
    if (mode === 'encrypted') {
      const l = atomic.listDir(state.paths.plainPendingDir);
      next.plainPending = l.state === 'ok' ? { batches: l.names.length } : { unreadable: true };
    }
    if (mode !== 'locked') Object.assign(next, resolver.counts()); // 버린 것 · 들인 원천(plain-archivediscarded · strays)
    summary = next;
    return summary;
  }

  // 푸는 동작(5절 표 — P3-24c-2). 규칙은 storeResolve.js
  const resolver = createResolver({
    mode: () => mode, gate: () => gate, backend: () => backend, pointer: () => pointer, meta: () => meta,
    persistMeta, persistPointer, writeValue, loadIndexStrict, sk, pendingRoot, blocked, addUnresolved,
    plain: opts.plain, archive: opts.archive, state, atomic, fs, now, uptimeMs, hrMs, randomHex,
  });
  /** 미해결 하나를 푼다(셸 확인 창이 닫힌 뒤 — 항목은 지금 목록에서 다시 찾는다) */
  function resolveUnresolved(req) {
    const out = resolver.resolve(req);
    refreshSummary();
    return out;
  }
  /** 미해결 하나와 그 푸는 동작(확인 창에 보일 것 — 없으면 null) */
  function findUnresolved(req) {
    const u = resolver.find(req);
    return u ? { ...u, actions: actionsFor(u) } : null;
  }

  /**
   * 암호화로 넘어간 뒤 관리 밖에 남은 평문 지연 삭제함(wr-eval-data\pending-delete\ — 1절 · 위험 15)의 묶음 이름. 지우기는 사용자가 확인한
   * 것만(deletePlainPending). 암호화 정본에서만.
   */
  function plainPendingBatches() {
    if (mode === 'locked') throw blocked('locked');
    if (mode !== 'encrypted') throw blocked('plain_mode'); // 평문 모드에서는 저장소가 관리하는 지연 삭제함이다
    const l = atomic.listDir(state.paths.plainPendingDir);
    if (l.state !== 'ok') throw blocked('state_unreadable');
    return l.names;
  }
  /** 확인 창에 보인 묶음만 지운다(창이 닫힌 뒤 다시 본다 — 그사이 사라진 것은 건너뛴다). */
  function deletePlainPending(names) {
    if (mode !== 'locked' && gate !== 'open') throw blocked('write_gate'); // 멈춤 ② T7
    const shown = new Set(names);
    const now0 = plainPendingBatches();
    const deleted = [];
    const kept = [];
    for (const name of now0) {
      if (!shown.has(name)) continue;
      try {
        fs.rmSync(path.join(state.paths.plainPendingDir, name), { recursive: true, force: true });
        deleted.push(name);
      } catch (err) {
        kept.push({ batch: name, reason: err?.code || 'EIO' });
      }
    }
    // 지운 묶음의 재부팅 확인 기록도 치운다(데이터가 아니다)
    const durability = Object.fromEntries(Object.entries(meta.durability).filter(([k]) => !deleted.some((n) => k === `pending/plain/${n}`)));
    if (Object.keys(durability).length !== Object.keys(meta.durability).length) persistMeta({ ...meta, durability });
    refreshSummary();
    return { deleted, kept };
  }

  /**
   * 주기 작업(6절 — 창을 만든 직후 1회 + 6시간마다): 재부팅 관찰 → 정합 검사 → 지연 삭제함 정리 → 보관본 자동 삭제 → 직전 세대 정리 →
   * 요약. 잠김·쓰기 관문 닫힘이면 하지 않는다. 한 단계가 실패해도 다음 단계는 한다(실패는 돌려준다 — 다음 주기에 다시).
   */
  function maintenance() {
    const out = { ran: false, errors: [] };
    if (mode === 'locked' || gate !== 'open') return out;
    out.ran = true;
    const step = (name, fn) => {
      try { out[name] = fn(); } catch (err) { out.errors.push(`${name}:${err?.blockCode || err?.code || 'error'}`); }
    };
    step('observe', () => observeDurability());
    step('integrity', () => integrityCheck());
    step('pending', () => maintainPending());
    if (mode === 'encrypted' && opts.archive) step('archive', () => archiveMaintenance({ archive: opts.archive }));
    step('previous', () => retirePreviousIfDue());
    step('summary', () => refreshSummary());
    return out;
  }

  // ── 16채널 연산 ──────────────────────────────────────────────────────────
  function loadIndexStrict() {
    const r = backend.read('index');
    if (r.state === 'absent') return [];
    if (r.state === 'ok' && Array.isArray(r.value)) return r.value;
    addUnresolved([{ kind: 'index', id: null, reason: unreadableReason(), detail: r.state === 'ok' ? 'shape' : r.reason }]);
    return null;
  }

  /**
   * 목록 전체를 바꾸는 쓰기(전체 저장·이름 붙여 저장): 지금 목록에서 빠지게 되는 환자 가운데 미해결인 것이 있으면 거부한다
   * (읽기에서 빠진 미해결 환자가 목록에서 조용히 사라지지 않게 — 5절 "그것을 가리키는 목록").
   */
  function assertIndexReplaceable(nextIds) {
    const current = loadIndexStrict();
    if (current === null) throw blocked('unresolved');
    const keep = new Set(nextIds);
    for (const m of current) {
      const id = m && validId(m.id);
      if (!id || keep.has(id)) continue;
      if (isUnresolved('patients', id)) throw blocked('unresolved');
      // 빠지게 되는 환자의 파일이 없거나 읽히지 않으면 조용히 빼지 않는다(목록이 가리키는데 없는 환자 — 미해결로 올린다)
      const r = backend.read('patients', id);
      if (r.state === 'absent') { addUnresolved([{ kind: 'patients', id, reason: 'listed_missing' }]); throw blocked('unresolved'); }
      if (r.state === 'unreadable') { addUnresolved([{ kind: 'patients', id, reason: unreadableReason(), detail: r.reason }]); throw blocked('unresolved'); }
    }
  }

  const ops = {
    loadAllPatients() {
      assertReadable();
      const index = loadIndexStrict() ?? [];
      const patients = [];
      for (const m of index) {
        const id = m && validId(m.id);
        if (!id) continue;
        const r = backend.read('patients', id);
        if (r.state === 'ok') patients.push(r.value);
        else if (r.state === 'unreadable') addUnresolved([{ kind: 'patients', id, reason: unreadableReason(), detail: r.reason }]);
        else addUnresolved([{ kind: 'patients', id, reason: 'listed_missing' }]); // 목록이 가리키는데 없다
      }
      return patients;
    },
    loadPatient(id) {
      assertReadable();
      const safe = validId(id);
      if (!safe) throw new Error(`Invalid id: ${String(id).slice(0, 50)}`);
      return readValue('patients', safe);
    },
    savePatient(patient) {
      const id = validId(patient?.id);
      if (!id) throw new Error(`Invalid id: ${String(patient?.id).slice(0, 50)}`);
      assertWritable([['patients', id], ['index', null]]);
      const index = loadIndexStrict();
      if (index === null) throw blocked('unresolved');
      writeValue('patients', id, patient);
      const next = [...index];
      const at = next.findIndex((m) => m.id === id);
      if (at >= 0) next[at] = indexMeta(patient); else next.push(indexMeta(patient));
      writeValue('index', undefined, next);
    },
    deletePatient(id) {
      const safe = validId(id);
      if (!safe) throw new Error(`Invalid id: ${String(id).slice(0, 50)}`);
      assertWritable([['patients', safe], ['index', null]]);
      const index = loadIndexStrict();
      if (index === null) throw blocked('unresolved');
      // 목록을 먼저 고치고 파일을 옮긴다(끊겨도 "목록이 가리키는데 없는 환자"가 생기지 않는다)
      writeValue('index', undefined, index.filter((m) => m.id !== id));
      if (moveToPendingBatch([{ kind: 'patients', id: safe, why: 'user_deleted' }])) {
        persistMeta({ ...meta, userDeleted: { ...meta.userDeleted, [sk(itemKey('patients', safe))]: now() } });
      }
    },
    saveAllPatients(patients) {
      const ids = patients.map((p) => validId(p?.id));
      ids.forEach((id, i) => { if (!id) throw new Error(`Invalid id: ${String(patients[i]?.id).slice(0, 50)}`); });
      assertWritable([['index', null], ...ids.map((id) => ['patients', id])]);
      assertIndexReplaceable(ids);
      const index = [];
      for (const p of patients) { writeValue('patients', p.id, p); index.push(indexMeta(p)); }
      writeValue('index', undefined, index);
    },
    loadItems() {
      assertReadable();
      const l = backend.list('saved');
      if (l.state !== 'ok') {
        addUnresolved([{ kind: 'saved', id: null, reason: unreadableReason(), detail: `list:${l.reason}` }]);
        return [];
      }
      if (l.badNames.length) addUnresolved(l.badNames.map((n) => ({ kind: 'saved', id: null, reason: 'bad_name', detail: n })));
      const items = [];
      for (const id of l.ids) { const v = readValue('saved', id); if (v) items.push(v); }
      return sortItems(items);
    },
    saveItem(item) {
      const id = validId(item?.id);
      if (!id) throw new Error(`Invalid id: ${String(item?.id).slice(0, 50)}`);
      assertWritable([['saved', id]]);
      writeValue('saved', id, item);
    },
    deleteItem(id) {
      const safe = validId(id);
      if (!safe) throw new Error(`Invalid id: ${String(id).slice(0, 50)}`);
      assertWritable([['saved', safe]]);
      if (moveToPendingBatch([{ kind: 'saved', id: safe, why: 'user_deleted' }])) {
        persistMeta({ ...meta, userDeleted: { ...meta.userDeleted, [sk(itemKey('saved', safe))]: now() } });
      }
    },
    saveAutosave(data) {
      assertWritable([['autosave', null]]);
      writeValue('autosave', undefined, data);
    },
    loadAutosave() {
      assertReadable();
      return readValue('autosave');
    },
    clearAutosave() {
      assertWritable([['autosave', null]]);
      moveToPendingBatch([{ kind: 'autosave', why: 'cleared' }]); // "바뀜" 기록은 남기지 않는다(6절)
    },
    saveSettings(settings) {
      assertWritable([['settings', null]]);
      // 들어온 키 칸·상태 칸은 버리고 저장돼 있던 것을 다시 붙인다 — 설정 쓰기가 키를 지우지 않는다(7절, P3-25b). 저장된 설정을 읽지
      // 못하면 쓰지 않는다(덮어 지우지 않게)
      const cur = backend.read('settings');
      if (cur.state === 'unreadable') {
        addUnresolved([{ kind: 'settings', id: null, reason: unreadableReason(), detail: cur.reason }]);
        throw blocked('unresolved');
      }
      writeValue('settings', undefined, carryKeyFields(settings, cur.state === 'ok' ? cur.value : null));
    },
    loadSettings() {
      assertReadable();
      // 키 칸·셸 전용 상태 칸은 화면에 내주지 않는다(7절 — 키가 화면으로 새는 길을 막는다)
      return stripKeyFields(readValue('settings'));
    },
    /**
     * 설정 원본(키 칸 포함 — API 키 저장소만 쓴다, P3-25a). 없으면 null, 읽지 못하거나 객체가 아니면 거부(빈 값으로 덮지 않게).
     * 잠김이면 거부, 미해결이 있어도 읽는다(키는 세대 밖 — 5절 표).
     */
    readSettingsRaw() {
      assertReadable();
      const r = backend.read('settings');
      if (r.state === 'absent') return null;
      if (r.state !== 'ok' || !isContainer(r.value) || Array.isArray(r.value)) throw blocked('settings_unreadable');
      return r.value;
    },
    /** 재부팅 확인 기록을 지금부터 센다(API 키를 정하거나 지운 쓰기 — localStorage 사본을 지워도 되는지, P3-25b). 잠겼으면 하지 않는다 */
    startDurability(key) {
      if (mode === 'locked') return;
      persistMeta({ ...meta, durability: { ...meta.durability, [key]: durabilityRecord({ now: now(), uptimeMs: uptimeMs(), hrMs: hrMs() }) } });
    },
    /** 그 기록의 재부팅이 확인됐고 쓴 지 하루가 지났는가(원칙 4 — U5. 기록이 없으면 아니다, 시계가 뒤로 가면 아니다) */
    durabilityConfirmed(key) {
      const rec = meta.durability[key];
      if (!rec?.confirmed || typeof rec.wallAt !== 'number') return false;
      const t = now();
      return t >= rec.wallAt && t - rec.wallAt >= DAY_MS;
    },
    /** 평문 모드의 설정 원본 쓰기(API 키 칸 · 셸 전용 상태 칸 — P3-25a). 평문 모드 · 쓰기 관문이 열렸을 때만 */
    writeSettingsRaw(next) {
      assertReadable();
      if (mode !== 'plain') throw blocked('not_plain');
      if (gate !== 'open') throw blocked('write_gate');
      writeValue('settings', undefined, next);
    },
    /** secrets.enc가 지금 읽히는지 알려 주는 함수(연결부가 정한다 — P3-25b-2) */
    setSecretsReadable(fn) { secretsReadable = typeof fn === 'function' ? fn : null; },

    /**
     * 암호화 모드에서 키 정리가 끝난 뒤(P3-25b-2 — 부르는 쪽 aiKeyStore가 판정): 지금 세대의 settings.enc에서 키 칸·셸 전용 상태 칸을
     * 지운다. 키가 든 지금 파일은 지연 삭제함 묶음에 **복사**해 두고(why key_cleanup — secrets.enc가 읽히면 하루 + 재부팅 뒤 지운다)
     * 그 자리에 키를 뺀 설정을 쓴다(설정 파일이 없는 순간이 없게). 평문 모드는 하지 않는다(파일의 키가 정본이다). 했으면 true.
     */
    stripSettingsKeyFields() {
      if (mode !== 'encrypted') return false;
      if (gate !== 'open') throw blocked('write_gate');
      const r = backend.read('settings');
      if (r.state === 'absent') return false;
      if (r.state !== 'ok' || !isContainer(r.value) || Array.isArray(r.value)) throw blocked('settings_unreadable');
      if (!ALL_FIELDS.some((k) => Object.prototype.hasOwnProperty.call(r.value, k))) return false;
      copyToPendingBatch('settings', 'key_cleanup');
      writeValue('settings', undefined, stripKeyFields(r.value));
      return true;
    },

    /**
     * 보관 폴더의 평문 settings.json에서 키 칸을 지운다(P3-25b-2 — 보관 목록의 sha256도 새 내용으로, 원칙 1의 예외). 해석되지 않는
     * 파일은 키를 지웠다고 보장할 수 없어 크기·해시만 남긴 자리 표시로 바꾼다(storeResolve와 같은 규칙). 파일을 먼저, 목록을 나중에
     * 쓴다(그 사이 끊기면 목록과 해시가 달라 그 보관본은 지우지 않고 남는다 — 지우지 않는 쪽).
     */
    stripArchiveSettingsKeys() {
      if (mode !== 'encrypted' || !opts.archive) return [];
      const mr = opts.archive.readManifest();
      if (mr.state !== 'ok') return [];
      let m = mr.manifest;
      const done = [];
      for (const [key, e] of Object.entries(m.items)) {
        if (e.kind !== 'settings' || e.deletedAt) continue;
        const abs = path.join(state.paths.dataDir, ...key.split('/'));
        const next = strippedSettingsText(abs);
        if (next === null) continue;
        atomic.writeAtomic(abs, next);
        m = { ...m, items: { ...m.items, [key]: { ...e, sha256: crypto.createHash('sha256').update(next, 'utf8').digest('hex'), keysStrippedAt: now() } } };
        done.push(key);
      }
      if (done.length) opts.archive.writeManifest(m);
      return done;
    },

    /**
     * 떼어 둔 폴더(secure-locked-*)의 평문 settings.json에서 키 칸을 지운다(멈춤 ② 넘김 · P3-25b-2). 암호화된 secure 아래는 건드리지
     * 않는다. providers: 지울 업체 — 그 업체의 키가 지금 키 저장소에 정해졌거나(set) 사용자가 지운(cleared) 것만(U5 — 떼어 둔 사본이
     * 그 키의 유일한 사본일 수 있다). 해석되지 않는 파일은 모든 업체를 지울 수 있을 때만 가린다.
     * @param {string[]} providers
     */
    stripDetachedSettingsKeys(providers = []) {
      if (mode !== 'encrypted') return [];
      const strip = Object.keys(KEY_FIELD).filter((p) => providers.includes(p));
      if (strip.length === 0) return [];
      const all = strip.length === Object.keys(KEY_FIELD).length;
      const strippedText = (abs) => {
        if (all) return strippedSettingsText(abs);
        const rr = atomic.readStrict(abs);
        if (rr.state !== 'ok') return null;
        let v;
        try { v = JSON.parse(rr.data.toString('utf8')); } catch { return null; } // 일부 업체만 지울 수는 없다 — 그대로 둔다
        if (!isContainer(v) || Array.isArray(v)) return null;
        const fields = strip.map((p) => KEY_FIELD[p]).filter((f) => Object.prototype.hasOwnProperty.call(v, f));
        if (fields.length === 0) return null;
        const next = { ...v }; // 셸 전용 상태 칸은 키가 아니다 — 일부 업체만 지울 때는 그대로 둔다
        for (const f of fields) delete next[f];
        return JSON.stringify(next, null, 2);
      };
      const l = atomic.listDir(state.paths.dataDir);
      if (l.state !== 'ok') return [];
      const done = [];
      const walk = (dir, depth) => {
        if (depth > 6) return;
        const ls = atomic.listDir(dir);
        if (ls.state !== 'ok') return;
        for (const n of ls.names) {
          const p = path.join(dir, n);
          let st;
          try { st = fs.statSync(p); } catch { continue; }
          if (st.isDirectory()) { if (!(depth === 0 && n === 'secure')) walk(p, depth + 1); continue; }
          if (n !== 'settings.json') continue;
          const next = strippedText(p);
          if (next === null) continue;
          atomic.writeAtomic(p, next);
          done.push(path.relative(state.paths.dataDir, p));
        }
      };
      for (const n of l.names) if (n.startsWith('secure-locked-')) walk(path.join(state.paths.dataDir, n), 0);
      return done;
    },
    loadPresets() {
      assertReadable();
      const r = backend.read('presets');
      if (r.state === 'absent') return [];
      if (r.state === 'ok') return Array.isArray(r.value) ? r.value : [];
      // 읽지 못함 — 빈 목록을 돌려주지 않는다(뒤따르는 저장이 덮어쓰지 못하게, 3·4절)
      addUnresolved([{ kind: 'presets', id: null, reason: unreadableReason(), detail: r.reason }]);
      throw blocked('unresolved');
    },
    savePresets(presets) {
      assertWritable([['presets', null]]);
      writeValue('presets', undefined, Array.isArray(presets) ? presets : []);
      if (pointer && pointer.presetsInitialized !== true) persistPointer({ ...pointer, presetsInitialized: true });
    },

    /**
     * 화면의 localStorage 저장분 → 저장소(fs-migrate, 4절). 이미 있는 항목을 덮어쓰지 않는다. 같은 id인데 내용이 다르면 그 항목을
     * 미해결(legacy_conflict)로 올리고 표식을 켜지 않는다(화면에는 { migrated: false, blocked: true }).
     */
    migrateLegacy({ savedItems, autoSave, settings } = {}) {
      if (mode === 'locked' || gate !== 'open' || meta.unresolved.length > 0) return { migrated: false, blocked: true };
      if (pointer?.fileStoreInitialized === true) return { migrated: false };
      const hasAny = (Array.isArray(savedItems) && savedItems.length > 0) || !!autoSave?.patients || !!settings;
      if (pointer?.fileStoreInitialized === 'unknown') {
        if (!hasAny) return { migrated: false, blocked: true };
        addUnresolved([{ kind: 'legacy', id: null, reason: 'legacy_pending' }]);
        return { migrated: false, blocked: true };
      }
      const writes = []; // [kind, id, value]
      if (Array.isArray(savedItems)) {
        for (const item of savedItems) {
          const id = validId(item?.id);
          if (!id) throw new Error(`Invalid id: ${String(item?.id).slice(0, 50)}`);
          writes.push(['saved', id, item]);
          for (const p of item.patients ?? []) {
            const pid = validId(p?.id);
            if (!pid) throw new Error(`Invalid id: ${String(p?.id).slice(0, 50)}`);
            writes.push(['patients', pid, p]);
          }
        }
      }
      if (autoSave && autoSave.patients) {
        writes.push(['autosave', undefined, autoSave]);
        for (const p of autoSave.patients) {
          const pid = validId(p?.id);
          if (!pid) throw new Error(`Invalid id: ${String(p?.id).slice(0, 50)}`);
          writes.push(['patients', pid, p]);
        }
        writes.push(['index', undefined, autoSave.patients.map(indexMeta)]);
      } else {
        writes.push(['index', undefined, []]);
      }
      // 들어온 설정의 키 칸·상태 칸은 버린다 — 키는 1회 정리(ai-key-adopt-legacy)로만 들인다(7절)
      if (settings) writes.push(['settings', undefined, stripKeyFields(settings)]);

      const conflicts = [];
      const plan = [];
      const seen = new Map();
      for (const [kind, id, value] of writes) {
        const key = itemKey(kind, id);
        if (seen.has(key)) { if (!sameContent(seen.get(key), value)) conflicts.push({ kind, id: id ?? null, reason: 'legacy_conflict' }); continue; }
        seen.set(key, value);
        const r = backend.read(kind, id);
        if (r.state === 'absent') plan.push([kind, id, value]);
        else if (r.state === 'ok' && sameContent(kind === 'settings' ? stripKeyFields(r.value) : r.value, value)) continue; // 이미 들인 것(설정은 키 칸을 빼고 견준다)
        else if (kind === 'index' && r.state === 'ok' && Array.isArray(r.value) && r.value.length === 0 && Array.isArray(value) && value.length === 0) continue;
        else conflicts.push({ kind, id: id ?? null, reason: 'legacy_conflict' });
      }
      const conflictKeys = new Set(conflicts.map((c) => itemKey(c.kind, c.id)));
      for (const [kind, id, value] of plan) if (!conflictKeys.has(itemKey(kind, id))) writeValue(kind, id, value);
      if (conflicts.length) { addUnresolved(conflicts); return { migrated: false, blocked: true }; }
      if (pointer) persistPointer({ ...pointer, fileStoreInitialized: true });
      return { migrated: true };
    },

    /**
     * 이름 붙여 저장(5절, store-save-named): 한 동기 구간에서 새 항목 저장 → 되읽어 확인 → 전체 환자 저장 →
     * 옛 id와 자동저장을 지연 삭제함으로("새 id로 바뀜" 기록). 거부 판정은 맨 앞에서 한 번.
     */
    saveNamed({ item, patients, replacesId } = {}) {
      const id = validId(item?.id);
      if (!id) throw new Error(`Invalid id: ${String(item?.id).slice(0, 50)}`);
      const oldId = replacesId === undefined || replacesId === null ? null : validId(replacesId);
      if (replacesId !== undefined && replacesId !== null && !oldId) throw new Error(`Invalid id: ${String(replacesId).slice(0, 50)}`);
      const pats = Array.isArray(patients) ? patients : [];
      const pids = pats.map((p) => validId(p?.id));
      pids.forEach((pid, i) => { if (!pid) throw new Error(`Invalid id: ${String(pats[i]?.id).slice(0, 50)}`); });
      assertWritable([['saved', id], ...(oldId ? [['saved', oldId]] : []), ['autosave', null], ['index', null], ...pids.map((pid) => ['patients', pid])]);
      assertIndexReplaceable(pids);

      writeValue('saved', id, item);
      const back = backend.read('saved', id);
      if (back.state !== 'ok' || !sameContent(back.value, item)) throw Object.assign(new Error('store: saved item readback mismatch'), { code: 'VERIFY' });
      const index = [];
      for (const p of pats) { writeValue('patients', p.id, p); index.push(indexMeta(p)); }
      writeValue('index', undefined, index);

      const newKey = itemKey('saved', id);
      const moves = [];
      if (oldId && oldId !== id) moves.push({ kind: 'saved', id: oldId, why: 'replaced', replacedBy: newKey });
      moves.push({ kind: 'autosave', why: 'replaced', replacedBy: newKey });
      persistMeta({ ...meta, durability: { ...meta.durability, [sk(newKey)]: durabilityRecord({ now: now(), uptimeMs: uptimeMs(), hrMs: hrMs() }) } });
      // 옮긴 것에만 "새 id로 바뀜"을 남긴다(옮기다 끊기면 기록이 없다 — 보관 원본을 지울 근거가 생기지 않는 쪽)
      const batch = moveToPendingBatch(moves);
      if (batch) {
        const replacements = { ...meta.replacements };
        for (const m of batch.moved) replacements[sk(itemKey(m.kind, m.id))] = newKey;
        persistMeta({ ...meta, replacements });
      }
    },

    /**
     * 이관 스냅샷(10절, store-migration-snapshot): 한 동기 구간에서 전부 엄격하게 읽어 데이터 전체 또는 blocked만 돌려준다.
     */
    migrationSnapshot() {
      const empty = { savedItems: [], indexedPatients: [], autoSave: null, customPresets: [], summary: { savedItemCount: 0, indexedPatientCount: 0, hasAutosave: false } };
      if (mode === 'locked') return { ...empty, blocked: true, reason: 'store_locked', items: [] };
      if (meta.unresolved.length) return { ...empty, blocked: true, reason: 'store_unresolved', items: meta.unresolved };
      const fail = (kind, id, reason) => ({ ...empty, blocked: true, reason: 'store_unresolved', items: [{ kind, id: id ?? null, reason: unreadableReason(), detail: reason }] });
      const l = backend.list('saved');
      if (l.state !== 'ok') return fail('saved', null, l.reason);
      if (l.badNames.length) return { ...empty, blocked: true, reason: 'store_unresolved', items: l.badNames.map((n) => ({ kind: 'saved', id: null, reason: 'bad_name', detail: n })) };
      const savedItems = [];
      for (const id of l.ids) { const r = backend.read('saved', id); if (r.state !== 'ok') return fail('saved', id, r.reason ?? r.state); savedItems.push(r.value); }
      const ir = backend.read('index');
      if (ir.state === 'unreadable' || (ir.state === 'ok' && !Array.isArray(ir.value))) return fail('index', null, ir.state === 'ok' ? 'shape' : ir.reason);
      const indexedPatients = [];
      for (const m of ir.state === 'ok' ? ir.value : []) {
        const id = m && validId(m.id);
        if (!id) return { ...empty, blocked: true, reason: 'store_unresolved', items: [{ kind: 'index', id: null, reason: 'bad_id' }] };
        const r = backend.read('patients', id);
        if (r.state !== 'ok') return { ...empty, blocked: true, reason: 'store_unresolved', items: [{ kind: 'patients', id, reason: r.state === 'absent' ? 'listed_missing' : unreadableReason(), ...(r.reason ? { detail: r.reason } : {}) }] };
        indexedPatients.push(r.value);
      }
      const ar = backend.read('autosave');
      if (ar.state === 'unreadable') return fail('autosave', null, ar.reason);
      const pr = backend.read('presets');
      if (pr.state === 'unreadable') return fail('presets', null, pr.reason);
      const autoSave = ar.state === 'ok' ? ar.value : null;
      const customPresets = pr.state === 'ok' && Array.isArray(pr.value) ? pr.value : [];
      return {
        savedItems, indexedPatients, autoSave, customPresets,
        summary: { savedItemCount: savedItems.length, indexedPatientCount: indexedPatients.length, hasAutosave: !!autoSave },
      };
    },

    /** 창을 띄우기 전의 확인(사유 또는 null) */
    backupPreflight() { return backupBlockReason(); },

    /**
     * 백업에 담을 여섯 가지를 **한 번의 동기 구간에서** 엄격하게 읽는다(그 사이 쓰기가 끼어들 수 없다 — F2). 하나라도 읽지 못하거나
     * 규칙에 안 맞는 이름이 있으면 일부만 내주지 않고 거부한다(unresolved). 설정은 그대로 돌려준다 — API 키 칸은 백업 형식이 뺀다.
     * @returns {Array<{ kind: string, id?: string, value: unknown }>}
     */
    backupSnapshot() {
      const why = backupBlockReason();
      if (why) throw blocked(why);
      const entries = [];
      for (const kind of ['saved', 'patients']) {
        const l = backend.list(kind);
        if (l.state !== 'ok' || l.badNames.length) throw blocked('unresolved');
        for (const id of l.ids) {
          const r = backend.read(kind, id);
          if (r.state !== 'ok') throw blocked('unresolved');
          entries.push({ kind, id, value: r.value });
        }
      }
      for (const kind of ['index', 'autosave', 'settings', 'presets']) {
        const r = backend.read(kind);
        if (r.state === 'unreadable') throw blocked('unresolved');
        if (r.state === 'ok') entries.push({ kind, value: r.value });
      }
      return entries;
    },

    /** 내보내기가 끝났다 — 마지막 백업 날짜, 1회 안내는 끝(9절) */
    recordBackup(at) {
      persistMeta({ ...meta, lastBackupAt: at, backupPromptPending: false });
    },

    /** 이전 직후 1회 안내에서 [나중에] — "봤음"은 셸 쪽에 둔다(9절) */
    dismissBackupPrompt() {
      if (!meta.backupPromptPending) return;
      persistMeta({ ...meta, backupPromptPending: false });
    },
  };

  // ── 백업 내보내기(8절, P3-27b) ───────────────────────────────────────────
  /** 내보내기를 할 수 있는가 — 잠김 · 쓰기 관문 닫힘(세대 전환 중) · 미해결이면 사유. 평문 유지 PC에서도 된다. */
  function backupBlockReason() {
    if (mode === 'locked') return 'locked';
    if (gate !== 'open' || reloadPending) return 'write_gate';
    if (meta.unresolved.length) return 'unresolved';
    return null;
  }

  // ── 세대(8절) ────────────────────────────────────────────────────────────
  function requireEncryptedOpen() {
    if (mode === 'locked') throw blocked('locked');
    if (mode !== 'encrypted' || !openGen) throw blocked('plain_mode');
    if (meta.unresolved.length) throw blocked('unresolved');
  }

  /**
   * 새 세대 번호: 남은 폴더 · 포인터 · 메타에 남은 기록(`gen-<n>` 범위의 지움 · 바뀜 · 재부팅 기록 · 미해결 보관 등)의 가장 큰 번호 + 1.
   * 지운 세대의 번호를 다시 쓰지 않는다 — 그 범위의 옛 기록이 새 세대의 근거가 되지 않게(U3 — 구간 B 최종 확인).
   */
  function nextGenNo() {
    const lg = state.listGens();
    if (lg.state !== 'ok') throw blocked('state_unreadable');
    let max = lg.gens.reduce((m, g) => Math.max(m, g.n), 0);
    for (const n of [pointer?.gen, pointer?.prevGen, ...(pointer?.retired ?? []), meta.unresolvedGen]) if (Number.isInteger(n)) max = Math.max(max, n);
    for (const m of JSON.stringify(meta).matchAll(/gen-(\d{1,9})/g)) max = Math.max(max, Number(m[1]));
    return max + 1;
  }

  /** 준비 완료 목록과 세대의 모든 항목이 맞는지(1절). */
  function preparedMatches(n) {
    const pr = state.readJson(path.join(state.paths.genDir(n), PREPARED_FILE));
    if (pr.state !== 'ok' || !Array.isArray(pr.value?.items)) return false;
    const v = openGen(n).verifyAll();
    if (v.listErrors.length || v.badNames.length) return false;
    const want = new Map(pr.value.items.map((i) => [itemKey(i.kind, i.id), i.sha256]));
    if (want.size !== v.items.length) return false;
    return v.items.every((i) => i.state === 'ok' && want.get(itemKey(i.kind, i.id)) === i.sha256);
  }

  const gens = {
    /**
     * 새 세대를 준비한다(지금 데이터를 건드리지 않는다): gen-<최댓값+1>에 쓰고 되읽어 대조한 뒤 맨 마지막에 PREPARED.
     * 실패하면 이 실행이 만든 그 세대를 지운다(적용한 적이 없다).
     * @param {Array<{ kind: string, id?: string|null, text: string }>} entries
     */
    prepare(entries, extra = {}) {
      requireEncryptedOpen();
      const n = nextGenNo();
      const dir = state.paths.genDir(n);
      createdThisRun.add(n);
      try {
        const g = openGen(n);
        atomic.ensureDir(dir);
        const items = [];
        for (const e of entries) {
          const { sha256: sha } = g.writeText(e.kind, e.id ?? undefined, e.text);
          const back = g.read(e.kind, e.id ?? undefined);
          if (back.state !== 'ok' || back.text !== e.text) throw Object.assign(new Error('store: prepare readback mismatch'), { code: 'VERIFY' });
          items.push({ kind: e.kind, id: e.id ?? null, sha256: sha });
        }
        state.writePrepared(n, { ...extra, items });
        return n;
      } catch (err) {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 남으면 복구 원천으로 보인다 */ }
        createdThisRun.delete(n);
        throw err;
      }
    },

    /** 이 실행이 만들고 적용하지 않은 준비분을 지운다(취소). 다른 실행이 만든 것은 지우지 않는다. */
    discardPrepared(n) {
      if (mode === 'locked') throw blocked('locked'); // 전환 결과가 불확실하면(잠김) 디스크의 정본일 수 있다 — 지우지 않는다
      if (!createdThisRun.has(n) || n === pointer?.gen || n === pointer?.prevGen) throw blocked('not_owned');
      // 이 실행이 만들었어도 한 번 적용된 세대(ACTIVE가 있거나 내려놓은 목록에 있음)는 준비분이 아니다 — 내려놓은 세대는 다음 시작의
      // 정리(cleanupRetired)만 지운다
      if (pointer?.retired?.includes(n) || fsExists(path.join(state.paths.genDir(n), ACTIVE_FILE))) throw blocked('not_owned');
      fs.rmSync(state.paths.genDir(n), { recursive: true, force: true });
      createdThisRun.delete(n);
    },

    /**
     * 직전 세대를 자동으로 내려놓을 수 있는가(8절 "직전 세대의 정리"): 지금 세대의 재부팅 확인(원칙 4) + 지금 세대가 온전함(잠김 아님 ·
     * 미해결 없음 · 전체 검증 통과). 저장소가 직접 판정한다 — 새 가져오기의 적용과 주기 작업(P3-24c)이 같은 판정을 쓴다.
     * @returns {{ ok: true } | { ok: false, reason: string }}
     */
    canRetirePrevious() {
      if (mode === 'locked') return { ok: false, reason: 'locked' };
      if (mode !== 'encrypted' || !pointer) return { ok: false, reason: 'plain_mode' };
      if (pointer.prevGen === null) return { ok: false, reason: 'no_previous' };
      if (!currentDurable()) return { ok: false, reason: 'current_not_durable' };
      if (!currentIntact()) return { ok: false, reason: 'current_not_intact' };
      if (currentEmptyButPreviousNot()) return { ok: false, reason: 'current_empty' };
      return { ok: true };
    },

    /**
     * 세대 전환(가져오기 적용 · 준비분 열기). 같은 전환 절차: 쓰기 관문을 닫고 → 포인터 한 번(gen·prevGen·prevGenAt·retired·
     * pendingSettingsResync=true·두 표식 true) → ACTIVE → 백엔드 교체. 관문은 settingsResynced() + confirmReloaded() 뒤에만 연다.
     * 직전 세대가 이미 있으면 그것을 내려놓아야 한다: canRetirePrevious()가 통과하거나(저장소가 직접 판정) 사용자가 지우기를
     * 확인한 경우(discardPrevious)만. 아니면 거부(previous_exists).
     */
    apply(n, { discardPrevious = false } = {}) {
      requireEncryptedOpen();
      if (gate !== 'open') throw blocked('write_gate');
      // 적용할 수 있는 것은 적용된 적이 없는 준비분뿐이다 — 지금·직전·내려놓은 세대나 ACTIVE가 있는 세대는 아니다
      if (n === pointer.gen || n === pointer.prevGen || pointer.retired.includes(n)) throw blocked('not_prepared');
      if (fsExists(path.join(state.paths.genDir(n), ACTIVE_FILE))) throw blocked('not_prepared');
      if (!preparedMatches(n)) throw blocked('not_prepared');
      const retired = [...pointer.retired];
      if (pointer.prevGen !== null) {
        // 사용자가 지우기를 확인했어도 지금 세대의 온전함은 본다(재부팅 확인만 건너뛴다 — 직전 상태 바로 지우기와 같다, U2)
        if (discardPrevious) { if (!currentIntact()) throw blocked('current_not_intact'); } else if (!gens.canRetirePrevious().ok) throw blocked('previous_exists');
        retired.push(pointer.prevGen);
      }
      switchTo({ gen: n, prevGen: pointer.gen, retired });
      for (const r of retired) retiredThisRun.add(r);
    },

    /** 되돌리기: gen과 prevGen을 맞바꾼다(어느 쪽도 지우지 않는다). */
    revert() {
      requireEncryptedOpen();
      if (gate !== 'open') throw blocked('write_gate');
      if (pointer.prevGen === null) throw blocked('no_previous');
      switchTo({ gen: pointer.prevGen, prevGen: pointer.gen, retired: [...pointer.retired] });
    },

    /**
     * 직전 상태 바로 지우기(사용자 결정 B — 설정 화면에서, 사용자가 확인한 뒤). 지금 세대가 온전할 때만(잠김 아님 · 미해결 없음 · 전체 검증
     * 통과 — 8절 "직전 세대의 정리"). 재부팅 확인 전이어도 사용자가 확인했으므로 지운다. 순서: 포인터에서 내려놓기(retired로) → 폴더 지우기 →
     * retired에서 빼기. 중간에 끊기면 내려놓은 채 남아 다음 시작의 정리(cleanupRetired)가 같은 확인 뒤 지운다.
     */
    discardPrevious(expectedGen) {
      requireEncryptedOpen();
      if (gate !== 'open' || reloadPending) throw blocked('write_gate');
      if (pointer.prevGen === null) throw blocked('no_previous');
      // 사용자가 확인한 그 세대만 — 확인 창을 기다리는 사이 되돌리기 등으로 직전 자리가 바뀌었으면 지우지 않는다
      if (!Number.isInteger(expectedGen) || pointer.prevGen !== expectedGen) throw blocked('previous_changed');
      if (!currentIntact()) throw blocked('current_not_intact');
      const n = pointer.prevGen;
      persistPointer({ ...pointer, prevGen: null, prevGenAt: null, retired: [...pointer.retired.filter((x) => x !== n), n] });
      try {
        fs.rmSync(state.paths.genDir(n), { recursive: true, force: true });
      } catch (err) {
        retiredThisRun.add(n); // 이번 실행에서는 다시 손대지 않는다 — 다음 시작의 정리가 지운다
        throw err;
      }
      persistPointer({ ...pointer, retired: pointer.retired.filter((x) => x !== n) });
      if (meta.prevGenRetire?.gen === n) persistMeta({ ...meta, prevGenRetire: null });
      return n;
    },

    /** 화면이 복원된 설정으로 localStorage 사본을 맞췄다. */
    settingsResynced() {
      if (mode === 'locked' || !pointer?.pendingSettingsResync) return;
      persistPointer({ ...pointer, pendingSettingsResync: false });
    },

    /** 셸이 메인 프레임이 다시 불러와진 것을 직접 봤다 — 설정 맞추기가 끝났으면 쓰기를 연다. */
    confirmReloaded() {
      reloadPending = false;
      if (!pointer?.pendingSettingsResync) gate = 'open';
    },

    /**
     * 시작 때만: 디스크의 포인터가 여전히 retired라고 적은 세대를 지운다 — 지금 세대가 온전하고(잠김 아님 · 미해결 없음 · 전체 검증 통과)
     * 지금 세대의 재부팅이 확인됐을 때만(원칙 4 — 8절의 직전 세대 정리도 대신한 새 사본의 영속성 조건 뒤에만).
     * 온전하지 않으면 지우지 않고, 직전 자리가 비어 있으면 retired에서 내려 직전 상태로 되살린다. 재부팅이 아직 확인되지 않았으면
     * 내려놓은 채 둔다(다음 시작에 다시 본다). 이번 실행이 내려놓은 것은 지우지 않는다.
     */
    cleanupRetired() {
      const out = { deleted: [], kept: [] };
      if (mode !== 'encrypted' || !pointer || pointer.retired.length === 0) return out;
      const intact = currentIntact();
      const durable = currentDurable({ startIfMissing: true });
      let next = { ...pointer, retired: [...pointer.retired] };
      for (const n of pointer.retired) {
        if (retiredThisRun.has(n)) { out.kept.push({ gen: n, reason: 'retired_this_run' }); continue; }
        if (n === next.gen || n === next.prevGen) { out.kept.push({ gen: n, reason: 'pointed' }); continue; } // 방어 — 가리키는 세대는 지우지 않는다
        if (!intact) {
          if (next.prevGen === null) { next = { ...next, prevGen: n, retired: next.retired.filter((x) => x !== n) }; }
          out.kept.push({ gen: n, reason: 'current_not_intact' });
          continue;
        }
        if (!durable) { out.kept.push({ gen: n, reason: 'current_not_durable' }); continue; }
        try {
          fs.rmSync(state.paths.genDir(n), { recursive: true, force: true });
        } catch (err) {
          // 지우다 실패해도 시작을 끊지 않는다 — 내려놓은 채 두고 다음 시작에 다시 한다
          out.kept.push({ gen: n, reason: `delete_failed:${err?.code || 'EIO'}` });
          continue;
        }
        next = { ...next, retired: next.retired.filter((x) => x !== n) };
        out.deleted.push(n);
      }
      if (JSON.stringify(next) !== JSON.stringify(pointer)) persistPointer(next);
      return out;
    },

    /**
     * 적용되지 않은 세대(포인터가 가리키지 않고 ACTIVE가 없고 내려놓지 않은 것)의 목록(1절 — P3-27b-3). 준비 완료 목록과 전부 맞으면
     * "준비분"(통째로 열 수 있다 — backup-import-apply), 아니면 "복구 원천"(항목을 하나씩 새 항목으로 들이거나 지운다). 읽기만 한다.
     * @returns {{ prepared: Array<object>, recovery: Array<object> }}
     */
    inventory() {
      if (mode !== 'encrypted' || !pointer || !openGen) return { prepared: [], recovery: [] };
      const lg = state.listGens();
      if (lg.state !== 'ok') throw blocked('state_unreadable');
      const c = classifyGens(pointer, lg.gens);
      const out = { prepared: [], recovery: [] };
      for (const n of c.unapplied) {
        if (preparedMatches(n)) {
          const pr = state.readJson(path.join(state.paths.genDir(n), PREPARED_FILE));
          const v = pr.state === 'ok' && isContainer(pr.value) ? pr.value : {};
          out.prepared.push({ gen: n, fileName: typeof v.fileName === 'string' ? v.fileName : null, preparedAt: typeof v.preparedAt === 'number' ? v.preparedAt : null, counts: isContainer(v.counts) ? v.counts : null, thisRun: createdThisRun.has(n) });
          continue;
        }
        const g = openGen(n);
        const v = g.verifyAll();
        const items = v.items.map((i) => {
          const entry = { kind: i.kind, id: i.id ?? null, state: i.state, recoverable: i.state === 'ok' && RECOVERABLE_KINDS.includes(i.kind) };
          if (entry.recoverable) {
            const r = g.read(i.kind, i.id ?? undefined);
            const label = r.state === 'ok' ? itemLabel(i.kind, r.value) : null;
            if (label) entry.label = label;
          }
          return entry;
        });
        out.recovery.push({ gen: n, items, listErrors: v.listErrors.length, badNames: v.badNames.length });
      }
      return out;
    },

    /**
     * 적용되지 않은 세대(준비분 · 복구 원천)를 지운다(사용자가 확인한 뒤 — 셸 확인 창). 가리키는 · 내려놓은 · ACTIVE가 있는 세대는 아니다.
     */
    discardUnapplied(n) {
      if (mode === 'locked') throw blocked('locked');
      if (mode !== 'encrypted' || !pointer) throw blocked('plain_mode');
      if (!Number.isInteger(n) || n === pointer.gen || n === pointer.prevGen || pointer.retired.includes(n)) throw blocked('not_unapplied');
      const lg = state.listGens();
      if (lg.state !== 'ok') throw blocked('state_unreadable');
      const g = lg.gens.find((x) => x.n === n);
      if (!g || g.active) throw blocked('not_unapplied');
      fs.rmSync(state.paths.genDir(n), { recursive: true, force: true });
      createdThisRun.delete(n);
    },

    /**
     * 복구 원천의 항목 하나를 **지금 데이터에 새 항목으로** 더한다(1절 · 5절 "복구본으로 들이기" — 있는 것을 바꾸지 않는다). 저장 목록 ·
     * 자동저장은 그대로, 환자는 그 환자 하나를 담은 저장 목록으로. 원천 세대는 건드리지 않는다.
     * @returns {string} 더한 저장 목록의 id
     */
    recoverItem(n, kind, id) {
      requireEncryptedOpen();
      if (gate !== 'open' || reloadPending) throw blocked('write_gate');
      if (!RECOVERABLE_KINDS.includes(kind)) throw blocked('not_recoverable');
      if (!Number.isInteger(n) || n === pointer.gen || n === pointer.prevGen || pointer.retired.includes(n)) throw blocked('not_unapplied');
      const lg = state.listGens();
      if (lg.state !== 'ok') throw blocked('state_unreadable');
      const g = lg.gens.find((x) => x.n === n);
      if (!g || g.active) throw blocked('not_unapplied');
      const r = openGen(n).read(kind, kind === 'autosave' ? undefined : id);
      if (r.state !== 'ok' || !isContainer(r.value) || Array.isArray(r.value)) throw blocked('source_unreadable');
      if (kind === 'patients') {
        if (r.value.id !== id) throw blocked('source_unreadable');
        const name = typeof r.value.data?.shared?.name === 'string' && r.value.data.shared.name ? r.value.data.shared.name : id;
        return resolver.addCopy('saved', { name: `환자 ${name}`, count: 1, patients: [r.value] });
      }
      return resolver.addCopy(kind, r.value);
    },

    /** 포인터가 가리키지 않는 세대의 분류(상태 화면용) — 준비분은 목록과 전부 맞는지까지 본다. */
    describe() {
      const lg = state.listGens();
      if (lg.state !== 'ok') return { state: 'unreadable' };
      const c = classifyGens(pointer, lg.gens);
      return {
        state: 'ok', gen: pointer?.gen ?? null, prevGen: pointer?.prevGen ?? null, prevGenAt: pointer?.prevGenAt ?? null,
        retired: c.retired, ambiguous: c.ambiguous,
        unapplied: c.unapplied.map((n) => ({ gen: n, prepared: mode === 'encrypted' && !!openGen && preparedMatches(n) })),
      };
    },
  };

  /** 지금 세대가 온전한가 — 미해결 없음 · 목록 오류·이름 규칙 밖 없음 · 모든 항목이 읽힘. */
  function currentIntact() {
    if (mode !== 'encrypted' || meta.unresolved.length) return false;
    const v = backend.verifyAll();
    return v.listErrors.length === 0 && v.badNames.length === 0 && v.items.every((i) => i.state === 'ok');
  }
  /**
   * 지금 세대에 항목이 하나도 없는데 직전 세대에는 있는가(U2): 지금 세대의 파일이 통째로 사라진 PC에서 자동 정리가 직전 세대를 지우지
   * 않게 — 그런 지금 세대는 직전 세대 정리의 근거가 아니다. 직전 세대를 읽지 못하면 항목이 있다고 본다. 사용자가 확인한 지우기에는
   * 쓰지 않는다(빈 백업을 가져온 경우 등).
   */
  function currentEmptyButPreviousNot() {
    if (backend.verifyAll().items.length > 0) return false;
    try {
      const v = openGen(pointer.prevGen).verifyAll();
      return v.items.length > 0 || v.listErrors.length > 0 || v.badNames.length > 0;
    } catch {
      return true;
    }
  }
  /** 지금 세대(포인터가 그 세대를 가리키게 된 때)의 재부팅 확인. 기록이 없으면 확인되지 않은 것 — startIfMissing이면 지금부터 센다. */
  function currentDurable({ startIfMissing = false } = {}) {
    const key = `gen-${pointer.gen}`;
    const rec = meta.durability[key];
    if (!rec) {
      if (startIfMissing) persistMeta({ ...meta, durability: { ...meta.durability, [key]: durabilityRecord({ now: now(), uptimeMs: uptimeMs(), hrMs: hrMs() }) } });
      return false;
    }
    return !!rec.confirmed;
  }

  function switchTo({ gen, prevGen, retired }) {
    gate = 'closed';
    reloadPending = true;
    const t = now();
    // 가져오기로 바꾼 뒤의 보관본은 자동 삭제에서 뺀다(해석 ④) — 포인터를 쓰기 전에 남긴다(전환 직후 끊겨도 잃지 않게.
    // 전환이 일어나지 않아도 더 지우지 않는 쪽으로만 틀린다). 그 세대의 재부팅 기록은 포인터가 그 세대를 가리키게 된 때부터 새로
    // 센다(되돌리기로 옛 세대로 돌아가도 옛 확인을 쓰지 않는다)
    persistMeta({
      ...meta,
      archive: { ...meta.archive, autoDisabled: true },
      durability: { ...meta.durability, [`gen-${gen}`]: durabilityRecord({ now: t, uptimeMs: uptimeMs(), hrMs: hrMs() }) },
    });
    try {
      persistPointer({
        ...pointer, gen, prevGen, prevGenAt: new Date(t).toISOString(), retired,
        pendingSettingsResync: true, fileStoreInitialized: true, presetsInitialized: true,
      });
    } catch (err) {
      // 포인터가 새 값으로 디스크에 남았는지 알 수 없다 — 이 실행에서는 더 쓰지 않는다(다시 시작이 디스크의 포인터로 연다)
      mode = 'locked';
      lockedReason = 'switch_incomplete';
      throw err;
    }
    backend = openGen(gen); // 쓰기 대상은 포인터와 늘 같은 세대
    // 미해결 목록을 새 세대 것으로(포인터를 쓴 뒤 — 여기서 끊겨도 다음 열기가 포인터로 맞춘다)
    try { const scoped = scopeUnresolvedToGen(meta, gen); if (scoped !== meta) persistMeta(scoped); } catch { /* 다음 열기 */ }
    // ACTIVE를 못 써도 다음 시작이 만든다(가리키는 세대에 ACTIVE가 없으면 만든다 — 1절)
    try { if (!fsExists(path.join(state.paths.genDir(gen), ACTIVE_FILE))) state.writeActive(gen, t); } catch { /* 다음 시작 */ }
  }
  function fsExists(p) { try { return atomic.existsStrict(p); } catch { return true; } }
  /** 평문 settings.json의 키 칸을 지운 새 글자 — 지울 것이 없으면 null(해석되지 않으면 자리 표시) */
  function strippedSettingsText(abs) {
    const rr = atomic.readStrict(abs);
    if (rr.state !== 'ok') return null;
    const text = rr.data.toString('utf8');
    let v;
    try { v = JSON.parse(text); } catch { return redactSettingsText(text); }
    if (!isContainer(v) || Array.isArray(v) || !ALL_FIELDS.some((k) => Object.prototype.hasOwnProperty.call(v, k))) return null;
    return JSON.stringify(stripKeyFields(v), null, 2);
  }

  function status() {
    return {
      mode: mode === 'locked' ? 'locked' : mode,
      lockedReason: mode === 'locked' ? lockedReason : null,
      unresolved: meta.unresolved.map((u) => ({ ...u, actions: actionsFor(u) })),
      writable: { gate, reloadPending },
      archive: {
        archivedAt: meta.archive.archivedAt ?? null,
        autoDisabled: !!meta.archive.autoDisabled,
        // 자동 삭제가 일어날 수 있는 가장 이른 때(14일 — 실제 삭제는 두 번의 검사 · 재부팅 확인 · 항목별 재확인 뒤)
        deleteAfter: typeof meta.archive.archivedAt === 'number' ? meta.archive.archivedAt + 14 * DAY_MS : null,
        ...(summary.archive ?? {}),
      },
      plainPending: summary.plainPending,
      discarded: summary.discarded ?? [],
      strays: summary.strays ?? [],
      previous: pointer?.prevGen ? { gen: pointer.prevGen, at: pointer.prevGenAt } : null,
      migratedAt: meta.migratedAt ?? null,
      lastBackupAt: meta.lastBackupAt ?? null,
      backupPromptPending: !!meta.backupPromptPending,
      pendingSettingsResync: !!pointer?.pendingSettingsResync,
      fileStoreInitialized: pointer?.fileStoreInitialized ?? false,
      presetsInitialized: pointer?.presetsInitialized ?? false,
    };
  }

  return {
    ...ops,
    gens,
    status,
    observeDurability,
    recheckUnreadable,
    maintainPending,
    archiveMaintenance,
    integrityCheck,
    retirePreviousIfDue,
    refreshSummary,
    maintenance,
    plainPendingBatches,
    deletePlainPending,
    resolveUnresolved,
    findUnresolved,
    /** 시작 준비(openStandaloneStore)용 — 복구에서 찾은 미해결을 올린다 */
    _addUnresolved: addUnresolved,
    /** 시작 준비용 — 마무리 단계가 디스크에 쓴 상태로 메모리를 맞춘다 */
    _reload(nextPointer, nextMeta) { pointer = nextPointer; meta = nextMeta; },
    /** 시험·연결부용 — 지금 메모리의 상태(한 곳) */
    get pointer() { return pointer; },
    get meta() { return meta; },
    get mode() { return mode; },
    /** 보관 폴더(바로 지우기 — ipc/store.js) */
    get archiveStore() { return opts.archive ?? null; },
    get gate() { return gate; },
  };
}

const SINGLE_FILE_KIND = Object.freeze({ index: 'index', autosave: 'autosave', settings: 'settings', 'custom-presets': 'presets' });

/** 백엔드 복구 결과의 임시 파일 이름 → 항목(kind, id). 'saved/a.enc.<…>.tmp' → saved/a. */
function tmpNameToItem(name, ext) {
  const { TMP_PATTERN } = require('./atomicFile');
  const slash = name.lastIndexOf('/');
  const dir = slash >= 0 ? name.slice(0, slash) : '';
  const m = TMP_PATTERN.exec(name.slice(slash + 1));
  const finalName = m ? m[1] : name.slice(slash + 1);
  const base = finalName.endsWith(ext) ? finalName.slice(0, -ext.length) : finalName;
  if (dir === 'saved' || dir === 'patients') return { kind: dir, id: validId(base) ? base : null };
  return { kind: SINGLE_FILE_KIND[base] ?? 'store', id: null };
}

/** 백엔드의 남은 임시 파일 복구 → 미해결(orphan_tmp · 목록을 읽지 못한 폴더). */
function recoverBackendTemps(backend, reasonForList) {
  const r = backend.recoverTemps();
  const unresolved = [];
  for (const o of r.orphans) unresolved.push({ ...tmpNameToItem(o.name, backend.ext), reason: 'orphan_tmp', detail: o.name });
  for (const e of r.listErrors) unresolved.push({ kind: e.dir === '.' ? 'store' : e.dir, id: null, reason: reasonForList, detail: `list:${e.reason}` });
  return unresolved;
}

/**
 * 시작 때의 저장소 준비(독립형만, 창을 만들기 전 — 3·4절). 동기. 연결부(storeRuntime, P3-24b)가 부른다.
 *   0 잠금 → 상태 파일의 남은 임시 파일 복구 → 시작 판정 →
 *   이전(열쇠가 디스크에 없으면 아무것도 쓰지 않고 'await_key') · 평문 · 잠김 · 암호화로 열기 →
 *   (암호화) 포인터 다시 만들기 · 세대의 남은 임시 파일 복구 · 정본 전환 뒤 마무리 또는 정합 검사 · 재부팅 관찰 · 내려놓은 세대 정리
 * @param {{
 *   atomic: object, fs: typeof import('fs'), state: object, plain: object, openGen: (n: number) => object, archive: object,
 *   encryptString: Function, decryptString: Function, cryptoRoundTrip: () => boolean, localStateKeyOnDisk: () => boolean,
 *   isPidAlive: (pid: number) => boolean, pid?: number, startId: string, now: () => number, uptimeMs: () => number, hrMs: () => number,
 *   forcePlainThisRun?: boolean,     열쇠를 기다리다 상한을 넘긴 실행 — 암호화 파일을 하나도 쓰지 않고 평문으로 연다
 *   packaged?: boolean,              패키지된 실행(잠금에 적는다)
 *   ownsUserData?: boolean,          단일 실행 잠금을 쥔 패키지 실행 — 패키지된 실행이 쓴 다른 pid의 잠금은 남은 것(acquireStoreLock)
 * }} ctx
 * @returns {{ status: 'await_key' } | { status: 'open', facade: object, action: string, detail?: object }}
 */
function openStandaloneStore(ctx) {
  const { acquireStoreLock, migratePlainToEncrypted, completeMigration, reconcileLegacy } = require('./plainMigration');
  const { decideStart, recoverStateTemps, defaultPointer } = require('./storeState');
  const { checkKey } = require('./secureStore');
  const { atomic, fs, state, plain, openGen, archive, now, uptimeMs, hrMs, startId } = ctx;
  const base = { state, atomic, fs, openGen, plain, archive, now, uptimeMs, hrMs, startId };
  const lockedFacade = (reason, meta) => ({ status: 'open', action: 'locked', facade: createStoreFacade({ ...base, mode: 'locked', lockedReason: reason, pointer: null, meta: meta ?? state.readMeta().meta }) });

  // 잠금·표식의 나이는 실제 시간으로 잰다(파일 시각과 같은 시계 — 저장소의 시계 주입과 별개)
  const lock = acquireStoreLock({ atomic, fs, lockPath: state.paths.lock, pid: ctx.pid ?? process.pid, isPidAlive: ctx.isPidAlive, now: ctx.lockNow, packaged: !!ctx.packaged, ownsUserData: !!ctx.ownsUserData });
  if (!lock.acquired) return lockedFacade('store_busy');
  try {
    recoverStateTemps({ atomic, fs, state });
    const pointerRead = state.readPointer();
    const gensRead = state.listGens();
    let archiveExists;
    try { archiveExists = state.archiveManifestExists(); } catch { return lockedFacade('state_unreadable'); }
    const metaRead = state.readMeta();
    let { meta } = metaRead;
    if (metaRead.rebuilt && metaRead.reason !== 'absent') {
      // 메타를 읽지 못했다 — 보수적인 빈 값으로 다시 만들되(3절), 읽지 못한 파일은 덮어쓰지 않고 옆으로 옮겨 둔다(원칙 4).
      // 옮기지 못하면 덮어쓰게 되므로 잠근다.
      try {
        atomic.moveAside(state.paths.meta, path.join(state.paths.dataDir, `store-meta.unreadable-${now()}.json`));
      } catch {
        return lockedFacade('state_unreadable', meta);
      }
    }

    const openPlain = (pointer0, action) => {
      let pointer = pointer0;
      if (!pointer) {
        // 처음 여는 평문 저장소: 옛 index.json·custom-presets.json이 어떤 상태로든 있으면 "이미 넘어옴"(이전 때와 같은 규칙 — 4절)
        const exists = (kind) => plain.read(kind).state !== 'absent';
        pointer = state.writePointer(defaultPointer({ fileStoreInitialized: exists('index'), presetsInitialized: exists('presets') }));
      }
      const facade = createStoreFacade({ ...base, mode: 'plain', backend: plain, pointer, meta });
      facade.recheckUnreadable();
      const unresolved = recoverBackendTemps(plain, 'source_unreadable');
      if (unresolved.length) facade._addUnresolved(unresolved);
      facade.observeDurability(); // 평문 모드의 지연 삭제 묶음도 재부팅을 관찰한다
      return { status: 'open', action, facade };
    };

    /** 이번 실행은 평문(포인터를 새로 쓰지 않는다) — 평문 모드와 같이 남은 임시 파일을 복구하고 미해결로 올린다. */
    const plainThisRun = (pointer0, meta0, detail) => {
      const facade = createStoreFacade({ ...base, mode: 'plain', backend: plain, pointer: pointer0, meta: meta0 });
      const unresolved = recoverBackendTemps(plain, 'source_unreadable');
      if (unresolved.length) facade._addUnresolved(unresolved);
      return { status: 'open', action: 'plain_this_run', ...(detail ? { detail } : {}), facade };
    };

    if (ctx.forcePlainThisRun) {
      // 열쇠를 기다리다 상한을 넘겼다 — 이번 실행은 평문(암호화본을 만들지 않았다 · 해석 ①과 같은 길). 같은 시작 판정을 먼저 거친다:
      // 이전할 차례(이력 없음 · 정본이 된 적 없는 만들다 만 gen-1)일 때만 평문으로 열고, 그 밖(포인터를 읽지 못함 · 암호화 세대·보관
      // 목록이 있음 등)은 잠근다. 열쇠가 아직 디스크에 없어서 잠그는 경우는 사유를 key_not_ready로 가른다 — 잠시 뒤 다시 시작하면
      // 이어진다(P3-24a — 화면이 그렇게 안내한다)
      const d0 = decideStart({ pointerRead, gensRead, archiveExists, cryptoOk: true, keyCheck: { state: 'ok' } });
      if (d0.action !== 'migrate') return lockedFacade(d0.action === 'locked' ? d0.reason : 'key_not_ready', meta);
      // 세대 폴더가 하나라도 있으면(만들다 만 gen-1 포함) 평문으로 열지 않는다 — 대조·정리 없이 평문을 바꾸면 다음 시작이 이어 갈 수
      // 없다. 다음 시작이 열쇠가 디스크에 적힌 뒤 정상 길(4절 1단계의 대조)로 이어 간다
      if (gensRead.gens.length > 0) return lockedFacade('key_not_ready', meta);
      return plainThisRun(pointerRead.state === 'ok' ? pointerRead.pointer : null, meta);
    }

    const cryptoOk = !!ctx.cryptoRoundTrip();
    const keyCheck = checkKey({ atomic, secureDir: state.paths.secureDir, decryptString: ctx.decryptString });
    const d = decideStart({ pointerRead, gensRead, archiveExists, cryptoOk, keyCheck });

    if (d.action === 'locked') return lockedFacade(d.reason, meta);
    if (d.action === 'plain') return openPlain(d.pointer, 'plain');

    let pointer;
    let action = d.action;
    if (d.action === 'migrate') {
      if (!ctx.localStateKeyOnDisk()) return { status: 'await_key' }; // 기다리는 동안에는 아무것도 쓰지 않는다
      let keyCheckedNow = true; // 방금 본 결과를 이전의 첫 확인으로 쓴다(정본 전환 직전의 확인은 다시 디스크를 본다)
      const keyOnDisk = () => { if (keyCheckedNow) { keyCheckedNow = false; return true; } return ctx.localStateKeyOnDisk(); };
      // 평문 모드에서 끊긴 쓰기의 임시 파일을 먼저 다룬다(평문 모드의 시작과 같다 — 원칙 4): 온전하고 최종 파일이 없으면 마저 해서
      // 이전 대상에 들고, 그 밖은 그 자리에 둔 채 미해결(orphan_tmp)로 이전 기록에 함께 남긴다
      const plainUnresolved = recoverBackendTemps(plain, 'source_unreadable');
      const meta1 = plainUnresolved.length ? { ...meta, unresolved: mergeUnresolved(meta.unresolved, plainUnresolved) } : meta;
      const r = migratePlainToEncrypted({
        atomic, fs, state, plain, openGen, archive, encryptString: ctx.encryptString, decryptString: ctx.decryptString,
        localStateKeyOnDisk: keyOnDisk, pointer: d.pointer, meta: meta1, runId: startId, now, uptimeMs, hrMs,
        removeDir: (dir) => fs.rmSync(dir, { recursive: true, force: true }),
      });
      if (r.status === 'await_key') return { status: 'await_key' };
      if (r.status === 'locked') return lockedFacade(r.reason, meta);
      if (r.status === 'plain_this_run') return plainThisRun(state.readPointer().pointer ?? null, state.readMeta().meta, { error: r.error });
      pointer = r.pointer;
      meta = r.meta;
    } else {
      pointer = d.pointer;
      if (d.rebuiltPointer) {
        // 포인터를 다시 만들었다 — 보관 삭제의 14일을 새로 센다, 두 표식은 unknown(3절)
        // 14일 재시작을 먼저 남기고 포인터를 확정한다(둘 사이에 끊겨도 보호 기간이 줄지 않게)
        meta = { ...meta, archive: { ...meta.archive, archivedAt: meta.archive.archivedAt === null ? null : now(), dueObservedAt: [], lastSeenAt: null } };
        state.writeMeta(meta);
        pointer = state.writePointer(pointer);
        action = 'open_rebuilt';
      }
    }

    // 포인터가 가리키는 세대(gen·prevGen)에 ACTIVE가 없으면 만든다(1절 — 포인터를 쓴 뒤 ACTIVE 전에 끊긴 경우)
    const gensNow = state.listGens();
    if (gensNow.state === 'ok') {
      for (const n of [pointer.gen, pointer.prevGen]) {
        const g = gensNow.gens.find((x) => x.n === n);
        if (g && !g.active) state.writeActive(n, now());
      }
    }
    // 미해결 목록이 포인터가 가리키는 세대 것인지 맞춘다(세대 전환·고르기 뒤 — 다른 세대의 항목을 이 세대에서 풀지 않게)
    const scoped = scopeUnresolvedToGen(meta, pointer.gen);
    if (scoped !== meta) { state.writeMeta(scoped); meta = scoped; }
    const backend = openGen(pointer.gen);
    const facade = createStoreFacade({ ...base, mode: 'encrypted', backend, pointer, meta });
    facade.recheckUnreadable();
    const genUnresolved = recoverBackendTemps(backend, 'enc_unreadable');
    if (genUnresolved.length) facade._addUnresolved(genUnresolved);
    if (pointer.phase === 'committed') {
      const done = completeMigration({ state, plain, archive, gen: backend, pointer, meta: facade.meta, now, uptimeMs, hrMs });
      facade._reload(done.pointer, done.meta);
    } else if (d.action !== 'migrate') {
      const rec = reconcileLegacy({ plain, archive, gen: backend, scope: `gen-${pointer.gen}`, meta: facade.meta, runId: pointer.runId ?? startId, now, uptimeMs, hrMs });
      if (JSON.stringify(rec.meta) !== JSON.stringify(facade.meta)) { state.writeMeta(rec.meta); facade._reload(pointer, rec.meta); }
    }
    facade.observeDurability();
    facade.gens.cleanupRetired();
    facade.refreshSummary();
    return { status: 'open', action, facade };
  } finally {
    lock.release();
  }
}

/**
 * 세대 고르기에서 후보로 보이지 않고 직전 상태로 그대로 둘 세대(U4 — 구간 B 최종 확인): 포인터가 있고 그 포인터가 가리키는 지금 세대가
 * 후보(ACTIVE · 내려놓지 않음)이고 직전 세대가 있을 때의 그 직전 세대. 그 밖에는 null(예전과 같이 ACTIVE가 있는 세대 모두가 후보).
 * 포인터가 옛 값으로 돌아가 ACTIVE 세대가 셋(지금 · 직전 · 방금 적용한 것)이 된 PC에서 "지금 것 / 새로 적용했던 것" 가운데 고르게 한다.
 * @param {object|null} pointer
 * @param {Array<{ n: number, active: boolean }>} gensList
 */
function keptPreviousGen(pointer, gensList) {
  if (!pointer || !Number.isInteger(pointer.prevGen)) return null;
  const retired = new Set(pointer.retired ?? []);
  const live = (n) => gensList.some((g) => g.n === n && g.active) && !retired.has(n);
  return live(pointer.gen) && pointer.prevGen !== pointer.gen ? pointer.prevGen : null;
}

/**
 * 모호 상태에서 세대 고르기(1절 · 5절 표 "세대 고르기" — 푸는 동작(P3-24c)이 잠긴 저장소(store_ambiguous)에서 부른다). 동기.
 * ACTIVE가 있고 내려놓지 않은 세대 가운데 하나를 8절과 같은 전환 절차로 포인터에 적는다: 자동 삭제 금지와 그 세대의 재부팅 기록을
 * 먼저(메타), 그다음 포인터 한 번(gen · 고르지 않은 쪽을 prevGen · pendingSettingsResync=true). 고르지 않은 세대는 지우지 않고 직전
 * 상태로 남긴다 — 그런 세대가 둘 이상이면 거부한다(직전 자리는 하나다). 포인터가 없었으면 다시 만들기(3절)와 같이 보관 삭제의 14일을
 * 새로 세고 두 표식은 unknown, 있었으면 두 표식을 그대로 둔다(잠긴 동안에는 localStorage의 옛 사본을 지금 세대로 들일 수 없었다 — 3절).
 * 쓰고 나면 부른 쪽이 저장소를 다시 연다(openStandaloneStore — 쓰기 관문은 설정 맞추기 + 다시 불러오기 뒤에 열린다).
 * @param {{ atomic: object, state: object, gen: number, now: () => number, uptimeMs: () => number, hrMs: () => number }} o
 * @returns {{ gen: number, prevGen: number|null }}
 */
function chooseGeneration({ state, gen, now, uptimeMs, hrMs }) {
  const pr = state.readPointer();
  if (pr.state === 'unreadable') throw blocked('state_unreadable');
  const lg = state.listGens();
  if (lg.state !== 'ok') throw blocked('state_unreadable');
  const pointer = pr.state === 'ok' ? pr.pointer : null;
  const retired = new Set(pointer?.retired ?? []);
  const keptPrev = keptPreviousGen(pointer, lg.gens);
  const candidates = lg.gens.filter((g) => g.active && !retired.has(g.n) && g.n !== keptPrev).map((g) => g.n);
  if (!candidates.includes(gen)) throw blocked('not_candidate');
  const others = candidates.filter((n) => n !== gen);
  if (others.length > 1) throw blocked('too_many_candidates');
  const mr = state.readMeta();
  if (mr.rebuilt && mr.reason !== 'absent') throw blocked('state_unreadable'); // 읽지 못한 메타를 덮어쓰지 않는다
  const t = now();
  const m0 = mr.meta;
  const archive = pointer
    ? { ...m0.archive, autoDisabled: true }
    : { ...m0.archive, autoDisabled: true, archivedAt: m0.archive.archivedAt === null ? null : t, dueObservedAt: [], lastSeenAt: null };
  state.writeMeta({
    ...m0, archive,
    durability: { ...m0.durability, [`gen-${gen}`]: durabilityRecord({ now: t, uptimeMs: uptimeMs(), hrMs: hrMs() }) }, // 가리키게 된 때부터 새로
  });
  const base = pointer ?? defaultPointer({ mode: 'encrypted', phase: 'done', everEncrypted: true, gen, fileStoreInitialized: 'unknown', presetsInitialized: 'unknown' });
  let prevGen = others[0] ?? null;
  const nextRetired = new Set(retired);
  if (keptPrev !== null) {
    // 직전 상태가 있는 PC(U4): 지금 것을 고르면 직전 상태는 그대로, 새것은 지우지 않고 내려놓는다(다음 시작의 정리가 지금 세대의 재부팅
    // 확인 · 온전함을 본 뒤 지운다). 새것을 고르면 적용이 쓰려던 포인터와 같게 — 지금 것이 직전 상태, 옛 직전 상태는 내려놓는다
    if (gen === pointer.gen) { prevGen = keptPrev; for (const n of others) nextRetired.add(n); } else nextRetired.add(keptPrev);
  }
  state.writePointer({
    ...base, mode: 'encrypted', everEncrypted: true,
    phase: base.phase === 'done' ? 'done' : 'committed', // ACTIVE가 있으면 정본 전환은 끝났다 — 마무리는 다시 열 때 이어 한다
    gen, prevGen, prevGenAt: keptPrev !== null && gen === pointer.gen ? (pointer.prevGenAt ?? new Date(t).toISOString()) : new Date(t).toISOString(),
    retired: [...nextRetired].filter((n) => n !== gen && n !== prevGen),
    pendingSettingsResync: true,
  });
  return { gen, prevGen };
}

module.exports = { createStoreFacade, openStandaloneStore, chooseGeneration, keptPreviousGen, blocked, BATCH_FILE, sortItems, tmpNameToItem, scopeUnresolvedToGen };
