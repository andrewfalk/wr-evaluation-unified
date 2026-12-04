// 평문 → 암호화 첫 실행 이전과 시작 준비(REFACTORING_ROADMAP Phase 3 P3-23d — 미연결 모듈의 시험).
// 계획 4절(0 ~ 5단계 · 미해결 · 만들다 만 첫 복사본 · 3 이전의 실패 · 정합 검사) · 3절(열쇠가 디스크에 적힌 뒤에만 잠근다 — 멈춤 ①) ·
// 검증 "전수 실패 주입"의 단언 ① ~ ⑤.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { openStandaloneStore } = require('../main/fs/storeFacade.js');
const { collectPlainSources } = require('../main/fs/plainMigration.js');
const { defaultPointer } = require('../main/fs/storeState.js');
const { makeStoreEnv, writeLegacyFixture, tree, decryptGen, ageLeftoverLocks, yieldToWorker } = require('../../scripts/lib/storeFixture.cjs');
const { createFaultFs, enumerateFaults } = require('../../scripts/lib/faultFs.cjs');

let tmp;
let dataDir;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-mig-'));
  dataDir = path.join(tmp, 'wr-eval-data');
  fs.mkdirSync(dataDir);
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

/** 연결부가 할 시작(storeRuntime 흉내): 열쇠가 디스크에 없으면 await_key. */
function boot(env, o = {}) {
  ageLeftoverLocks(dataDir); // 다시 시작은 앞선 프로세스가 끝나고 충분히 지난 뒤
  return openStandaloneStore({
    atomic: env.atomic, fs: env.fs, state: env.state, plain: env.plain, openGen: env.openGen, archive: env.archive,
    encryptString: env.ss.encryptString, decryptString: env.ss.decryptString,
    cryptoRoundTrip: o.cryptoRoundTrip ?? (() => true),
    localStateKeyOnDisk: o.localStateKeyOnDisk ?? (() => true),
    isPidAlive: () => false, pid: 4242, startId: o.startId ?? 'run-A', now: env.now, uptimeMs: env.uptimeMs, hrMs: env.hrMs,
    forcePlainThisRun: o.forcePlainThisRun,
  });
}

const legacyRels = () => Object.keys(tree(dataDir)).filter((r) => !r.startsWith('secure/') && !r.startsWith('plain-archive/') && !r.startsWith('store-') && !r.startsWith('stale-tmp/') && !r.startsWith('pending-delete/'));

describe('원본 모으기 — 미해결 분류(4절)', () => {
  it('읽지 못함 · 이름 규칙 밖 · 목록의 규칙 밖 id · 목록이 가리키는데 없음 · 이름과 내용의 id가 다름', () => {
    writeLegacyFixture(dataDir, {
      extra: (d) => {
        fs.writeFileSync(path.join(d, 'saved', 'bad name.json'), '{}');
        fs.writeFileSync(path.join(d, 'saved', 'item-9.json'), '{ broken');
        fs.writeFileSync(path.join(d, 'saved', 'item-8.json'), JSON.stringify({ id: 'other' }));
        const idx = JSON.parse(fs.readFileSync(path.join(d, 'index.json'), 'utf8'));
        idx.push({ id: 'p-404' }, { id: '../x' });
        fs.writeFileSync(path.join(d, 'index.json'), JSON.stringify(idx));
      },
    });
    const env = makeStoreEnv({ dataDir });
    const s = collectPlainSources(env.plain);
    expect(s.unresolved.map((u) => [u.kind, u.id, u.reason])).toEqual([
      ['saved', null, 'bad_name'],
      ['saved', 'item-8', 'id_mismatch'],
      ['saved', 'item-9', 'source_unreadable'],
      ['patients', 'p-404', 'listed_missing'],
      ['index', null, 'bad_id'],
    ]);
    expect(s.items.map((i) => i.rel).sort()).toEqual(['autosave.json', 'custom-presets.json', 'index.json', 'patients/p-1.json', 'patients/p-2.json', 'patients/p-3.json', 'saved/item-1.json', 'saved/item-2.json', 'settings.json']);
    expect(s.hadIndex && s.hadPresets).toBe(true);
  });

  it('남은 옛 환자 파일(목록에 없는 것)도 이전 대상이다', () => {
    writeLegacyFixture(dataDir, { extra: (d) => fs.writeFileSync(path.join(d, 'patients', 'p-old.json'), JSON.stringify({ id: 'p-old' })) });
    expect(collectPlainSources(makeStoreEnv({ dataDir }).plain).items.map((i) => i.rel)).toContain('patients/p-old.json');
  });
});

