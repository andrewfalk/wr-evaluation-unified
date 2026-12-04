'use strict';
// electron/main/fs/storeResolve.js — 미해결 항목의 푸는 동작(REFACTORING_ROADMAP Phase 3 P3-24c-2, 구간 B 계획 5절 표)
//
// 저장소 파사드(storeFacade)의 안쪽 상태를 받아 한 항목을 푼다. 모든 연산은 동기다(F2). 원칙:
//   - 지우지 않는다: 버린 것은 plain-archive\discarded\<표시>\, 들인 원천은 plain-archive\strays\<표시>\로 옮긴다(자동 삭제 없음)
//   - 있는 것을 바꾸지 않는다: 들이기는 대상이 없을 때만, 복구본은 새 id의 새 저장 항목으로만 더한다
//   - 평문 설정을 옮길 때는 이름이 apikey로 끝나는 칸을 지운다(평문 키가 남지 않게 — 5절)
//   - 화면이 고른 항목은 지금 미해결 목록에서 다시 찾는다(창이 떠 있는 사이 바뀌었으면 하지 않는다)
const path = require('path');
const { validId } = require('./secureStore');
const { itemKey } = require('./plainMigration');
const { durabilityRecord } = require('./storeState');

const DIR_KINDS = new Set(['saved', 'patients']);
/** 복구본(새 저장 항목)으로 들일 수 있는 종류 — 저장 항목과 자동저장(그 환자들을 묶어 한 저장 항목으로) */
const COPYABLE = new Set(['saved', 'autosave']);
const LEGACY_REASONS = new Set(['legacy_pending', 'legacy_conflict']);

const sameEntry = (a, b) => a.kind === b.kind && (a.id ?? null) === (b.id ?? null) && a.reason === b.reason && (a.detail ?? null) === (b.detail ?? null);
const isContainer = (v) => v !== null && typeof v === 'object';
const indexMeta = (p) => ({ id: p.id, name: p.data?.shared?.name || '', createdAt: p.createdAt || '', updatedAt: p.updatedAt || '' });

/** 읽기를 다시 해 보는 것밖에 할 수 없는 미해결(폴더 목록 · 저장소 전체 · 보관 확인 중) */
function isRereadOnly(u) {
  if (u.reason !== 'source_unreadable' && u.reason !== 'enc_unreadable') return false;
  const d = String(u.detail ?? '');
  return u.kind === 'store' || (DIR_KINDS.has(u.kind) && !u.id) || d.startsWith('list:') || d.startsWith('archive:')
    || d === 'reread_pending' || d === 'archive_check';
}

/**
 * 미해결 하나에 쓸 수 있는 푸는 동작(상태 값 unresolved[].actions — 사유·detail만 보고 정한다, 디스크를 읽지 않는다).
 * @returns {Array<'reread'|'import'|'import_as_copy'|'discard'>}
 */
function actionsFor(u) {
  switch (u.reason) {
    case 'source_unreadable':
    case 'enc_unreadable':
      return isRereadOnly(u) ? ['reread'] : ['reread', 'discard'];
    case 'stray_plain':
      return COPYABLE.has(u.kind) ? ['import', 'import_as_copy', 'discard'] : ['import', 'discard'];
    case 'bad_name':
    case 'id_mismatch':
    case 'restore_conflict':
      return COPYABLE.has(u.kind) ? ['import_as_copy', 'discard'] : ['discard'];
    case 'orphan_tmp':
    case 'listed_missing':
    case 'bad_id':
      return ['discard'];
    case 'legacy_pending':
    case 'legacy_conflict':
      return ['import_as_copy', 'discard'];
    default:
      return [];
  }
}

/** 평문 설정 값에서 키 칸(이름이 apikey로 끝남)을 지운다 */
function stripApiKeys(v) {
  if (Array.isArray(v)) return v.map(stripApiKeys);
  if (!isContainer(v)) return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) if (!/apikey$/i.test(k)) out[k] = stripApiKeys(x);
  return out;
}
/**
 * 평문 설정 글자 — 해석되면 키 칸을 지운 값을 쓴다. 해석되지 않으면(끝이 잘림 · 이스케이프된 키 이름 등) 키를 지웠다고 보장할 수 없으므로
 * 내용은 옮기지 않고 크기·해시만 적은 자리 표시를 쓴다(설정에는 환자 데이터가 없다 — P3-24c-2 검토).
 */
