'use strict';
// electron/main/fs/plainMigration.js — 평문 → 암호화 첫 실행 이전과 정합 검사(REFACTORING_ROADMAP Phase 3 P3-23d)
//
// 구간 B 계획 4절을 따른다. 아직 어디에도 연결하지 않는다(원칙 6). 모든 연산은 동기다(원칙 3).
//   0 잠금(store.lock — 죽은 프로세스의 것은 넘겨받는다)
//   - 열쇠가 디스크에 적혔는지 먼저 본다(멈춤 ① 결정): 디스크의 Local State에 열쇠 칸이 없으면 아무것도 쓰지 않고 'await_key'
//   1 포인터 migrating + 키 확인 파일. 만들다 만 gen-1이 있으면 지우지 않고, 모든 항목이 옛 경로의 원본과 글자가 같을 때만 이어 쓴다
//   2 항목마다 엄격 읽기 → JSON 해석 → gen-1에 원본 글자 그대로 → 되읽어 글자 대조 → verified에 sha256. 평문은 건드리지 않는다
//   3 정본 전환: 포인터 한 번의 원자적 쓰기(everEncrypted=true, gen=1) → ACTIVE
//   4 보관: 해시 재확인 → 같은 볼륨 이름 바꾸기 → 옮긴 파일 재해시 → 보관 목록
//   5 done
// 3 이전의 실패(던짐): 이 실행이 이어 쓰던 gen-1을 지우고(정본이 된 적이 없다) 이번 실행은 평문으로 연다 — 지우지 못하면 잠근다.
// 미해결(옮기지도 지우지도 않는다): 읽지 못한 원본 · 이름 규칙 밖 · index의 규칙 밖 id · 목록이 가리키는데 없는 환자 · 이름과 내용의 id가 다름.
const path = require('path');
const { COLLECTION_KINDS, SINGLE_KINDS, validId, checkKey, writeKeyCheck } = require('./secureStore');
const { defaultPointer, durabilityRecord } = require('./storeState');

const isContainer = (v) => v !== null && typeof v === 'object';
const itemKey = (kind, id) => (id === null || id === undefined ? kind : `${kind}/${id}`);

/**
 * 잠금(4절 0단계). 이미 있으면 그 pid가 살아 있는지 보고, 죽었으면 넘겨받는다(원자적으로 바꿔 쓰고 되읽어 확인).
 * @returns {{ acquired: boolean, release: () => void }}
 */
/** 주인을 아직 쓰지 않은(또는 읽지 못하는) 넘겨받기 표식은 이 시간이 지나야 끝난 것으로 본다 */
const CLAIM_STALE_MS = 30_000;

/**
 * 잠금·넘겨받기 표식에는 쓴 프로세스가 패키지된 실행인지 적는다(`<pid>:p:<난수>` · `<pid>:d:<난수>`, 표식은 `<pid>:p` · `<pid>:d`).
 * ownsUserData — 이 프로세스가 이 데이터 폴더의 단일 실행 잠금(Electron requestSingleInstanceLock — 패키지된 앱만, 두 타깃이 함께 쓴다)을
 * 쥐고 있다. 그러면 **패키지된 실행이 쓴** 다른 pid의 잠금·표식은 그 주인이 끝난 것이 확실하므로 넘겨받는다(위험 16 — 끝난 프로세스의
 * pid를 다른 프로그램이 다시 쓰면 store_busy가 이어지던 것). 개발 실행은 단일 실행 잠금에 참여하지 않으므로 개발 실행이 쓴 것과 표시가
 * 없는 옛 형식은 지금처럼 그 pid가 살아 있는지로 본다(같은 --user-data-dir를 쓰는 살아 있는 개발 실행의 잠금을 빼앗지 않는다 — P3-24c-1
 * 검토). 내용이 없는(만드는 중일 수 있는) 잠금·표식은 늘 나이로 본다.
 */