describe('첫 실행 이전', () => {
  it('원본 글자 그대로 암호화본에 옮기고, 대조가 끝난 원본만 보관하고, 포인터 done · 이력 · 두 표식', () => {
    writeLegacyFixture(dataDir);
    const before = tree(dataDir);
    const env = makeStoreEnv({ dataDir });
    const r = boot(env);
    expect(r).toMatchObject({ status: 'open', action: 'migrate' });
    const p = env.state.readPointer().pointer;
    expect(p).toMatchObject({ mode: 'encrypted', phase: 'done', everEncrypted: true, gen: 1, runId: 'run-A', fileStoreInitialized: true, presetsInitialized: true });
    const dec = decryptGen(env, 1);
    for (const [rel, text] of Object.entries(before)) {
      const key = rel.replace(/\.json$/, '').replace('custom-presets', 'presets');
      expect(dec[key], rel).toBe(text); // 바이트(글자) 대조
      expect(fs.readFileSync(path.join(dataDir, 'plain-archive', 'run-A', ...rel.split('/')), 'utf8')).toBe(text);
    }
    expect(legacyRels()).toEqual([]);
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1', 'ACTIVE'))).toBe(true);
    const meta = env.state.readMeta().meta;
    expect(meta).toMatchObject({ backupPromptPending: true, unresolved: [] });
    expect(Object.keys(meta.verified)).toHaveLength(9);
    expect(meta.durability['gen-1:saved/item-1']).toMatchObject({ confirmed: false });
    expect(r.facade.loadItems().map((i) => i.id)).toEqual(['item-2', 'item-1']);
  });

  it('평문이 없으면 빈 암호화 저장소를 만든다(키 확인 파일·gen-1·포인터)', () => {
    const env = makeStoreEnv({ dataDir });
    const r = boot(env);
    expect(r.facade.mode).toBe('encrypted');
    expect(env.state.readPointer().pointer).toMatchObject({ everEncrypted: true, gen: 1, fileStoreInitialized: false, presetsInitialized: false });
    expect(fs.existsSync(path.join(dataDir, 'secure', 'keycheck.enc'))).toBe(true);
  });

  it('열쇠가 디스크에 없으면 아무것도 쓰지 않고 await_key — 상한을 넘기면 이번 실행은 평문(암호화 파일 0개)', () => {
    writeLegacyFixture(dataDir);
    const before = tree(dataDir);
    const env = makeStoreEnv({ dataDir });
    expect(boot(env, { localStateKeyOnDisk: () => false })).toEqual({ status: 'await_key' });
    expect(tree(dataDir)).toEqual(before);
    const r = boot(env, { forcePlainThisRun: true });
    expect(r).toMatchObject({ action: 'plain_this_run' });
    expect(r.facade.loadItems()).toHaveLength(2);
    expect(Object.keys(tree(dataDir)).filter((n) => n.startsWith('secure/') || n.startsWith('store-'))).toEqual([]);
    expect(boot(env).facade.mode).toBe('encrypted'); // 다음 시작에 이전한다
  });

  it('정본 전환 직전에 열쇠가 디스크에서 사라지면 전환하지 않는다(gen-1을 치우고 평문)', () => {
    writeLegacyFixture(dataDir);
    const env = makeStoreEnv({ dataDir });
    let n = 0;
    const r = boot(env, { localStateKeyOnDisk: () => (n++ === 0) });
    expect(r).toMatchObject({ action: 'plain_this_run' });
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1'))).toBe(false);
    expect(env.state.readPointer().pointer.everEncrypted).toBe(false);
  });

  it('처음부터 암호화를 못 쓰면 평문 유지(포인터 mode plain) — 쓸 수 있게 되면 그 시작에 이전', () => {
    writeLegacyFixture(dataDir);
    const env = makeStoreEnv({ dataDir });
    const r = boot(env, { cryptoRoundTrip: () => false });
    expect(r).toMatchObject({ action: 'plain' });
    expect(env.state.readPointer().pointer).toMatchObject({ mode: 'plain', everEncrypted: false });
    r.facade.saveItem({ id: 'item-3', savedAt: 'x' });
    expect(boot(env).facade.mode).toBe('encrypted');
    expect(decryptGen(env, 1)['saved/item-3']).toBeTruthy();
  });

  it('미해결 원본은 그 자리에 두고(옮기지도 지우지도 않는다) 나머지로 이전을 끝낸다', () => {
    writeLegacyFixture(dataDir, { extra: (d) => fs.writeFileSync(path.join(d, 'saved', 'item-9.json'), '{ broken') });
    const env = makeStoreEnv({ dataDir });
    const r = boot(env);
    expect(legacyRels()).toEqual(['saved/item-9.json']);
    expect(r.facade.status().unresolved).toEqual([expect.objectContaining({ kind: 'saved', id: 'item-9', reason: 'source_unreadable' })]);
    expect(env.state.readPointer().pointer.phase).toBe('done');
  });

  it('만들다 만 gen-1이 원본과 하나라도 다르면 손대지 않고 locked(store_ambiguous)', () => {
    writeLegacyFixture(dataDir);
    const env = makeStoreEnv({ dataDir });
    env.state.writePointer({ ...env.state.readPointer().pointer ?? {}, ...require('../main/fs/storeState.js').defaultPointer({ mode: 'encrypted', phase: 'migrating' }) });
    env.openGen(1).writeText('saved', 'item-1', JSON.stringify({ id: 'item-1', changed: true }));
    const r = boot(env);
    expect(r).toMatchObject({ action: 'locked' });
    expect(r.facade.status().lockedReason).toBe('store_ambiguous');
    expect(() => r.facade.loadItems()).toThrow('STORE_BLOCKED:locked');
  });

  it('3 이전의 실패(쓰기 오류)는 이 실행의 gen-1을 지우고 평문으로 — 지우지 못하면 locked(migration_failed)', () => {
    writeLegacyFixture(dataDir);
    const ff = createFaultFs({ rootDir: dataDir, fault: { kind: 'failWhere', match: (op, p) => op === 'openSync' && /secure\/gen-1\/saved\/item-2/.test(p ?? ''), code: 'ENOSPC' } });
    const env = makeStoreEnv({ dataDir, fs: ff.fs });
    expect(boot(env)).toMatchObject({ action: 'plain_this_run', detail: { error: 'ENOSPC' } });
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1'))).toBe(false);
    expect(legacyRels()).toHaveLength(9);

    const ff2 = createFaultFs({ rootDir: dataDir, fault: { kind: 'failWhere', match: (op, p) => (op === 'openSync' && /secure\/gen-1\/saved\/item-2/.test(p ?? '')) || (op === 'rmSync' && /secure\/gen-1$/.test(p ?? '')), code: 'EPERM' } });
    const r2 = boot(makeStoreEnv({ dataDir, fs: ff2.fs }));
    expect(r2).toMatchObject({ action: 'locked' });
    expect(r2.facade.status().lockedReason).toBe('migration_failed');
  });

  it('복사한 암호화본을 되읽은 글자가 원본과 다르면 정본으로 전환하지 않는다(gen-1을 치우고 평문)', () => {
    writeLegacyFixture(dataDir);
    const env = makeStoreEnv({ dataDir });
    const realOpen = env.openGen;
    env.openGen = (n) => {
      const g = realOpen(n);
      return { ...g, read: (kind, id) => { const r = g.read(kind, id); return kind === 'saved' && id === 'item-2' && r.state === 'ok' ? { ...r, text: r.text + ' ' } : r; } };
    };
    expect(boot(env)).toMatchObject({ action: 'plain_this_run', detail: { error: 'VERIFY' } });
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1'))).toBe(false);
    expect(legacyRels()).toHaveLength(9);
  });

  it('정합 검사: 전환 뒤 옛 경로의 평문 — 대조된 원본은 보관, 새로 생긴 평문은 그 자리에 두고 미해결(stray_plain)', () => {
    writeLegacyFixture(dataDir);
    const env = makeStoreEnv({ dataDir });
    boot(env);
    // 옛 설치본이 다시 쓴 것 흉내: 같은 이름의 다른 내용 + 새 항목
    fs.writeFileSync(path.join(dataDir, 'saved', 'item-1.json'), JSON.stringify({ id: 'item-1', newer: true }));
    fs.writeFileSync(path.join(dataDir, 'saved', 'item-7.json'), JSON.stringify({ id: 'item-7' }));
    const r = boot(env, { startId: 'run-B' });
    expect(r.facade.status().unresolved.map((u) => [u.kind, u.id, u.reason])).toEqual([['saved', 'item-1', 'stray_plain'], ['saved', 'item-7', 'stray_plain']]);
    expect(legacyRels()).toEqual(['saved/item-1.json', 'saved/item-7.json']);
    expect(() => r.facade.saveItem({ id: 'item-1' })).toThrow('STORE_BLOCKED:unresolved');
  });

  it('다시 읽기가 암호화본을 쓴 뒤 기록 전에 끊겨도, 같은 사본이면 다음 시작에 확정한다(충돌로 굳지 않는다)', () => {
    writeLegacyFixture(dataDir, { extra: (d) => fs.writeFileSync(path.join(d, 'saved', 'item-9.json'), '{ broken') });
    const env = makeStoreEnv({ dataDir });
    boot(env);
    fs.writeFileSync(path.join(dataDir, 'saved', 'item-9.json'), JSON.stringify({ id: 'item-9' }, null, 2)); // 고쳐짐
    env.openGen(1).writeText('saved', 'item-9', JSON.stringify({ id: 'item-9' }, null, 2)); // 앞선 다시 읽기가 쓰고 끊김
    const r = boot(env, { startId: 'run-B' });
    expect(r.facade.status().unresolved).toEqual([]);
    expect(legacyRels()).toEqual([]);
  });

  // ── 계획 세션 확인(R1 · R2 · R4) ──
  it('새 이전 시도는 앞선 시도가 남긴 대조 해시를 물려받지 않는다 — 그때만 읽지 못한 원본은 다음 시작에 다시 읽어 들인다', () => {
    writeLegacyFixture(dataDir);
    // 시도 1: 첫 확인 때는 열쇠가 디스크에 있고, 정본 전환 직전 확인에서는 없다 → 평문으로(대조 해시는 메타에 남는다)
    let calls = 0;
    const r1 = boot(makeStoreEnv({ dataDir }), { localStateKeyOnDisk: () => (calls += 1) <= 1 });
    expect(r1.action).toBe('plain_this_run');
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1'))).toBe(false);
    // 시도 2: item-1을 이번에만 읽지 못한다
    const ff = createFaultFs({ rootDir: dataDir, fault: { kind: 'failWhere', match: (op, p) => op === 'readFileSync' && p === 'saved/item-1.json', code: 'EIO' } });
    const r2 = boot(makeStoreEnv({ dataDir, fs: ff.fs }), { startId: 'run-B' });
    expect(r2.facade.mode).toBe('encrypted');
    expect(r2.facade.meta.verified['saved/item-1']).toBeUndefined();
    // 시도 3: 다시 읽힌다 → 다시 읽어 들이고 보관한다
    const r3 = boot(makeStoreEnv({ dataDir }), { startId: 'run-C' });
    expect(r3.facade.loadItems().map((i) => i.id).sort()).toEqual(['item-1', 'item-2']);
    expect(r3.facade.status().unresolved).toEqual([]);
  });

  it('보관 직전에 대응하는 암호화본이 있고 글자가 같은지 본다 — 없으면 옮기지 않고 미해결', () => {
    writeLegacyFixture(dataDir);
    const env = makeStoreEnv({ dataDir });
    boot(env);
    // 대조 해시는 있는데 암호화본이 없는 원본(보관되지 않은 것처럼 되돌리고 암호화본을 없앤다)
    const m = env.archive.readManifest().manifest;
    const key = Object.keys(m.items).find((k) => k.endsWith('/saved/item-1.json'));
    fs.renameSync(path.join(dataDir, ...key.split('/')), path.join(dataDir, 'saved', 'item-1.json'));
    delete m.items[key];
    env.archive.writeManifest(m);
    fs.unlinkSync(env.openGen(1).pathOf('saved', 'item-1'));
    const r = boot(makeStoreEnv({ dataDir }), { startId: 'run-B' });
    expect(fs.existsSync(path.join(dataDir, 'saved', 'item-1.json'))).toBe(true);
    expect(r.facade.status().unresolved).toEqual([expect.objectContaining({ kind: 'saved', id: 'item-1', reason: 'stray_plain' })]);
  });

  it('만들다 만 gen-1(정본 전환 전)이 남아 있으면 이번 실행을 평문으로 열지 않는다', () => {
    writeLegacyFixture(dataDir);
    const env = makeStoreEnv({ dataDir });
    env.state.writePointer(defaultPointer({ mode: 'encrypted', phase: 'migrating' }));
    env.openGen(1).writeText('saved', 'item-1', fs.readFileSync(path.join(dataDir, 'saved', 'item-1.json'), 'utf8'));
    // 열쇠가 아직 디스크에 없어 잠근다 — 사유를 갈라 화면이 "잠시 뒤 다시 시작하면 이어집니다"로 안내한다(P3-24a)
    expect(boot(env, { forcePlainThisRun: true }).facade.status()).toMatchObject({ mode: 'locked', lockedReason: 'key_not_ready' });
    fs.rmSync(path.join(dataDir, 'secure', 'gen-1'), { recursive: true });
    fs.mkdirSync(path.join(dataDir, 'secure', 'gen-1'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'secure', 'gen-1', 'ACTIVE'), '{"gen":1}'); // .enc 없이 ACTIVE만
    expect(boot(env, { forcePlainThisRun: true }).facade.mode).toBe('locked');
  });

  it('보관 중 읽기가 아닌 입출력 오류(옮기기 실패)는 그 항목만 그 자리에 두고 미해결 — 시작은 끝나고 다음 시작에 보관한다', () => {
    writeLegacyFixture(dataDir);
    const ff = createFaultFs({ rootDir: dataDir, fault: { kind: 'failWhere', match: (op, p) => op === 'renameSync' && p === 'settings.json', code: 'EIO' } });
    const r = boot(makeStoreEnv({ dataDir, fs: ff.fs }));
    expect(r.facade.mode).toBe('encrypted');
    expect(r.facade.status().unresolved).toEqual([expect.objectContaining({ kind: 'settings', reason: 'source_unreadable', detail: 'archive:EIO' })]);
    expect(fs.existsSync(path.join(dataDir, 'settings.json'))).toBe(true);
    const r2 = boot(makeStoreEnv({ dataDir }), { startId: 'run-B' });
    expect(r2.facade.status().unresolved).toEqual([]);
    expect(legacyRels()).toEqual([]);
  });

  it('다시 읽기의 되읽기가 한 번 실패해도 다음 시작에 다시 읽어 확정한다(새로 생긴 평문으로 굳지 않는다)', () => {
    writeLegacyFixture(dataDir, { extra: (d) => fs.writeFileSync(path.join(d, 'saved', 'item-9.json'), '{ broken') });
    boot(makeStoreEnv({ dataDir }));
    fs.writeFileSync(path.join(dataDir, 'saved', 'item-9.json'), JSON.stringify({ id: 'item-9' }, null, 2)); // 고쳐짐
    let reads = 0;
    const ff = createFaultFs({ rootDir: dataDir, fault: { kind: 'failWhere', match: (op, p) => op === 'readFileSync' && p === 'secure/gen-1/saved/item-9.enc' && (reads += 1) === 2, code: 'EIO' } });
    const r1 = boot(makeStoreEnv({ dataDir, fs: ff.fs }), { startId: 'run-B' });
    expect(reads).toBeGreaterThanOrEqual(2);
    expect(r1.facade.status().unresolved.filter((u) => u.reason === 'stray_plain')).toEqual([]);
    const r2 = boot(makeStoreEnv({ dataDir }), { startId: 'run-C' });
    expect(r2.facade.status().unresolved).toEqual([]);
    expect(legacyRels()).toEqual([]);
    // 같은 사본으로 확정할 때도 그 항목의 재부팅 기록을 만든다(보관본 삭제의 근거가 될 수 있게)
    expect(r2.facade.meta.durability['gen-1:saved/item-9']).toMatchObject({ confirmed: false });
  });

  it('이번 실행 평문(열쇠 대기 상한)도 시작 판정을 거친다 — 포인터가 없거나 읽지 못해도 암호화 세대가 있으면 평문으로 열지 않는다', () => {
    writeLegacyFixture(dataDir);
    const env = makeStoreEnv({ dataDir });
    boot(env); // 이전 완료(암호화 정본)
    fs.unlinkSync(env.state.paths.pointer);
    expect(boot(env, { forcePlainThisRun: true }).facade.status()).toMatchObject({ mode: 'locked', lockedReason: 'key_not_ready' });
    fs.writeFileSync(env.state.paths.pointer, '{ broken');
    expect(boot(env, { forcePlainThisRun: true }).facade.status()).toMatchObject({ mode: 'locked', lockedReason: 'state_unreadable' });
  });

  it('정본 전환 뒤 보관 전에 끊기고 남은 원본을 지금 읽지 못해도 시작은 끝난다 — 그 원본은 그 자리에 두고 미해결', () => {
    writeLegacyFixture(dataDir);
    const env = makeStoreEnv({ dataDir });
    boot(env);
    // 보관되지 않은 것처럼: 보관한 settings.json을 옛 자리로 되돌리고 보관 목록에서 뺀다
    const m = env.archive.readManifest().manifest;
    const key = Object.keys(m.items).find((k) => k.endsWith('/settings.json'));
    fs.renameSync(path.join(dataDir, ...key.split('/')), path.join(dataDir, 'settings.json'));
    delete m.items[key];
    env.archive.writeManifest(m);
    const ff = createFaultFs({ rootDir: dataDir, fault: { kind: 'failWhere', match: (op, p) => op === 'readFileSync' && p === 'settings.json', code: 'EACCES' } });
    const r = boot(makeStoreEnv({ dataDir, fs: ff.fs }), { startId: 'run-B' });
    expect(r.facade.mode).toBe('encrypted');
    expect(r.facade.status().unresolved).toEqual([expect.objectContaining({ kind: 'settings', reason: 'source_unreadable' })]);
    expect(fs.existsSync(path.join(dataDir, 'settings.json'))).toBe(true);
    const r2 = boot(makeStoreEnv({ dataDir }), { startId: 'run-C' }); // 다시 읽히면 보관하고 미해결을 내린다
    expect(r2.facade.status().unresolved).toEqual([]);
    expect(legacyRels()).toEqual([]);
  });

  it('다시 읽기 때 암호화본을 한 번 읽지 못해도 다음 시작에 다시 본다(새로 생긴 평문으로 굳지 않는다)', () => {
    writeLegacyFixture(dataDir, { extra: (d) => fs.writeFileSync(path.join(d, 'saved', 'item-9.json'), '{ broken') });
    boot(makeStoreEnv({ dataDir }));
    fs.writeFileSync(path.join(dataDir, 'saved', 'item-9.json'), JSON.stringify({ id: 'item-9' }, null, 2));
    let reads = 0;
    const ff = createFaultFs({ rootDir: dataDir, fault: { kind: 'failWhere', match: (op, p) => op === 'readFileSync' && p === 'secure/gen-1/saved/item-9.enc' && (reads += 1) === 1, code: 'EIO' } });
    boot(makeStoreEnv({ dataDir, fs: ff.fs }), { startId: 'run-B' });
    const r2 = boot(makeStoreEnv({ dataDir }), { startId: 'run-C' });
    expect(r2.facade.status().unresolved).toEqual([]);
    expect(legacyRels()).toEqual([]);
  });

  it('평문 모드에서 끊긴 쓰기의 임시 파일: 온전하고 최종 파일이 없으면 이전 전에 마저 하고, 최종 파일이 있으면 지우지 않고 미해결', () => {
    writeLegacyFixture(dataDir, {
      extra: (d) => {
        fs.writeFileSync(path.join(d, 'saved', 'item-3.json.77-1-ab.tmp'), JSON.stringify({ id: 'item-3', name: '합성 3' }, null, 2));
        fs.writeFileSync(path.join(d, 'saved', 'item-1.json.77-2-cd.tmp'), JSON.stringify({ id: 'item-1', newer: true }, null, 2));
      },
    });
    const r = boot(makeStoreEnv({ dataDir }));
    expect(r.facade.mode).toBe('encrypted');
    expect(r.facade.loadItems().map((i) => i.id).sort()).toEqual(['item-1', 'item-2', 'item-3']);
    expect(r.facade.status().unresolved).toEqual([expect.objectContaining({ kind: 'saved', id: 'item-1', reason: 'orphan_tmp' })]);
    expect(fs.existsSync(path.join(dataDir, 'saved', 'item-1.json.77-2-cd.tmp'))).toBe(true);
  });

  it('바뀐 원본을 보관 폴더로 옮긴 직후(목록을 쓰기 전) 끊겨도 다음 시작이 stray로 되살리고 미해결로 올린다', () => {
    writeLegacyFixture(dataDir);
    const env0 = makeStoreEnv({ dataDir });
    let armed = true;
    const hooked = Object.create(fs);
    hooked.renameSync = (from, to) => {
      if (armed && String(to).includes('plain-archive') && String(from).endsWith('item-1.json')) {
        armed = false;
        fs.writeFileSync(from, JSON.stringify({ id: 'item-1', racing: true }));
        fs.renameSync(from, to);
        throw Object.assign(new Error('injected crash'), { code: 'EFAULTCRASH' }); // 옮긴 뒤 바로 꺼짐
      }
      return fs.renameSync(from, to);
    };
    try { boot({ ...env0, ...makeStoreEnv({ dataDir, fs: hooked }) }); } catch { /* 끊김 */ }
    const r = boot(makeStoreEnv({ dataDir }), { startId: 'run-B' });
    expect(r.facade.status().unresolved).toEqual([expect.objectContaining({ kind: 'saved', id: 'item-1', reason: 'stray_plain', detail: 'changed_after_move' })]);
    const manifest = JSON.parse(fs.readFileSync(path.join(dataDir, 'plain-archive', 'manifest.json'), 'utf8'));
    expect(Object.values(manifest.items).find((m) => m.srcRel === 'saved/item-1.json')).toMatchObject({ stray: true });
  });

  it('보관 목록에 stray를 쓰고 메타를 쓰기 전에 끊겨도, 다음 시작이 목록의 stray를 미해결로 올린다', () => {
    writeLegacyFixture(dataDir);
    const env = makeStoreEnv({ dataDir });
    boot(env);
    const mPath = path.join(dataDir, 'plain-archive', 'manifest.json');
    const m = JSON.parse(fs.readFileSync(mPath, 'utf8'));
    const key = Object.keys(m.items).find((k) => k.endsWith('saved/item-1.json'));
    m.items[key] = { ...m.items[key], stray: true };
    fs.writeFileSync(mPath, JSON.stringify(m));
    const r = boot(env, { startId: 'run-B' });
    expect(r.facade.status().unresolved).toEqual([expect.objectContaining({ kind: 'saved', id: 'item-1', reason: 'stray_plain' })]);
  });

  it('보관 확인과 이름 바꾸기 사이에 원본이 바뀌면(옛 설치본의 쓰기) 보관 파일을 stray로 표시하고 삭제 대상에서 뺀다', () => {
    writeLegacyFixture(dataDir);
    let tampered = false;
    const hooked = Object.create(fs);
    hooked.renameSync = (from, to) => {
      if (!tampered && String(to).includes('plain-archive') && String(from).endsWith('item-1.json')) {
        tampered = true;
        fs.writeFileSync(from, JSON.stringify({ id: 'item-1', racing: true }));
      }
      return fs.renameSync(from, to);
    };
    const env = makeStoreEnv({ dataDir, fs: hooked });
    const r = boot(env);
    const manifest = JSON.parse(fs.readFileSync(path.join(dataDir, 'plain-archive', 'manifest.json'), 'utf8'));
    expect(manifest.items['plain-archive/run-A/saved/item-1.json']).toMatchObject({ stray: true });
    expect(r.facade.status().unresolved.map((u) => [u.kind, u.id, u.reason, u.detail])).toEqual([['saved', 'item-1', 'stray_plain', 'changed_after_move']]);
  });
});