function redactSettingsText(text) {
  try {
    return JSON.stringify(stripApiKeys(JSON.parse(text)), null, 2);
  } catch {
    const sha = require('crypto').createHash('sha256').update(text, 'utf8').digest('hex');
    return `${JSON.stringify({ redacted: true, reason: 'unparseable_settings', bytes: Buffer.byteLength(text, 'utf8'), sha256: sha }, null, 2)}\n`;
  }
}

/** 파일 이름 하나(경로 구분자 · '..' 없음) */
const plainName = (s) => typeof s === 'string' && s.length > 0 && !/[\\/:]/.test(s) && s !== '.' && s !== '..';
/** 백엔드 루트 아래 상대 경로('/' 구분, 조각마다 plainName) */
const safeRel = (s) => typeof s === 'string' && s.split('/').every(plainName);

/**
 * @param {{
 *   mode: () => string, gate: () => string, backend: () => object, pointer: () => object|null, meta: () => object,
 *   persistMeta: (m: object) => void, persistPointer: (p: object) => object, writeValue: Function, loadIndexStrict: () => any[]|null,
 *   sk: (key: string) => string, pendingRoot: () => string, refreshSummary: () => void, blocked: (code: string) => Error,
 *   addUnresolved: (entries: object[]) => void,
 *   plain?: object, archive?: object, state: object, atomic: object, fs: typeof import('fs'),
 *   now: () => number, uptimeMs: () => number, hrMs: () => number, randomHex: () => string,
 * }} ctx
 */