function acquireStoreLock({ atomic, fs, lockPath, pid = process.pid, isPidAlive, now = () => Date.now(), packaged = false, ownsUserData = false }) {
  const kind = packaged ? 'p' : 'd';
  const token = `${pid}:${kind}:${Math.random().toString(36).slice(2)}`;
  /** 패키지된 실행이 쓴 것이 확실한가(`<pid>:p` 또는 `<pid>:p:<난수>`) */
  const writtenByPackaged = (text) => { const parts = text.split(':'); return parts.length >= 2 && parts[1] === 'p'; };
  /** 단일 실행 잠금을 쥔 이 프로세스가 볼 때 그 주인이 끝났는가 */
  const ownerGoneForSure = (text) => ownsUserData && writtenByPackaged(text);
  const release = () => {
    try { if (fs.readFileSync(lockPath, 'utf8') === token) fs.unlinkSync(lockPath); } catch { /* 이미 없음 */ }
  };
  try {
    atomic.ensureDir(path.dirname(lockPath));
    const fd = fs.openSync(lockPath, 'wx');
    try { fs.writeSync(fd, token); } finally { fs.closeSync(fd); }
    return { acquired: true, release };
  } catch (err) {
    if (err?.code !== 'EEXIST') return { acquired: false, release: () => {} };
  }
  let content;
  try { content = String(fs.readFileSync(lockPath, 'utf8')); } catch { return { acquired: false, release: () => {} }; } // 읽지 못하면 바쁨으로
  const owner = Number(content.split(':')[0]);
  const busy = { acquired: false, release: () => {} };
  // 넘겨받는다: 같은 pid(앞선 프로세스 — 잠금은 프로세스마다 한 번만 잡고 pid는 재사용된다) · 그 pid의 프로세스가 없음 ·
  // 내용이 없거나 형식이 틀림(만들다 끊김)인데 충분히 오래됨(만드는 중일 수 있으므로 바로 넘겨받지 않는다)
  let stale;
  if (Number.isInteger(owner) && owner > 0) {
    stale = owner === pid || ownerGoneForSure(content) || !isPidAlive(owner);
  } else {
    let age = 0;
    try { age = now() - fs.statSync(lockPath).mtimeMs; } catch { return busy; }
    stale = age > CLAIM_STALE_MS;
  }
  if (!stale) return busy;
  // 넘겨받기는 확인한 그 잠금(내용)마다 표식 파일 하나로 직렬화한다(wx — 하나만 만든다). 표식을 만든 프로세스만 잠금이 아직
  // 확인한 그대로인지 다시 보고 바꾼다. 표식을 만든 프로세스가 도중에 끝났으면(그 pid가 없음) 다음 세대 표식으로.
  const claimBase = `${lockPath}.reclaim-${require('crypto').createHash('sha256').update(content).digest('hex').slice(0, 16)}`;
  // 넘겨받은 뒤: 이 잠금 내용의 표식을 모두 치운다(끝난 넘겨받기의 표식이 쌓이지 않게 — 늦게 온 프로세스는 잠금 내용이 바뀐 것을 보고 물러난다)
  const clearClaims = () => {
    const dir = path.dirname(lockPath);
    const prefix = `${path.basename(claimBase)}-`;
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return; }
    for (const n of names) if (n.startsWith(prefix)) { try { fs.unlinkSync(path.join(dir, n)); } catch { /* 이미 없음 */ } }
  };
  // 표식 자리는 차례로 본다 — 끝난 넘겨받기의 표식은 건너뛰고 첫 빈자리를 만든다(쌓여도 언젠가 빈자리가 있다). 상한은 이상한
  // 파일 시스템에서 끝없이 돌지 않게 하는 방어다
  for (let gen = 0; gen < 10_000; gen += 1) {
    const claim = `${claimBase}-${gen}`;
    let fd;
    try {
      fd = fs.openSync(claim, 'wx');
    } catch (err) {
      if (err?.code !== 'EEXIST') return busy;
      let claimText = '';
      try { claimText = String(fs.readFileSync(claim, 'utf8')); } catch { /* 읽지 못함 — 아래에서 나이로 */ }
      const claimOwner = Number(claimText.split(':')[0]);
      if (Number.isInteger(claimOwner) && claimOwner > 0) {
        if (claimOwner !== pid && !ownerGoneForSure(claimText) && isPidAlive(claimOwner)) return busy; // 다른 프로세스가 넘겨받는 중
        continue; // 표식의 주인이 끝났다 — 다음 세대 표식으로
      }
      // 주인을 아직 쓰지 않은 표식(만드는 중일 수 있다): 충분히 오래됐을 때만 끝난 것으로 본다
      let age = 0;
      try { age = now() - fs.statSync(claim).mtimeMs; } catch { return busy; }
      if (age <= CLAIM_STALE_MS) return busy;
      continue;
    }
    try { fs.writeSync(fd, `${pid}:${kind}`); } finally { fs.closeSync(fd); }
    try {
      if (String(fs.readFileSync(lockPath, 'utf8')) !== content) return busy; // 그사이 다른 프로세스가 넘겨받았다
      atomic.writeAtomic(lockPath, token);
      if (fs.readFileSync(lockPath, 'utf8') === token) { clearClaims(); return { acquired: true, release }; }
    } catch { /* 넘겨받지 못했다 */ } finally {
      try { fs.unlinkSync(claim); } catch { /* 이미 없음 */ }
    }
    return busy;
  }
  return busy;
}