describe('저장소 잠금(4절 0단계)', () => {
  const { acquireStoreLock } = require('../main/fs/plainMigration.js');
  const { createAtomicFile } = require('../main/fs/atomicFile.js');
  it('죽은 잠금을 두 프로세스가 같은 내용으로 봐도 하나만 넘겨받는다', () => {
    const atomic = createAtomicFile();
    const lockPath = path.join(dataDir, 'store.lock');
    fs.writeFileSync(lockPath, '999:dead');
    const alive = new Set([100, 200]);
    const a = acquireStoreLock({ atomic, fs, lockPath, pid: 100, isPidAlive: (p) => alive.has(p) });
    expect(a.acquired).toBe(true);
    // B는 A가 넘겨받기 전의 내용(죽은 잠금)을 읽었다
    let first = true;
    const fsB = Object.create(fs);
    fsB.readFileSync = (p, enc) => { if (p === lockPath && first) { first = false; return '999:dead'; } return fs.readFileSync(p, enc); };
    const b = acquireStoreLock({ atomic, fs: fsB, lockPath, pid: 200, isPidAlive: (p) => alive.has(p) });
    expect(b.acquired).toBe(false);
    expect(fs.readFileSync(lockPath, 'utf8').startsWith('100:')).toBe(true);
    expect(fs.readdirSync(dataDir).filter((n) => n.includes('reclaim'))).toEqual([]);
  });
  it('넘겨받는 중인(표식의 pid가 살아 있는) 잠금은 양보하고, 표식의 pid가 죽었으면 다음 세대 표식으로 넘겨받는다', () => {
    const atomic = createAtomicFile();
    const lockPath = path.join(dataDir, 'store.lock');
    fs.writeFileSync(lockPath, '999:dead');
    const hash = require('crypto').createHash('sha256').update('999:dead').digest('hex').slice(0, 16);
    fs.writeFileSync(`${lockPath}.reclaim-${hash}-0`, '300');
    expect(acquireStoreLock({ atomic, fs, lockPath, pid: 100, isPidAlive: (p) => p === 300 }).acquired).toBe(false);
    expect(acquireStoreLock({ atomic, fs, lockPath, pid: 100, isPidAlive: () => false }).acquired).toBe(true);
  });
  it('만드는 중인 빈 잠금(내용을 아직 쓰지 않음)은 충분히 오래되기 전에는 넘겨받지 않는다', () => {
    const atomic = createAtomicFile();
    const lockPath = path.join(dataDir, 'store.lock');
    fs.writeFileSync(lockPath, '');
    const t = fs.statSync(lockPath).mtimeMs;
    expect(acquireStoreLock({ atomic, fs, lockPath, pid: 100, isPidAlive: () => false, now: () => t + 1000 }).acquired).toBe(false);
    expect(fs.readFileSync(lockPath, 'utf8')).toBe('');
    expect(acquireStoreLock({ atomic, fs, lockPath, pid: 100, isPidAlive: () => false, now: () => t + 60_000 }).acquired).toBe(true);
  });

  it('주인을 아직 쓰지 않은 표식(만드는 중)은 충분히 오래되기 전에는 끝난 것으로 보지 않는다', () => {
    const atomic = createAtomicFile();
    const lockPath = path.join(dataDir, 'store.lock');
    fs.writeFileSync(lockPath, '999:dead');
    const hash = require('crypto').createHash('sha256').update('999:dead').digest('hex').slice(0, 16);
    fs.writeFileSync(`${lockPath}.reclaim-${hash}-0`, '');
    const t = fs.statSync(`${lockPath}.reclaim-${hash}-0`).mtimeMs;
    expect(acquireStoreLock({ atomic, fs, lockPath, pid: 100, isPidAlive: () => false, now: () => t + 1000 }).acquired).toBe(false);
    expect(acquireStoreLock({ atomic, fs, lockPath, pid: 100, isPidAlive: () => false, now: () => t + 60_000 }).acquired).toBe(true);
  });

  // 전수 점검(4회차 전): 잠금의 다섯 상태(없음 · 빈 것 · 죽은 pid · 같은 pid · 읽지 못함) 가운데 앞의 시험이 다루지 않은 것
  it('없는 잠금은 만들고 풀면 지운다 · 같은 pid의 남은 잠금은 넘겨받는다 · 살아 있는 다른 pid는 기다린다', () => {
    const atomic = createAtomicFile();
    const lockPath = path.join(dataDir, 'store.lock');
    const a = acquireStoreLock({ atomic, fs, lockPath, pid: 100, isPidAlive: () => true });
    expect(a.acquired).toBe(true);
    a.release();
    expect(fs.existsSync(lockPath)).toBe(false);
    fs.writeFileSync(lockPath, '100:earlier'); // 같은 pid를 다시 받은 새 프로세스(앞선 프로세스는 끝났다)
    expect(acquireStoreLock({ atomic, fs, lockPath, pid: 100, isPidAlive: () => true }).acquired).toBe(true);
    fs.writeFileSync(lockPath, '200:live');
    expect(acquireStoreLock({ atomic, fs, lockPath, pid: 100, isPidAlive: (p) => p === 200 }).acquired).toBe(false);
    expect(fs.readFileSync(lockPath, 'utf8')).toBe('200:live');
  });

  it('넘겨받기가 여러 번 끊겨 주인 없는 표식이 쌓여도 다음 시작은 넘겨받고, 넘겨받은 뒤 그 표식들을 치운다', () => {
    const atomic = createAtomicFile();
    const lockPath = path.join(dataDir, 'store.lock');
    fs.writeFileSync(lockPath, '999:dead');
    const hash = require('crypto').createHash('sha256').update('999:dead').digest('hex').slice(0, 16);
    for (let g = 0; g < 5; g += 1) fs.writeFileSync(`${lockPath}.reclaim-${hash}-${g}`, String(300 + g)); // 모두 끝난 프로세스
    expect(acquireStoreLock({ atomic, fs, lockPath, pid: 100, isPidAlive: () => false }).acquired).toBe(true);
    expect(fs.readFileSync(lockPath, 'utf8').startsWith('100:')).toBe(true);
    expect(fs.readdirSync(dataDir).filter((n) => n.includes('reclaim'))).toEqual([]);
  });

  it('읽지 못하는 잠금(잠금 자리가 폴더 · 읽기 오류)은 넘겨받지 않고 바쁨으로 본다', () => {
    const atomic = createAtomicFile();
    const lockPath = path.join(dataDir, 'store.lock');
    fs.mkdirSync(lockPath);
    expect(acquireStoreLock({ atomic, fs, lockPath, pid: 100, isPidAlive: () => false }).acquired).toBe(false);
    expect(fs.statSync(lockPath).isDirectory()).toBe(true);
    fs.rmdirSync(lockPath);
    fs.writeFileSync(lockPath, '999:dead');
    const fsE = Object.create(fs);
    fsE.readFileSync = (p, enc) => { if (p === lockPath) throw Object.assign(new Error('EIO'), { code: 'EIO' }); return fs.readFileSync(p, enc); };
    expect(acquireStoreLock({ atomic, fs: fsE, lockPath, pid: 100, isPidAlive: () => false }).acquired).toBe(false);
    expect(fs.readFileSync(lockPath, 'utf8')).toBe('999:dead');
  });

  it('잠금을 잡지 못한 시작은 store_busy로 잠그고 아무 파일도 바꾸지 않는다', () => {
    writeLegacyFixture(dataDir);
    fs.writeFileSync(path.join(dataDir, 'store.lock'), '777:live');
    const before = tree(dataDir);
    const env = makeStoreEnv({ dataDir });
    const r = openStandaloneStore({
      atomic: env.atomic, fs: env.fs, state: env.state, plain: env.plain, openGen: env.openGen, archive: env.archive,
      encryptString: env.ss.encryptString, decryptString: env.ss.decryptString, cryptoRoundTrip: () => true, localStateKeyOnDisk: () => true,
      isPidAlive: (p) => p === 777, pid: 4242, startId: 'busy', now: env.now, uptimeMs: env.uptimeMs, hrMs: env.hrMs,
    });
    expect(r.facade.status()).toMatchObject({ mode: 'locked', lockedReason: 'store_busy' });
    expect(tree(dataDir)).toEqual(before);
  });
});