function createResolver(ctx) {
  const { state, atomic, fs, blocked } = ctx;
  const archiveDir = state.paths.archiveDir;
  const stamp = () => `${ctx.now()}-${ctx.randomHex()}`;
  const relFromData = (abs) => {
    const rel = path.relative(state.paths.dataDir, abs);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw blocked('bad_target');
    return rel;
  };
  const exists = (p) => { try { return atomic.existsStrict(p); } catch { return false; } };

  /** 지금 미해결 목록에서 같은 항목을 찾는다(없으면 null) */
  function find(req) {
    return ctx.meta().unresolved.find((u) => sameEntry(u, { kind: req.kind, id: req.id ?? null, reason: req.reason, detail: req.detail ?? null })) ?? null;
  }

  /** 미해결 항목이 가리키는 파일. where: plain(옛 평문 경로) · current(지금 정본의 그 항목) · backend(지금 정본 폴더의 다른 파일) · pending · archive · none */
  function locate(u) {
    const be = ctx.backend();
    const current = (kind, id) => { try { return be.pathOf(kind, id ?? undefined); } catch { return null; } };
    const plainPath = (kind, id) => { try { return ctx.plain?.pathOf(kind, id ?? undefined) ?? null; } catch { return null; } };
    const tag = (abs) => {
      if (!abs) return { where: 'none' };
      const cur = current(u.kind, u.id);
      if (cur && path.resolve(cur) === path.resolve(abs)) return { where: 'current', abs };
      return { where: path.resolve(abs).startsWith(path.resolve(be.rootDir) + path.sep) ? 'backend' : 'plain', abs };
    };
    const firstExisting = (cands) => cands.find((c) => exists(c)) ?? null;
    switch (u.reason) {
      case 'source_unreadable':
        return isRereadOnly(u) ? { where: 'none' } : tag(plainPath(u.kind, u.id));
      case 'id_mismatch':
        // 목록을 다시 만들다 찾은 것은 지금 정본의 파일(detail 'current'), 그 밖은 옛 경로의 평문(#586 검토)
        return tag(u.detail === 'current' ? current(u.kind, u.id) : plainPath(u.kind, u.id));
      case 'enc_unreadable':
        return isRereadOnly(u) ? { where: 'none' } : tag(current(u.kind, u.id));
      case 'stray_plain': {
        if (u.detail === 'changed_after_move') {
          const mr = ctx.archive?.readManifest();
          if (!mr || mr.state !== 'ok') return { where: 'none' };
          const hit = Object.entries(mr.manifest.items).find(([, e]) => e.stray && !e.deletedAt && !e.resolvedAt && e.kind === u.kind && (e.id ?? null) === (u.id ?? null));
          return hit ? { where: 'archive', abs: path.join(state.paths.dataDir, ...hit[0].split('/')), archiveKey: hit[0] } : { where: 'none' };
        }
        return tag(plainPath(u.kind, u.id));
      }
      case 'bad_name': {
        if (!DIR_KINDS.has(u.kind) || !plainName(u.detail)) return { where: 'none' };
        return tag(firstExisting([path.join(be.rootDir, u.kind, u.detail), path.join(state.paths.dataDir, u.kind, u.detail)]));
      }
      case 'orphan_tmp': {
        // 이름 규칙 밖 임시 파일(kind=store)도 — 백엔드 루트 · 데이터 폴더 아래의 상대 경로면(T2)
        if (!safeRel(u.detail) || !path.basename(u.detail).endsWith('.tmp')) return { where: 'none' };
        const parts = u.detail.split('/');
        return tag(firstExisting([path.join(be.rootDir, ...parts), path.join(state.paths.dataDir, ...parts)]));
      }
      case 'restore_conflict': {
        if (!plainName(u.detail)) return { where: 'none' };
        let rel;
        try { rel = be.relPathOf(u.kind, u.id ?? undefined); } catch { return { where: 'none' }; }
        return { where: 'pending', abs: path.join(ctx.pendingRoot(), u.detail, rel) };
      }
      default:
        return { where: 'none' };
    }
  }

  /** 원천의 값(엄격) — 평문은 글자 그대로, 지금 정본·지연 삭제함의 사본은 백엔드의 해석(봉투·복호화)으로 */
  function readSource(loc) {
    const r = atomic.readStrict(loc.abs);
    if (r.state !== 'ok') throw blocked(r.state === 'absent' ? 'source_missing' : 'source_unreadable');
    let text;
    let value;
    if (loc.where === 'plain' || loc.where === 'archive' || ctx.mode() === 'plain') {
      text = r.data.toString('utf8');
      try { value = JSON.parse(text); } catch { throw blocked('source_unreadable'); }
    } else {
      const d = ctx.backend().decodeItem(r.data);
      if (d.state !== 'ok') throw blocked('source_unreadable');
      ({ text, value } = d);
    }
    if (!isContainer(value)) throw blocked('source_unreadable');
    return { text, value };
  }

  /** 파일을 보관 폴더 아래(dir\<표시>\<데이터 폴더 기준 상대 경로>)로 옮긴다. 평문 설정은 키 칸을 지운 사본을 쓰고 원본을 없앤다. */
  function moveOut(loc, kind, dir) {
    const dest = path.join(archiveDir, dir, stamp(), relFromData(loc.abs));
    const plainText = loc.where === 'plain' || loc.where === 'archive' || ctx.mode() === 'plain';
    if (kind === 'settings' && plainText) {
      const r = atomic.readStrict(loc.abs);
      if (r.state !== 'ok') throw blocked(r.state === 'absent' ? 'source_missing' : 'source_unreadable');
      atomic.ensureDir(path.dirname(dest));
      atomic.writeAtomic(dest, redactSettingsText(r.data.toString('utf8')));
      fs.unlinkSync(loc.abs);
    } else if (atomic.moveAside(loc.abs, dest) === 'absent') {
      throw blocked('source_missing');
    }
    if (loc.archiveKey) {
      // 보관 목록의 stray 항목 — 파일을 옮겼다고 적는다(정합 검사가 다시 올리지 않게 · 자동 삭제 대상이 아니다)
      const mr = ctx.archive.readManifest();
      if (mr.state === 'ok' && mr.manifest.items[loc.archiveKey]) {
        const m = { ...mr.manifest, items: { ...mr.manifest.items, [loc.archiveKey]: { ...mr.manifest.items[loc.archiveKey], resolvedAt: ctx.now(), movedTo: relFromData(dest).split(path.sep).join('/') } } };
        ctx.archive.writeManifest(m);
      }
    }
    return dest;
  }

  /** 지금 목록(index)을 고친다 — 목록을 읽지 못하면 거부 */
  function updateIndex(fn) {
    const index = ctx.loadIndexStrict();
    if (index === null) throw blocked('unresolved');
    const next = fn(index);
    if (JSON.stringify(next) !== JSON.stringify(index)) ctx.writeValue('index', undefined, next);
  }
  /** 지금 목록을 읽히는 환자 파일로 다시 만든다(목록 자체를 버린 뒤 — 환자가 보이지 않게 되지 않게) */
  function rebuildIndex() {
    const be = ctx.backend();
    const l = be.list('patients');
    if (l.state !== 'ok') throw blocked('state_unreadable');
    const index = [];
    const skipped = [];
    for (const id of l.ids) {
      const r = be.read('patients', id);
      if (r.state === 'ok' && isContainer(r.value) && r.value.id === id) index.push(indexMeta(r.value));
      // 읽히지 않는 환자 파일은 조용히 빼지 않는다 — 미해결로 올린다(T1)
      else if (r.state === 'unreadable') skipped.push({ kind: 'patients', id, reason: ctx.mode() === 'plain' ? 'source_unreadable' : 'enc_unreadable', detail: r.reason });
      else if (r.state === 'ok') skipped.push({ kind: 'patients', id, reason: 'id_mismatch', detail: 'current' });
    }
    // 빠진 환자의 미해결을 목록 쓰기보다 먼저 올린다(U6 — 목록을 쓴 뒤 끊겨도 빠진 환자가 조용히 사라지지 않게)
    if (skipped.length) ctx.addUnresolved(skipped);
    ctx.writeValue('index', undefined, index);
  }

  function removeEntries(pred) {
    const meta = ctx.meta();
    const next = meta.unresolved.filter((u) => !pred(u));
    if (next.length !== meta.unresolved.length) ctx.persistMeta({ ...meta, unresolved: next });
  }
  /** legacy 무리(브라우저 저장소의 옛 원본)를 끝냈다 — 표식을 켠다(3절) */
  function finishLegacy() {
    removeEntries((u) => LEGACY_REASONS.has(u.reason));
    const p = ctx.pointer();
    if (p && p.fileStoreInitialized !== true) ctx.persistPointer({ ...p, fileStoreInitialized: true });
  }

  const ymd = () => new Date(ctx.now()).toISOString().slice(0, 10);
  /** 새 저장 항목 id(지금 없는 것) */
  function newItemId() {
    const be = ctx.backend();
    for (let i = 0; i < 20; i += 1) {
      const id = `recovered-${ctx.now()}-${ctx.randomHex()}`;
      if (validId(id) === id && be.read('saved', id).state === 'absent') return id;
    }
    throw blocked('id_unavailable');
  }
  /** 값 하나를 복구본 저장 항목으로(있는 것을 바꾸지 않는다) */
  function addCopy(kind, value) {
    const savedAt = new Date(ctx.now()).toISOString();
    let copy;
    if (kind === 'autosave') {
      const patients = Array.isArray(value.patients) ? value.patients : null;
      if (!patients) throw blocked('source_unreadable');
      copy = { id: newItemId(), name: `자동저장 (복구 ${ymd()})`, savedAt, count: patients.length, patients };
    } else {
      copy = { ...value, id: newItemId(), name: `${typeof value.name === 'string' && value.name ? value.name : '저장본'} (복구 ${ymd()})`, savedAt };
    }
    ctx.writeValue('saved', copy.id, copy);
    return copy.id;
  }

  function assertOpen() {
    if (ctx.mode() === 'locked') throw blocked('locked');
    if (ctx.gate() !== 'open') throw blocked('write_gate');
  }

  /**
   * 푼다. 항목은 지금 미해결 목록에서 다시 찾는다.
   * @param {{ action: string, kind: string, id?: string|null, reason: string, detail?: string|null, payload?: object }} req
   * @returns {{ ok: true, action: string, added?: string[], movedTo?: string|null }}
   */
  function resolve(req) {
    assertOpen();
    const u = find(req);
    if (!u) throw blocked('not_found');
    if (!actionsFor(u).includes(req.action)) throw blocked('not_allowed');
    const legacy = LEGACY_REASONS.has(u.reason);

    if (req.action === 'import') {
      // 들이기(5절): 새로 생긴 평문 중 암호화본에 같은 항목이 없는 것 — 엄격 읽기 → 쓰기 → 되읽어 대조 → 평문을 strays\로
      if (ctx.mode() !== 'encrypted') throw blocked('plain_mode');
      const loc = locate(u);
      if (loc.where !== 'plain' && loc.where !== 'archive') throw blocked('source_missing');
      const src = readSource(loc);
      if (DIR_KINDS.has(u.kind) && src.value.id !== u.id) throw blocked('source_unreadable');
      const be = ctx.backend();
      if (be.read(u.kind, u.id ?? undefined).state !== 'absent') throw blocked('target_exists');
      // 환자는 목록에도 더해야 한다 — 쓰기 전에 목록을 엄격하게 읽어 둔다(읽지 못하면 아무것도 쓰지 않고 거부)
      const index0 = u.kind === 'patients' ? ctx.loadIndexStrict() : null;
      if (u.kind === 'patients' && index0 === null) throw blocked('unresolved');
      const written = be.pathOf(u.kind, u.id ?? undefined);
      /** 방금 쓴 사본을 discarded\로 치워 들이기 전으로 되돌린다(평문 원천은 그 자리에, 미해결도 그대로) */
      const undo = () => atomic.moveAside(written, path.join(archiveDir, 'discarded', stamp(), relFromData(written)));
      be.writeText(u.kind, u.id ?? undefined, src.text);
      const back = be.read(u.kind, u.id ?? undefined);
      if (back.state !== 'ok' || back.text !== src.text) { undo(); throw blocked('verify_failed'); }
      if (u.kind === 'patients' && !index0.some((m) => m?.id === u.id)) {
        try {
          ctx.writeValue('index', undefined, [...index0, indexMeta(src.value)]);
        } catch (err) {
          undo();
          throw err;
        }
      }
      // 재부팅 확인은 들이기가 끝난 뒤부터 센다
      const key = itemKey(u.kind, u.id ?? null);
      ctx.persistMeta({ ...ctx.meta(), durability: { ...ctx.meta().durability, [ctx.sk(key)]: durabilityRecord({ now: ctx.now(), uptimeMs: ctx.uptimeMs(), hrMs: ctx.hrMs() }) } });
      const dest = moveOut(loc, u.kind, 'strays');
      removeEntries((x) => sameEntry(x, u));
      return { ok: true, action: 'import', movedTo: relFromData(dest) };
    }

    if (req.action === 'import_as_copy') {
      // 복구본으로 들이기(5절): 새 id와 "(복구 날짜)" 이름으로 저장 목록에 더한다 — 있는 것을 바꾸지 않는다
      if (legacy) {
        // 실어 보낸 값을 쓰기 전에 모두 검사한다 — 한쪽이라도 틀리면 거부(일부만 들이고 표식을 켜지 않게)
        const p = req.payload;
        if (!isContainer(p) || Array.isArray(p)) throw blocked('bad_payload');
        const hasItems = p.savedItems !== undefined && p.savedItems !== null;
        const hasAuto = p.autoSave !== undefined && p.autoSave !== null;
        if (hasItems && !Array.isArray(p.savedItems)) throw blocked('bad_payload');
        const items = hasItems ? p.savedItems : [];
        if (items.some((it) => !isContainer(it) || Array.isArray(it) || (it.patients !== undefined && !Array.isArray(it.patients)))) throw blocked('bad_payload');
        if (hasAuto && !(isContainer(p.autoSave) && Array.isArray(p.autoSave.patients))) throw blocked('bad_payload');
        const auto = hasAuto ? p.autoSave : null;
        if (!items.length && !auto) throw blocked('bad_payload');
        const added = items.map((it) => addCopy('saved', it));
        if (auto) added.push(addCopy('autosave', auto));
        finishLegacy();
        return { ok: true, action: 'import_as_copy', added };
      }
      const loc = locate(u);
      if (loc.where === 'none') throw blocked('source_missing');
      const src = readSource(loc);
      const added = [addCopy(u.kind, src.value)];
      // 원천은 strays\로(지연 삭제 묶음에서도 빠진다 — 되살리기가 다시 부딪히지 않게). 지금 정본의 그 항목이었다면 목록에서도
      const dest = moveOut(loc, u.kind, 'strays');
      if (loc.where === 'current') afterCurrentRemoved(u);
      removeEntries((x) => sameEntry(x, u));
      return { ok: true, action: 'import_as_copy', added, movedTo: relFromData(dest) };
    }

    if (req.action === 'discard') {
      // 확인하고 버리기(5절): 지우지 않고 discarded\로 옮긴다
      if (legacy) { finishLegacy(); return { ok: true, action: 'discard', movedTo: null }; }
      if (u.reason === 'listed_missing') {
        // 그 환자 파일이 지금 있으면 목록 행을 지우지 않는다(T3)
        if (ctx.backend().read('patients', u.id).state === 'absent') updateIndex((index) => index.filter((m) => m?.id !== u.id));
        removeEntries((x) => sameEntry(x, u));
        return { ok: true, action: 'discard', movedTo: null };
      }
      if (u.reason === 'bad_id') {
        updateIndex((index) => index.filter((m) => m && typeof m.id === 'string' && validId(m.id) === m.id));
        removeEntries((x) => sameEntry(x, u));
        return { ok: true, action: 'discard', movedTo: null };
      }
      const loc = locate(u);
      // 원천이 없거나 찾을 수 없으면 버릴 것이 없다 — 미해결만 내린다(T2 — 영구히 막히지 않게). 지금 정본의 항목이었다면 목록도 맞춘다
      // 존재 확인 오류(EACCES · EIO 등)는 "없음"이 아니다 — 그대로 던져 목록·미해결을 바꾸지 않는다(#586 검토)
      if (loc.where === 'none' || !atomic.existsStrict(loc.abs)) {
        if (loc.where === 'current') afterCurrentRemoved(u);
        removeEntries((x) => sameEntry(x, u));
        return { ok: true, action: 'discard', movedTo: null };
      }
      // 읽지 못함 계열은 버리기 직전에 다시 읽는다 — 지금 읽히면 버리지 않고 미해결만 내린다(T3)
      if (u.reason === 'source_unreadable' || u.reason === 'enc_unreadable') {
        let src = null;
        try { src = readSource(loc); } catch { /* 여전히 읽지 못한다 */ }
        if (src && u.kind === 'index' && !Array.isArray(src.value)) src = null; // 목록은 배열이어야 읽힌 것이다(U6)
        if (src) {
          // 목록을 다시 만들 때 빠졌던 지금 정본의 환자면 목록에도 되돌린다(#586 검토)
          if (loc.where === 'current' && u.kind === 'patients' && src.value.id === u.id) {
            updateIndex((index) => (index.some((m) => m?.id === u.id) ? index : [...index, indexMeta(src.value)]));
          }
          removeEntries((x) => sameEntry(x, u));
          return { ok: true, action: 'discard', movedTo: null, readableNow: true };
        }
      }
      if (loc.where === 'current' && u.kind === 'index') {
        // 목록 자체: 옛 목록의 사본을 먼저 두고 새 목록을 그 자리에 쓴다 — 목록이 없는 순간이 없게(T1)
        const dest = path.join(archiveDir, 'discarded', stamp(), relFromData(loc.abs));
        atomic.ensureDir(path.dirname(dest));
        fs.copyFileSync(loc.abs, dest, fs.constants.COPYFILE_EXCL);
        rebuildIndex();
        removeEntries((x) => sameEntry(x, u));
        return { ok: true, action: 'discard', movedTo: relFromData(dest) };
      }
      const dest = moveOut(loc, u.kind, 'discarded'); // 원천이 그사이 사라졌으면 source_missing
      if (loc.where === 'current') afterCurrentRemoved(u);
      removeEntries((x) => sameEntry(x, u));
      return { ok: true, action: 'discard', movedTo: relFromData(dest) };
    }
    throw blocked('not_allowed');
  }

  /** 지금 정본의 항목을 옮긴 뒤 — 환자면 목록에서 빼고, 목록 자체면 읽히는 환자 파일로 다시 만든다 */
  function afterCurrentRemoved(u) {
    if (u.kind === 'patients') updateIndex((index) => index.filter((m) => m?.id !== u.id));
    else if (u.kind === 'index') rebuildIndex();
  }

  /** 버린 것 · 들인 원천의 묶음 이름(상태 요약 — 읽지 못하면 빈 목록) */
  function counts() {
    const names = (dir) => { const l = atomic.listDir(path.join(archiveDir, dir)); return l.state === 'ok' ? l.names : []; };
    return { discarded: names('discarded'), strays: names('strays') };
  }

  return { find, resolve, locate, counts, addCopy };
}

module.exports = { createResolver, actionsFor, stripApiKeys, redactSettingsText, isRereadOnly };