/**
 * 옛 경로의 평문 원본을 모은다(엄격). 미해결은 그 자리에 두고 이유와 함께 돌려준다.
 * @returns {{ items: Array<{ kind: string, id: string|null, rel: string, text: string, sha256: string }>,
 *             unresolved: Array<{ kind: string, id: string|null, reason: string, detail?: string }>,
 *             hadIndex: boolean, hadPresets: boolean }}
 */
function collectPlainSources(plain) {
  const items = [];
  const unresolved = [];
  const add = (kind, id, r) => items.push({ kind, id, rel: plain.relPathOf(kind, id ?? undefined).split(path.sep).join('/'), text: r.text, sha256: r.sha256 });
  const readItem = (kind, id) => {
    const r = plain.read(kind, id ?? undefined);
    if (r.state === 'unreadable') { unresolved.push({ kind, id, reason: 'source_unreadable', detail: r.reason }); return null; }
    if (r.state === 'ok' && !isContainer(r.value)) { unresolved.push({ kind, id, reason: 'source_unreadable', detail: 'shape' }); return null; }
    return r;
  };

  for (const kind of COLLECTION_KINDS) {
    const l = plain.list(kind);
    if (l.state !== 'ok') { unresolved.push({ kind, id: null, reason: 'source_unreadable', detail: `list:${l.reason}` }); continue; }
    for (const name of l.badNames) unresolved.push({ kind, id: null, reason: 'bad_name', detail: name });
    for (const id of l.ids) {
      const r = readItem(kind, id);
      if (!r || r.state !== 'ok') continue;
      if (r.value.id !== id) { unresolved.push({ kind, id, reason: 'id_mismatch' }); continue; }
      add(kind, id, r);
    }
  }

  let hadIndex = false;
  let hadPresets = false;
  for (const kind of SINGLE_KINDS) {
    const r0 = plain.read(kind);
    if (kind === 'index' && r0.state !== 'absent') hadIndex = true;
    if (kind === 'presets' && r0.state !== 'absent') hadPresets = true;
    const r = readItem(kind, null);
    if (!r || r.state !== 'ok') continue;
    if (kind === 'index') {
      if (!Array.isArray(r.value)) { unresolved.push({ kind, id: null, reason: 'source_unreadable', detail: 'shape' }); continue; }
      const patientIds = new Set(items.filter((i) => i.kind === 'patients').map((i) => i.id));
      const unresolvedPatients = new Set(unresolved.filter((u) => u.kind === 'patients' && u.id).map((u) => u.id));
      // 환자 폴더 목록을 읽지 못했으면 "없음"을 판정할 수 없다(그 폴더의 목록 오류가 이미 미해결이다)
      const patientsUnlisted = unresolved.some((u) => u.kind === 'patients' && !u.id && String(u.detail ?? '').startsWith('list:'));
      for (const meta of r.value) {
        const id = meta && typeof meta.id === 'string' ? meta.id : null;
        if (!id || validId(id) !== id) { unresolved.push({ kind: 'index', id: null, reason: 'bad_id', detail: String(meta?.id).slice(0, 50) }); continue; }
        if (!patientIds.has(id) && !unresolvedPatients.has(id) && !patientsUnlisted) unresolved.push({ kind: 'patients', id, reason: 'listed_missing' });
      }
    }
    add(kind, null, r);
  }
  return { items, unresolved, hadIndex, hadPresets };
}