// ── 전수 실패 주입(검증 절) ─────────────────────────────────────────────────
// 실패 없이 돌린 시작의 fs 호출 수 T. N = 1..T마다 "N번째부터 종료"·"N번째만 오류"를 넣어 시작한 뒤, 실패 없이 다시 시작해 단언한다.
describe('전수 실패 주입 — 첫 실행 이전과 보관', () => {
  it('어느 지점에서 끊겨도 잃지 않고, 다시 시작하면 중단 없는 실행과 같은 끝 상태가 된다', async () => {
    writeLegacyFixture(dataDir, { patients: 2, items: 1 });
    const original = tree(dataDir);
    const expectedEnd = (() => {
      const counter = createFaultFs({ rootDir: dataDir });
      boot(makeStoreEnv({ dataDir, fs: counter.fs }));
      const end = tree(dataDir);
      return { total: counter.count(), end };
    })();
    // JSON 상태 파일은 키를 정렬해 비교한다(나중에 다시 읽어 들인 항목은 목록 뒤에 붙는다 — 내용은 같다)
    const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
    const strip = (t) => Object.fromEntries(Object.entries(t)
      .filter(([k]) => k !== 'secure/keycheck.enc' && !k.startsWith('stale-tmp/'))
      .map(([k, v]) => [k, k === 'store-meta.json' || k === 'plain-archive/manifest.json' ? JSON.stringify(sortKeys(JSON.parse(v))) : v]));
    const reset = () => {
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.mkdirSync(dataDir);
      for (const [rel, text] of Object.entries(original)) {
        const p = path.join(dataDir, ...rel.split('/'));
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, text);
      }
    };
    expect(expectedEnd.total).toBeGreaterThan(50);

    for (const fault of enumerateFaults(expectedEnd.total)) {
      await yieldToWorker(); // 긴 동기 반복 사이에 작업자의 통신을 들여보낸다(시간 초과 방지)
      reset();
      const ff = createFaultFs({ rootDir: dataDir, fault });
      try { boot(makeStoreEnv({ dataDir, fs: ff.fs })); } catch { /* 종료 흉내 — 프로세스가 끝났다 */ }
      const label = JSON.stringify(fault);

      // ① 끊긴 직후: 모든 원본이 원래 자리나 보관 폴더에 있거나, 정본인 암호화본이 같은 글자로 풀린다
      const env = makeStoreEnv({ dataDir });
      const after = tree(dataDir);
      const ptr = env.state.readPointer();
      const committed = ptr.state === 'ok' && ptr.pointer.everEncrypted;
      const dec = committed ? decryptGen(env, ptr.pointer.gen) : {};
      for (const [rel, text] of Object.entries(original)) {
        const inPlace = after[rel] === text;
        const archived = Object.entries(after).some(([k, v]) => k.startsWith('plain-archive/') && k.endsWith(`/${rel}`) && v === text);
        const key = rel.replace(/\.json$/, '').replace('custom-presets', 'presets');
        const enc = committed && dec[key] === text;
        expect(inPlace || archived || enc, `${label} ${rel}`).toBe(true);
      }
      // ④ 두 상태 파일이 해석된다(있으면)
      expect(['ok', 'absent']).toContain(ptr.state);
      // 다시 시작(실패 없이) — "N번째만 오류"로 이번 실행이 평문이었다면 다음 시작이 이전한다
      let r = boot(env, { startId: 'run-A' });
      if (r.action === 'plain_this_run') r = boot(env, { startId: 'run-A' });
      expect(r.status, label).toBe('open');
      expect(r.facade.mode, label).toBe('encrypted');
      expect(env.state.readMeta().rebuilt, label).toBe(false);
      // ⑤ 포인터가 가리키는 세대가 온전하다
      const v = env.openGen(env.state.readPointer().pointer.gen).verifyAll();
      expect(v.items.every((i) => i.state === 'ok'), label).toBe(true);
      // ② 끝 상태가 중단 없는 실행과 같다 · ③ 임시 파일이 없다
      const end = tree(dataDir);
      expect(Object.keys(end).filter((k) => k.endsWith('.tmp')), label).toEqual([]);
      expect(strip(end), label).toEqual(strip(expectedEnd.end));
    }
  }, 240_000);
});