/**
 * 첫 실행 이전(4절). 부른 쪽(storeRuntime)은 창을 만들기 전에 동기로 부른다.
 * @param {{
 *   atomic: object, fs: typeof import('fs'), state: ReturnType<import('./storeState').createStoreState>,
 *   plain: object, openGen: (n: number) => object, archive: ReturnType<import('./plainArchive').createPlainArchive>,
 *   encryptString: Function, decryptString: Function,
 *   localStateKeyOnDisk: () => boolean,
 *   pointer: object|null, meta: object, runId: string, now: () => number, uptimeMs: () => number, hrMs: () => number,
 *   removeDir: (dir: string) => void,       만들다 만 gen-1 지우기(정본이 된 적이 없는 것만)
 * }} ctx
 * @returns {{ status: 'await_key' } | { status: 'locked', reason: string }
 *   | { status: 'plain_this_run', error: string }
 *   | { status: 'done' | 'committed', pointer: object, meta: object }}
 */
function migratePlainToEncrypted(ctx) {
  const { atomic, state, plain, openGen, encryptString, decryptString, localStateKeyOnDisk, runId, now, uptimeMs, hrMs } = ctx;
  if (!localStateKeyOnDisk()) return { status: 'await_key' };

  const sources = collectPlainSources(plain);
  const gen1 = openGen(1);
  const gen1Dir = state.paths.genDir(1);
  const oldPointer = ctx.pointer;

  // 1단계 — 만들다 만 gen-1(정본 전환 전)은 원본과 전부 같을 때만 이어 쓴다
  const gensRead = state.listGens();
  if (gensRead.state !== 'ok') return { status: 'locked', reason: 'state_unreadable' };
  const partial = gensRead.gens.find((g) => g.n === 1);
  if (gensRead.gens.some((g) => g.n !== 1 || g.active)) return { status: 'locked', reason: 'store_ambiguous' };
  if (partial) {
    if (oldPointer?.phase !== 'migrating') return { status: 'locked', reason: 'store_ambiguous' };
    const bySrc = new Map(sources.items.map((i) => [itemKey(i.kind, i.id), i]));
    const v = gen1.verifyAll();
    if (v.listErrors.length || v.badNames.length) return { status: 'locked', reason: 'store_ambiguous' };
    for (const it of v.items) {
      const src = bySrc.get(itemKey(it.kind, it.id));
      if (it.state !== 'ok' || !src || src.sha256 !== it.sha256) return { status: 'locked', reason: 'store_ambiguous' };
    }
  }

  // 앞선 시도가 남긴 대조 해시·gen-1 항목 기록은 물려받지 않는다(정본 전환 전에는 그 값에 기대는 것이 없다 — 이번 시도가 모든
  // 원본을 다시 대조해 채운다. 물려받으면 이번에 읽지 못해 복사하지 않은 원본이 "대조됨"으로 보관될 수 있다)
  const durability = Object.fromEntries(Object.entries(ctx.meta.durability ?? {}).filter(([k]) => !k.startsWith('gen-1:') && k !== 'gen-1'));
  const meta = { ...ctx.meta, verified: {}, durability };
  try {
    if (partial) {
      // 정본이 된 적이 없는 gen-1의 끊긴 쓰기 — 통째로 지워도 되는 사본이므로(해석 ①) 남은 임시 파일만 치우고 이어 쓴다
      const { TMP_PATTERN } = require('./atomicFile');
      for (const sub of ['', 'saved', 'patients']) {
        const dir = sub ? path.join(gen1Dir, sub) : gen1Dir;
        const l = atomic.listDir(dir);
        if (l.state !== 'ok') throw Object.assign(new Error('migration: cannot list partial gen-1'), { code: l.reason });
        for (const name of l.names) if (TMP_PATTERN.test(name)) ctx.fs.unlinkSync(path.join(dir, name));
      }
    }
    state.writePointer(defaultPointer({
      mode: 'encrypted', phase: 'migrating', everEncrypted: false, gen: null, runId,
      fileStoreInitialized: oldPointer?.fileStoreInitialized ?? false,
      presetsInitialized: oldPointer?.presetsInitialized ?? false,
    }));
    const kc = checkKey({ atomic, secureDir: state.paths.secureDir, decryptString });
    if (kc.state !== 'ok') writeKeyCheck({ atomic, secureDir: state.paths.secureDir, encryptString });
    atomic.ensureDir(gen1Dir);

    // 2단계 — 복사·대조
    for (const src of sources.items) {
      const existing = gen1.read(src.kind, src.id ?? undefined);
      if (!(existing.state === 'ok' && existing.text === src.text)) {
        gen1.writeText(src.kind, src.id ?? undefined, src.text);
        const back = gen1.read(src.kind, src.id ?? undefined);
        if (back.state !== 'ok' || back.text !== src.text) throw Object.assign(new Error('migration: readback mismatch'), { code: 'VERIFY' });
      }
      meta.verified[itemKey(src.kind, src.id)] = src.sha256;
    }
    meta.unresolved = mergeUnresolved(meta.unresolved, sources.unresolved);
    state.writeMeta(meta); // 대조 해시를 정본 전환보다 먼저 남긴다(전환 뒤 끊겨도 정합 검사가 원본을 알아본다)
    if (!localStateKeyOnDisk()) throw Object.assign(new Error('migration: key not on disk'), { code: 'KEY_NOT_ON_DISK' });
  } catch (err) {
    // 3 이전의 실패 — 정본이 된 적이 없는 gen-1을 지우고 이번 실행은 평문으로
    try { ctx.removeDir(gen1Dir); } catch { return { status: 'locked', reason: 'migration_failed' }; }
    return { status: 'plain_this_run', error: err?.code || err?.message || 'error' };
  }

  // 3단계 — 정본 전환(포인터 한 번). 재부팅 확인 기록은 항목마다(나중에 들인 항목은 그때의 기록을 갖는다)
  const t = now();
  const rec = durabilityRecord({ now: t, uptimeMs: uptimeMs(), hrMs: hrMs() });
  meta.durability = { ...meta.durability };
  for (const src of sources.items) meta.durability[`gen-1:${itemKey(src.kind, src.id)}`] = rec; // 범위:항목(storeFacade와 같은 키)
  meta.migratedAt = meta.migratedAt ?? t;
  state.writeMeta(meta);
  const pointer = state.writePointer(defaultPointer({
    mode: 'encrypted', phase: 'committed', everEncrypted: true, gen: 1, runId,
    fileStoreInitialized: oldPointer?.fileStoreInitialized === true || sources.hadIndex ? true : (oldPointer?.fileStoreInitialized ?? false),
    presetsInitialized: oldPointer?.presetsInitialized === true || sources.hadPresets ? true : (oldPointer?.presetsInitialized ?? false),
  }));
  state.writeActive(1, t);

  // 4·5단계 — 보관과 done(끊기면 다음 시작이 completeMigration으로 이어 한다)
  return { status: 'done', ...completeMigration({ ...ctx, gen: gen1, pointer, meta }) };
}

/**
 * 정본 전환 뒤의 마무리(4·5단계): 정합 검사(대조된 원본 보관) → archivedAt·backupPromptPending → 포인터 done.
 * 전환 직후와, 전환 뒤 끊긴 다음 시작(포인터 committed)에서 같은 코드를 쓴다. 보관 폴더는 포인터의 runId(전환한 실행)를 쓴다.
 * @returns {{ pointer: object, meta: object }}
 */
function completeMigration({ state, plain, archive, gen, pointer, meta, now, uptimeMs, hrMs }) {
  const reconciled = reconcileLegacy({ plain, archive, gen, scope: `gen-${pointer.gen}`, meta, runId: pointer.runId, now, uptimeMs, hrMs });
  const doneMeta = {
    ...reconciled.meta,
    archive: { ...reconciled.meta.archive, archivedAt: reconciled.meta.archive.archivedAt ?? now() },
    backupPromptPending: pointer.phase === 'done' ? reconciled.meta.backupPromptPending : true,
  };
  state.writeMeta(doneMeta);
  const donePointer = pointer.phase === 'done' ? pointer : state.writePointer({ ...pointer, phase: 'done' });
  return { pointer: donePointer, meta: doneMeta };
}

/** 미해결 목록 합치기(같은 종류·id·이유는 하나로). */
function mergeUnresolved(list, more) {
  const out = [...list];
  const seen = new Set(out.map((u) => `${u.kind}|${u.id ?? ''}|${u.reason}|${u.detail ?? ''}`));
  for (const u of more) {
    const k = `${u.kind}|${u.id ?? ''}|${u.reason}|${u.detail ?? ''}`;
    if (!seen.has(k)) { seen.add(k); out.push(u); }
  }
  return out;
}

/**
 * 정합 검사(4절 끝 — runId는 보관 폴더를 정한 이전 실행의 것, 포인터의 runId): 정본 전환 뒤 옛 경로에 평문이 있으면 —
 *   - sha256이 verified와 같으면 대조된 원본이므로 보관한다
 *   - 이전 때 읽지 못했던 원본(미해결 source_unreadable — 항목 또는 그 폴더 목록)이 이제 읽히고, 암호화본에 같은 항목이 없으면
 *     "다시 읽기"(5절)를 한다: 그 항목만 2 ~ 4단계(쓰기 → 되읽어 대조 → verified → 보관). 있는 암호화본은 덮어쓰지 않는다
 *   - 그 밖은 "이전 뒤 새로 생긴 평문"으로 그 자리에 둔 채 미해결(stray_plain)
 * 이미 다른 이유로 미해결인 항목은 건드리지 않는다.
 * @returns {{ meta: object, archived: string[], reread: string[] }}
 */
function reconcileLegacy({ plain, archive, gen, scope, meta: meta0, runId, now, uptimeMs, hrMs }) {
  let meta = { ...meta0, unresolved: [...meta0.unresolved], verified: { ...meta0.verified }, durability: { ...meta0.durability } };
  const archived = [];
  const reread = [];
  const sources = collectPlainSources(plain);
  const mr = archive.readManifest();
  if (mr.state === 'unreadable') return { meta, archived, reread }; // 보관 목록을 읽지 못하면 옮기지 않는다(그 자리에 둔다)
  let manifest = mr.state === 'ok' ? mr.manifest : { v: 1, items: {} };

  // 다시 읽기 대상: 이전 때 읽지 못한 항목 · 목록을 읽지 못한 폴더(그 폴더의 아직 대조되지 않은 원본)
  const unreadableItem = new Set(meta.unresolved.filter((u) => u.reason === 'source_unreadable' && u.id).map((u) => itemKey(u.kind, u.id)));
  const unreadableSingle = new Set(meta.unresolved.filter((u) => u.reason === 'source_unreadable' && !u.id && !String(u.detail ?? '').startsWith('list:')).map((u) => u.kind));
  const unlistedKinds = new Set(meta.unresolved.filter((u) => u.reason === 'source_unreadable' && !u.id && String(u.detail ?? '').startsWith('list:')).map((u) => u.kind));
  const otherUnresolvedKeys = new Set(meta.unresolved.filter((u) => u.reason !== 'source_unreadable').map((u) => itemKey(u.kind, u.id)));

  const strays = [];
  const failed = []; // 보관 중 입출력 오류 — 그 항목은 그 자리에 두고 다음 시작에 다시(source_unreadable은 시작마다 다시 계산된다)
  /** 보관 하나. 입출력 오류는 시작을 끊지 않고 그 항목만 미해결로 남긴다. */
  const tryArchive = ({ srcRel, kind, id, expectedSha }) => {
    try {
      return archive.archiveOriginal({ manifest, srcRel, kind, id, expectedSha, runId, now: now() });
    } catch (err) {
      failed.push({ kind, id: id ?? null, reason: 'source_unreadable', detail: `archive:${err?.code || 'EIO'}` });
      return null;
    }
  };
  const retry = []; // 다시 읽기를 이번에 끝내지 못한 항목 — 다음 시작에 다시 볼 수 있게 표식(source_unreadable)을 남긴다
  const retryMark = (src) => retry.push({ kind: src.kind, id: src.id, reason: 'source_unreadable', detail: 'reread_pending' });
  for (const src of sources.items) {
    const key = itemKey(src.kind, src.id);
    if (otherUnresolvedKeys.has(key)) continue;
    const rereadable = unreadableItem.has(key) || (src.id === null && unreadableSingle.has(src.kind)) || (src.id !== null && unlistedKinds.has(src.kind));
    const existing = meta.verified[key] !== src.sha256 && rereadable && gen ? gen.read(src.kind, src.id ?? undefined) : null;
    // 암호화본을 읽지 못했다(한 번의 입출력 오류일 수 있다) — 새로 생긴 평문으로 단정하지 않고 다음 시작에 다시 본다
    if (existing && existing.state === 'unreadable') { retryMark(src); continue; }
    // 암호화본이 없으면 쓰고, 이미 원본과 글자가 같은 암호화본이 있으면(앞선 다시 읽기가 기록 전에 끊김) 그대로 확정한다
    if (existing && (existing.state === 'absent' || (existing.state === 'ok' && existing.text === src.text))) {
      if (existing.state === 'absent') {
        gen.writeText(src.kind, src.id ?? undefined, src.text);
        const back = gen.read(src.kind, src.id ?? undefined);
        if (back.state !== 'ok' || back.text !== src.text) { retryMark(src); continue; } // 다음 시작에 다시(같은 사본이면 그때 확정)
        meta.durability[`${scope}:${key}`] = durabilityRecord({ now: now(), uptimeMs: uptimeMs(), hrMs: hrMs() });
      } else if (!meta.durability[`${scope}:${key}`]) {
        // 앞선 다시 읽기가 쓴 같은 사본으로 확정한다 — 그 항목의 재부팅 기록이 없으면 지금부터 센다(보관본 삭제의 근거가 될 수 있게)
        meta.durability[`${scope}:${key}`] = durabilityRecord({ now: now(), uptimeMs: uptimeMs(), hrMs: hrMs() });
      }
      meta.verified[key] = src.sha256;
      reread.push(src.rel);
    }
    if (meta.verified[key] !== src.sha256) { strays.push({ kind: src.kind, id: src.id, reason: 'stray_plain' }); continue; }
    // 보관 직전: 대응하는 암호화본이 지금 세대에 있고 글자가 원본과 같은지 본다(4절 4단계 "대조된 암호화본이 있다") — 대조 해시만
    // 믿고 옮기지 않는다. 읽지 못하면 다음 시작에 다시 보고, 없거나 다르면 그 자리에 둔 채 미해결
    const enc = gen ? gen.read(src.kind, src.id ?? undefined) : { state: 'absent' };
    if (enc.state === 'unreadable') { retry.push({ kind: src.kind, id: src.id, reason: 'source_unreadable', detail: 'archive_check' }); continue; }
    if (enc.state !== 'ok' || enc.text !== src.text) {
      strays.push({ kind: src.kind, id: src.id, reason: 'stray_plain', detail: enc.state === 'ok' ? 'encrypted_differs' : 'no_encrypted_copy' });
      continue;
    }
    const r = tryArchive({ srcRel: src.rel, kind: src.kind, id: src.id, expectedSha: src.sha256 });
    if (!r) continue;
    manifest = r.manifest;
    archive.writeManifest(manifest);
    if (r.status === 'archived') archived.push(src.rel);
    else if (r.status === 'changed' || r.status === 'changed_after_move' || r.status === 'duplicate') strays.push({ kind: src.kind, id: src.id, reason: 'stray_plain', detail: r.status });
  }
  // 앞선 실행이 옮기고 목록을 쓰기 전에 끊긴 보관 파일(원본은 이미 없다) — archiveOriginal이 목록만 채운다
  // 지금 읽지 못한 원본(그 항목 · 그 폴더의 목록)은 "없음"이 아니다 — 이 복구에서 빼고 위의 미해결 계산에 맡긴다
  const unreadableNow = new Set(sources.unresolved.filter((u) => u.reason === 'source_unreadable').map((u) => itemKey(u.kind, u.id)));
  for (const [key, sha] of Object.entries(meta.verified)) {
    const [kind, id] = key.includes('/') ? key.split('/') : [key, null];
    const rel = plain.relPathOf(kind, id ?? undefined).split(path.sep).join('/');
    if (sources.items.some((s) => s.rel === rel)) continue;
    if (unreadableNow.has(key) || (id !== null && unreadableNow.has(kind))) continue;
    const r = tryArchive({ srcRel: rel, kind, id, expectedSha: sha });
    if (!r) continue;
    if (r.status === 'archived') { manifest = r.manifest; archive.writeManifest(manifest); archived.push(rel); }
    // 바뀐 원본을 옮긴 직후 끊겼다 — 보관 파일을 stray로 목록에 되살리고 미해결로 올린다(변경이 숨지 않게)
    if (r.status === 'changed_after_move') { manifest = r.manifest; archive.writeManifest(manifest); strays.push({ kind, id, reason: 'stray_plain', detail: r.status }); }
  }
  // 보관 목록의 stray 항목(옮긴 뒤 바뀐 것으로 판명된 원본)은 시작마다 미해결로 반영한다(목록을 쓰고 메타를 쓰기 전에 끊겨도)
  for (const entry of Object.values(manifest.items)) {
    if (entry.stray && !entry.deletedAt && !entry.resolvedAt) strays.push({ kind: entry.kind, id: entry.id ?? null, reason: 'stray_plain', detail: 'changed_after_move' });
  }
  // "읽지 못한 원본"은 매번 지금 읽은 결과로 다시 계산한다 — 이제 읽히는 것(다시 읽어 들였거나, 이미 대조돼 보관했거나,
  // 새로 생긴 평문으로 아래에서 다시 올라오는 것)은 내리고, 아직 읽지 못하는 것은 sources.unresolved로 다시 올라온다
  meta.unresolved = meta.unresolved.filter((u) => u.reason !== 'source_unreadable');
  // 전환 뒤에는 대조된 환자 파일이 보관 폴더로 옮겨지는 것이 정상이다 — 옛 index가 가리켜도 "없음"이 아니다(암호화본에 있다)
  const current = sources.unresolved.filter((u) => !(u.reason === 'listed_missing' && meta.verified[itemKey(u.kind, u.id)]));
  meta.unresolved = mergeUnresolved(meta.unresolved, [...strays, ...current, ...retry, ...failed]);
  return { meta, archived, reread };
}

module.exports = { acquireStoreLock, collectPlainSources, migratePlainToEncrypted, completeMigration, reconcileLegacy, mergeUnresolved, itemKey };
