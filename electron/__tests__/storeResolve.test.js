// 미해결 항목의 푸는 동작(REFACTORING_ROADMAP Phase 3 P3-24c-2 — 구간 B 계획 5절 표: 다시 읽기 · 들이기 · 복구본으로 들이기 ·
// 확인하고 버리기). 원칙: 지우지 않는다(discarded\ · strays\로 옮김) · 있는 것을 바꾸지 않는다 · 평문 설정의 키 칸은 지우고 옮긴다.
// 픽스처는 지어낸 값이다.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { openStandaloneStore } = require('../main/fs/storeFacade.js');
const { actionsFor, stripApiKeys, redactSettingsText } = require('../main/fs/storeResolve.js');
const { makeStoreEnv, writeLegacyFixture, ageLeftoverLocks } = require('../../scripts/lib/storeFixture.cjs');

let tmp;
let dataDir;
let clk;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-resolve-'));
  dataDir = path.join(tmp, 'wr-eval-data');
  fs.mkdirSync(dataDir);
  clk = { t: Date.UTC(2026, 11, 4, 9, 0, 0), up: 50_000_000 };
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

const env0 = () => makeStoreEnv({ dataDir, clock: { now: () => clk.t, uptimeMs: () => clk.up } });
function boot(env, o = {}) {
  ageLeftoverLocks(dataDir);
  clk.t += 1000;
  return openStandaloneStore({
    atomic: env.atomic, fs: env.fs, state: env.state, plain: env.plain, openGen: env.openGen, archive: env.archive,
    encryptString: env.ss.encryptString, decryptString: env.ss.decryptString,
    cryptoRoundTrip: o.cryptoRoundTrip ?? (() => true), localStateKeyOnDisk: () => true,
    isPidAlive: () => false, pid: 4242, startId: o.startId ?? 'run-A', now: env.now, uptimeMs: env.uptimeMs, hrMs: env.hrMs,
  }).facade;
}
const req = (u, action, extra = {}) => ({ action, kind: u.kind, id: u.id ?? null, reason: u.reason, detail: u.detail ?? null, ...extra });
const only = (f, pred) => { const l = f.status().unresolved.filter(pred); expect(l).toHaveLength(1); return l[0]; };
const item = (id, extra = {}) => ({ id, name: `합성 ${id}`, savedAt: '2026-12-01T00:00:00.000Z', patients: [], ...extra });
const patient = (id) => ({ id, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z', data: { shared: { name: `합성 ${id}` }, modules: {}, activeModules: [] } });
const filesUnder = (rel) => {
  const out = [];
  const root = path.join(dataDir, rel);
  const walk = (d) => { for (const n of fs.readdirSync(d)) { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) walk(p); else out.push(path.relative(root, p).split(path.sep).join('/')); } };
  if (fs.existsSync(root)) walk(root);
  return out;
};
/** 이전한 암호화 정본(옛 평문은 보관됨) */
function migrated(o = { patients: 2, items: 1 }) {
  writeLegacyFixture(dataDir, o);
  const env = env0();
  const f = boot(env);
  expect(f.mode).toBe('encrypted');
  return { env, f };
}

describe('푸는 동작 표(상태 값 unresolved[].actions)', () => {
  it('사유·detail로만 정한다', () => {
    const a = (u) => actionsFor({ id: null, ...u });
    expect(a({ kind: 'saved', id: 'x', reason: 'enc_unreadable', detail: 'decrypt' })).toEqual(['reread', 'discard']);
    expect(a({ kind: 'saved', reason: 'enc_unreadable', detail: 'list:EIO' })).toEqual(['reread']);
    expect(a({ kind: 'store', reason: 'source_unreadable' })).toEqual(['reread']);
    expect(a({ kind: 'patients', id: 'p', reason: 'source_unreadable', detail: 'reread_pending' })).toEqual(['reread']);
    expect(a({ kind: 'saved', id: 'x', reason: 'source_unreadable', detail: 'archive:EIO' })).toEqual(['reread']);
    expect(a({ kind: 'saved', id: 'x', reason: 'stray_plain' })).toEqual(['import', 'import_as_copy', 'discard']);
    expect(a({ kind: 'autosave', reason: 'stray_plain' })).toEqual(['import', 'import_as_copy', 'discard']);
    expect(a({ kind: 'patients', id: 'p', reason: 'stray_plain' })).toEqual(['import', 'discard']);
    expect(a({ kind: 'saved', reason: 'bad_name', detail: 'x y.json' })).toEqual(['import_as_copy', 'discard']);
    expect(a({ kind: 'patients', id: 'p', reason: 'id_mismatch' })).toEqual(['discard']);
    expect(a({ kind: 'saved', id: 'x', reason: 'restore_conflict', detail: 'b' })).toEqual(['import_as_copy', 'discard']);
    for (const reason of ['orphan_tmp', 'listed_missing', 'bad_id']) expect(a({ kind: 'index', reason })).toEqual(['discard']);
    for (const reason of ['legacy_pending', 'legacy_conflict']) expect(a({ kind: 'legacy', reason })).toEqual(['import_as_copy', 'discard']);
    expect(a({ kind: 'saved', reason: 'something_new' })).toEqual([]);
  });

  it('상태 값의 미해결마다 actions가 붙는다', () => {
    const { f } = migrated();
    fs.writeFileSync(path.join(dataDir, 'saved', 'item-new.json'), JSON.stringify(item('item-new')));
    f.integrityCheck();
    expect(f.status().unresolved).toEqual([expect.objectContaining({ id: 'item-new', reason: 'stray_plain', actions: ['import', 'import_as_copy', 'discard'] })]);
  });

  it('평문 설정의 키 칸(이름이 apikey로 끝남)을 지운다 — 해석되지 않는 글자는 값만 비운다', () => {
    expect(stripApiKeys({ a: 1, aiSettings: { geminiApiKey: 'k1', claudeAPIKEY: 'k2', model: 'm' }, list: [{ apiKey: 'k3' }] }))
      .toEqual({ a: 1, aiSettings: { model: 'm' }, list: [{}] });
    // 해석되지 않으면(끝이 잘림 · 이스케이프된 키 이름) 지웠다고 보장할 수 없으므로 내용을 옮기지 않는다(P3-24c-2 검토)
    for (const broken of ['{ "geminiApiKey": "k1", "x": 1', '{"geminiApiKey":"FAKE_SECRET', '{"gemini\\u0041piKey":"FAKE_SECRET", ']) {
      const out = redactSettingsText(broken);
      expect(out).not.toContain('FAKE_SECRET');
      expect(out).not.toContain('k1');
      expect(JSON.parse(out)).toMatchObject({ redacted: true, reason: 'unparseable_settings', bytes: Buffer.byteLength(broken) });
    }
  });
});

describe('들이기 · 복구본으로 들이기(이전 뒤 새로 생긴 평문)', () => {
  it('들이기: 암호화본에 같은 항목이 없으면 원본 글자 그대로 쓰고 되읽어 대조한 뒤, 평문은 strays\\로', () => {
    const { env, f } = migrated();
    const text = JSON.stringify(item('item-new'), null, 2);
    fs.writeFileSync(path.join(dataDir, 'saved', 'item-new.json'), text);
    f.integrityCheck();
    const u = only(f, (x) => x.reason === 'stray_plain');
    const r = f.resolveUnresolved(req(u, 'import'));
    expect(r).toMatchObject({ ok: true, action: 'import' });
    expect(env.openGen(1).read('saved', 'item-new')).toMatchObject({ state: 'ok', text });
    expect(fs.existsSync(path.join(dataDir, 'saved', 'item-new.json'))).toBe(false);
    expect(filesUnder('plain-archive/strays').map((p) => p.split('/').slice(1).join('/'))).toEqual(['saved/item-new.json']);
    expect(f.status().unresolved).toEqual([]);
    expect(f.status().strays).toHaveLength(1);
    expect(Object.keys(f.meta.durability)).toContain('gen-1:saved/item-new'); // 재부팅 확인을 그때부터 센다
    f.integrityCheck();
    expect(f.status().unresolved).toEqual([]); // 정합 검사가 다시 올리지 않는다
  });

  it('들이기: 되읽어 대조하지 못하면 방금 쓴 사본을 치우고 거부한다(평문 원천 · 미해결 그대로)', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    let nextKey = null; // 다음 한 번의 암호화만 다른 열쇠로 → 되읽기가 풀지 못한다
    const env = makeStoreEnv({ dataDir, keyId: () => { const k = nextKey ?? 'K1'; nextKey = null; return k; }, clock: { now: () => clk.t, uptimeMs: () => clk.up } });
    const f = boot(env);
    fs.writeFileSync(path.join(dataDir, 'saved', 'item-new.json'), JSON.stringify(item('item-new')));
    f.integrityCheck();
    const u = only(f, (x) => x.id === 'item-new');
    nextKey = 'K2';
    expect(() => f.resolveUnresolved(req(u, 'import'))).toThrow('STORE_BLOCKED:verify_failed');
    expect(env.openGen(1).read('saved', 'item-new').state).toBe('absent');
    expect(fs.existsSync(path.join(dataDir, 'saved', 'item-new.json'))).toBe(true);
    expect(f.status().unresolved).toEqual([expect.objectContaining({ id: 'item-new', reason: 'stray_plain' })]);
    expect(filesUnder('plain-archive/discarded').map((p) => p.split('/').slice(1).join('/'))).toEqual(['secure/gen-1/saved/item-new.enc']);
  });

  it('들이기: 원천을 찾지 못하면(보관 목록에서 사라진 stray) 거부한다', () => {
    const { env, f } = migrated();
    const mr = env.archive.readManifest();
    const [key] = Object.keys(mr.manifest.items).filter((k) => k.endsWith('saved/item-1.json'));
    env.archive.writeManifest({ ...mr.manifest, items: { ...mr.manifest.items, [key]: { ...mr.manifest.items[key], stray: true } } });
    f.integrityCheck();
    const u = only(f, (x) => x.detail === 'changed_after_move');
    env.archive.writeManifest(mr.manifest); // 그사이 목록에서 stray 표시가 사라졌다
    expect(() => f.resolveUnresolved(req(u, 'import'))).toThrow('STORE_BLOCKED:source_missing');
  });

  it('들이기(환자): 지금 목록을 읽지 못하면 아무것도 쓰지 않고 거부한다', () => {
    const { env, f } = migrated();
    fs.writeFileSync(path.join(dataDir, 'patients', 'p-new.json'), JSON.stringify(patient('p-new')));
    f.integrityCheck();
    const u = only(f, (x) => x.id === 'p-new');
    fs.writeFileSync(env.openGen(1).pathOf('index'), '{ not an envelope');
    expect(() => f.resolveUnresolved(req(u, 'import'))).toThrow('STORE_BLOCKED:unresolved');
    expect(env.openGen(1).read('patients', 'p-new').state).toBe('absent');
    expect(fs.existsSync(path.join(dataDir, 'patients', 'p-new.json'))).toBe(true);
  });

  it('들이기(환자): 쓴 뒤 목록을 고치지 못하면 쓴 사본을 치워 되돌린다(재시도할 수 있다)', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    let failIndex = false;
    const ffs = { ...fs, renameSync: (a, b) => { if (failIndex && String(b).endsWith('index.enc')) throw Object.assign(new Error('io'), { code: 'EIO' }); return fs.renameSync(a, b); } };
    const env = makeStoreEnv({ dataDir, fs: ffs, clock: { now: () => clk.t, uptimeMs: () => clk.up } });
    const f = boot(env);
    fs.writeFileSync(path.join(dataDir, 'patients', 'p-new.json'), JSON.stringify(patient('p-new')));
    f.integrityCheck();
    const u = only(f, (x) => x.id === 'p-new');
    failIndex = true;
    expect(() => f.resolveUnresolved(req(u, 'import'))).toThrow();
    failIndex = false;
    expect(env.openGen(1).read('patients', 'p-new').state).toBe('absent');
    expect(fs.existsSync(path.join(dataDir, 'patients', 'p-new.json'))).toBe(true);
    expect(Object.keys(f.meta.durability)).not.toContain('gen-1:patients/p-new');
    expect(f.resolveUnresolved(req(u, 'import'))).toMatchObject({ ok: true }); // 다시 하면 된다
    expect(f.loadAllPatients().map((p) => p.id)).toContain('p-new');
  });

  it('들이기: 환자면 지금 목록에 더한다', () => {
    const { f } = migrated();
    fs.writeFileSync(path.join(dataDir, 'patients', 'p-new.json'), JSON.stringify(patient('p-new')));
    f.integrityCheck();
    f.resolveUnresolved(req(only(f, (x) => x.id === 'p-new'), 'import'));
    expect(f.loadAllPatients().map((p) => p.id)).toContain('p-new');
  });

  it('들이기는 암호화본에 같은 항목이 있으면 거부하고, 복구본으로 들이기는 새 id로 더하며 있는 것을 바꾸지 않는다', () => {
    const { env, f } = migrated();
    const before = env.openGen(1).read('saved', 'item-1').text;
    fs.writeFileSync(path.join(dataDir, 'saved', 'item-1.json'), JSON.stringify(item('item-1', { name: '바뀐 이름' })));
    f.integrityCheck();
    const u = only(f, (x) => x.id === 'item-1' && x.reason === 'stray_plain');
    expect(() => f.resolveUnresolved(req(u, 'import'))).toThrow('STORE_BLOCKED:target_exists');
    const r = f.resolveUnresolved(req(u, 'import_as_copy'));
    expect(r.added).toHaveLength(1);
    const [newId] = r.added;
    expect(newId).toMatch(/^recovered-\d+-[0-9a-f]+$/);
    expect(env.openGen(1).read('saved', 'item-1').text).toBe(before);
    expect(env.openGen(1).read('saved', newId).value).toMatchObject({ id: newId, name: '바뀐 이름 (복구 2026-12-04)' });
    expect(f.status().unresolved).toEqual([]);
  });

  it('복구본으로 들이기: 평문 자동저장은 그 환자들을 묶은 새 저장 항목으로', () => {
    const { env, f } = migrated();
    fs.writeFileSync(path.join(dataDir, 'autosave.json'), JSON.stringify({ patients: [patient('p-9')], savedAt: '2026-12-01T00:00:00.000Z' }));
    f.integrityCheck();
    const r = f.resolveUnresolved(req(only(f, (x) => x.kind === 'autosave'), 'import_as_copy'));
    expect(env.openGen(1).read('saved', r.added[0]).value).toMatchObject({ name: '자동저장 (복구 2026-12-04)', count: 1, patients: [{ id: 'p-9' }] });
  });
});

describe('확인하고 버리기', () => {
  it('평문 설정은 키 칸을 지운 사본을 discarded\\에 두고 원본을 없앤다', () => {
    const { f } = migrated();
    fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ theme: 'dark', aiSettings: { geminiApiKey: 'not-a-real-key', model: 'm' } }));
    f.integrityCheck();
    const r = f.resolveUnresolved(req(only(f, (x) => x.kind === 'settings'), 'discard'));
    expect(r.movedTo).toMatch(/^plain-archive[\\/]discarded[\\/]/);
    const saved = fs.readFileSync(path.join(dataDir, r.movedTo), 'utf8');
    expect(saved).not.toContain('not-a-real-key');
    expect(JSON.parse(saved)).toEqual({ theme: 'dark', aiSettings: { model: 'm' } });
    expect(fs.existsSync(path.join(dataDir, 'settings.json'))).toBe(false);
    expect(f.status().discarded).toHaveLength(1);
  });

  it('읽지 못한 암호화 저장 항목: 지우지 않고 discarded\\로 옮긴다 — 목록이 다시 읽힌다', () => {
    const { env, f } = migrated();
    fs.writeFileSync(env.openGen(1).pathOf('saved', 'item-1'), '{ not an envelope');
    expect(f.loadItems()).toEqual([]);
    const u = only(f, (x) => x.reason === 'enc_unreadable');
    expect(u.actions).toEqual(['reread', 'discard']);
    f.resolveUnresolved(req(u, 'discard'));
    expect(filesUnder('plain-archive/discarded').map((p) => p.split('/').slice(1).join('/'))).toEqual(['secure/gen-1/saved/item-1.enc']);
    expect(f.loadItems()).toEqual([]);
    expect(f.status().unresolved).toEqual([]);
  });

  it('읽지 못한 암호화 환자는 목록에서도 뺀다 · 목록 자체를 버리면 읽히는 환자 파일로 다시 만든다', () => {
    const { env, f } = migrated();
    fs.writeFileSync(env.openGen(1).pathOf('patients', 'p-1'), '{ not an envelope');
    f.loadAllPatients();
    f.resolveUnresolved(req(only(f, (x) => x.id === 'p-1'), 'discard'));
    expect(f.loadAllPatients().map((p) => p.id)).toEqual(['p-2']);
    expect(f.status().unresolved).toEqual([]);
    fs.writeFileSync(env.openGen(1).pathOf('index'), '{ not an envelope');
    f.loadAllPatients();
    f.resolveUnresolved(req(only(f, (x) => x.kind === 'index'), 'discard'));
    expect(f.loadAllPatients().map((p) => p.id)).toEqual(['p-2']);
  });

  it('목록이 가리키는데 없는 환자 · 규칙 밖 id는 목록에서 그 항목만 뺀다', () => {
    const { env, f } = migrated();
    fs.renameSync(env.openGen(1).pathOf('patients', 'p-2'), path.join(tmp, 'gone.enc'));
    f.loadAllPatients();
    f.resolveUnresolved(req(only(f, (x) => x.reason === 'listed_missing'), 'discard'));
    expect(f.loadAllPatients().map((p) => p.id)).toEqual(['p-1']);
    expect(f.status().unresolved).toEqual([]);
  });

  it('목록의 규칙 밖 id(bad_id)는 지금 목록에서 그런 항목만 뺀다', () => {
    writeLegacyFixture(dataDir, {
      patients: 2, items: 0,
      extra: (d) => {
        const idx = JSON.parse(fs.readFileSync(path.join(d, 'index.json'), 'utf8'));
        idx.push({ id: '../x', name: '규칙 밖' });
        fs.writeFileSync(path.join(d, 'index.json'), JSON.stringify(idx));
      },
    });
    const env = env0();
    const f = boot(env);
    const u = only(f, (x) => x.reason === 'bad_id');
    expect(env.openGen(1).read('index').value.map((m) => m.id)).toContain('../x');
    f.resolveUnresolved(req(u, 'discard'));
    expect(env.openGen(1).read('index').value.map((m) => m.id)).toEqual(['p-1', 'p-2']);
    expect(f.status().unresolved.filter((x) => x.reason === 'bad_id')).toEqual([]);
  });

  it('남은 임시 파일(orphan_tmp)을 discarded\\로 옮긴다', () => {
    const { env } = migrated();
    fs.writeFileSync(path.join(env.state.paths.genDir(1), 'saved', 'item-1.enc.999-1-ab.tmp'), 'partial');
    const f = boot(env, { startId: 'run-B' });
    const u = only(f, (x) => x.reason === 'orphan_tmp');
    expect(u.detail).toBe('saved/item-1.enc.999-1-ab.tmp');
    f.resolveUnresolved(req(u, 'discard'));
    expect(filesUnder('plain-archive/discarded').map((p) => p.split('/').slice(1).join('/'))).toEqual(['secure/gen-1/saved/item-1.enc.999-1-ab.tmp']);
    expect(boot(env, { startId: 'run-C' }).status().unresolved).toEqual([]);
  });

  it('보관 뒤 바뀐 원본(changed_after_move)은 보관 목록에 옮겼다고 적고, 정합 검사가 다시 올리지 않는다', () => {
    const { env, f } = migrated();
    const mr = env.archive.readManifest();
    const [key] = Object.keys(mr.manifest.items).filter((k) => k.endsWith('saved/item-1.json'));
    fs.writeFileSync(path.join(dataDir, ...key.split('/')), JSON.stringify(item('item-1', { name: '보관 뒤 바뀜' })));
    env.archive.writeManifest({ ...mr.manifest, items: { ...mr.manifest.items, [key]: { ...mr.manifest.items[key], stray: true, sha256: 'x' } } });
    f.integrityCheck();
    const u = only(f, (x) => x.detail === 'changed_after_move');
    f.resolveUnresolved(req(u, 'discard'));
    expect(env.archive.readManifest().manifest.items[key]).toMatchObject({ stray: true, resolvedAt: expect.any(Number), movedTo: expect.stringMatching(/^plain-archive\/discarded\//) });
    f.integrityCheck();
    expect(f.status().unresolved).toEqual([]);
  });
});

describe('평문 모드 · 지연 삭제함 · 브라우저 저장소의 옛 데이터', () => {
  it('평문 모드의 규칙 밖 이름 파일을 복구본으로 들인다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    fs.writeFileSync(path.join(dataDir, 'saved', 'bad name.json'), JSON.stringify(item('whatever', { name: '이름 밖' })));
    const env = env0();
    const f = boot(env, { cryptoRoundTrip: () => false });
    expect(f.mode).toBe('plain');
    f.loadItems();
    const u = only(f, (x) => x.reason === 'bad_name');
    const r = f.resolveUnresolved(req(u, 'import_as_copy'));
    expect(f.loadItems().map((i) => i.id)).toEqual(expect.arrayContaining(['item-1', r.added[0]]));
    expect(fs.existsSync(path.join(dataDir, 'saved', 'bad name.json'))).toBe(false);
    expect(f.status().unresolved).toEqual([]);
  });

  it('되살리지 못한 지연 삭제 사본(restore_conflict)을 복구본으로 들이면 묶음에서 빠져 다시 부딪히지 않는다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    const env = env0();
    const f = boot(env, { cryptoRoundTrip: () => false });
    f.saveNamed({ item: item('item-2'), patients: [], replacesId: 'item-1' }); // item-1 → 지연 삭제함("item-2로 바뀜")
    fs.writeFileSync(path.join(dataDir, 'saved', 'item-2.json'), '{ broken'); // 대신한 새 사본을 읽지 못한다 → 되살려야 한다
    f.saveItem(item('item-1', { name: '같은 id로 새로' })); // 되살릴 자리가 찼다
    f.maintainPending();
    const u = only(f, (x) => x.reason === 'restore_conflict');
    const r = f.resolveUnresolved(req(u, 'import_as_copy'));
    expect(JSON.parse(fs.readFileSync(path.join(dataDir, 'saved', `${r.added[0]}.json`), 'utf8'))).toMatchObject({ name: '합성 저장 1 (복구 2026-12-04)' });
    expect(JSON.parse(fs.readFileSync(path.join(dataDir, 'saved', 'item-1.json'), 'utf8')).name).toBe('같은 id로 새로');
    f.maintainPending();
    expect(f.status().unresolved.filter((x) => x.reason === 'restore_conflict')).toEqual([]);
  });

  it('브라우저 저장소의 옛 데이터(legacy_pending): 복구본으로 들이면 새 저장 항목으로 더하고 표식을 켠다 · 버리면 표식만', () => {
    for (const action of ['import_as_copy', 'discard']) {
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.mkdirSync(dataDir);
      const env = env0();
      let f = boot(env);
      fs.rmSync(path.join(dataDir, 'store-pointer.json')); // 포인터를 다시 만든다 → 두 표식 unknown(3절)
      f = boot(env, { startId: `run-${action}` });
      expect(f.pointer.fileStoreInitialized).toBe('unknown');
      expect(f.migrateLegacy({ savedItems: [item('ls-1')] })).toEqual({ migrated: false, blocked: true });
      const u = only(f, (x) => x.reason === 'legacy_pending');
      const r = f.resolveUnresolved(req(u, action, { payload: { savedItems: [item('ls-1')], autoSave: { patients: [patient('p-a')] } } }));
      expect(f.pointer.fileStoreInitialized).toBe(true);
      expect(f.status().unresolved).toEqual([]);
      const ids = f.loadItems().map((i) => i.name).sort();
      expect(ids).toEqual(action === 'import_as_copy' ? ['자동저장 (복구 2026-12-04)', '합성 ls-1 (복구 2026-12-04)'] : []);
      expect(r.ok).toBe(true);
    }
  });
});

describe('옛 데이터 복구 자료 검사(P3-24c-2 검토)', () => {
  it('실어 보낸 저장 목록·자동저장 가운데 하나라도 형식이 틀리면 아무것도 들이지 않고 표식·미해결을 그대로 둔다', () => {
    const env = env0();
    boot(env);
    fs.rmSync(path.join(dataDir, 'store-pointer.json'));
    const f = boot(env, { startId: 'run-P' });
    f.migrateLegacy({ savedItems: [item('ls-1')] });
    const u = only(f, (x) => x.reason === 'legacy_pending');
    for (const payload of [
      { savedItems: [item('ls-1')], autoSave: { patients: '손상' } },
      { savedItems: 'x', autoSave: { patients: [patient('p-a')] } },
      { savedItems: [item('ls-1', { patients: 'x' })] },
      { savedItems: [['배열']] },
      [item('ls-1')],
      {},
    ]) {
      expect(() => f.resolveUnresolved(req(u, 'import_as_copy', { payload })), JSON.stringify(payload)).toThrow('STORE_BLOCKED:bad_payload');
    }
    expect(f.loadItems()).toEqual([]);
    expect(f.pointer.fileStoreInitialized).toBe('unknown');
    expect(f.status().unresolved).toHaveLength(1);
  });
});

describe('거부', () => {
  it('지금 목록에 없는 항목 · 표에 없는 동작 · 잘못된 복구 자료 · 잠김 · 쓰기 관문', () => {
    const { env, f } = migrated();
    fs.writeFileSync(path.join(dataDir, 'patients', 'p-new.json'), JSON.stringify(patient('p-new')));
    f.integrityCheck();
    const u = only(f, (x) => x.id === 'p-new');
    expect(() => f.resolveUnresolved(req(u, 'discard', { detail: 'other' }))).toThrow('STORE_BLOCKED:not_found');
    expect(() => f.resolveUnresolved(req(u, 'import_as_copy'))).toThrow('STORE_BLOCKED:not_allowed');
    // 원천이 그사이 사라졌다
    fs.renameSync(path.join(dataDir, 'patients', 'p-new.json'), path.join(tmp, 'moved.json'));
    expect(() => f.resolveUnresolved(req(u, 'import'))).toThrow('STORE_BLOCKED:source_missing');
    expect(f.status().unresolved).toHaveLength(1);
    // 쓰기 관문이 닫혀 있으면(세대 전환 뒤 설정 맞추기 전) 하지 않는다
    const p = JSON.parse(fs.readFileSync(path.join(dataDir, 'store-pointer.json'), 'utf8'));
    fs.writeFileSync(path.join(dataDir, 'store-pointer.json'), JSON.stringify({ ...p, pendingSettingsResync: true }));
    const gated = boot(env, { startId: 'run-G' });
    expect(gated.gate).toBe('closed');
    expect(() => gated.resolveUnresolved(req(u, 'discard'))).toThrow('STORE_BLOCKED:write_gate');
    fs.writeFileSync(path.join(dataDir, 'store-pointer.json'), '{ broken');
    const locked = boot(env, { startId: 'run-L' });
    expect(() => locked.resolveUnresolved(req(u, 'discard'))).toThrow('STORE_BLOCKED:locked');
  });
});

describe('멈춤 ② 확인(T1 ~ T3)', () => {
  it('T1 목록 버리기: 새 목록을 쓰다 실패해도 목록이 없는 순간이 없다(옛 목록은 그 자리에, 미해결 그대로)', () => {
    writeLegacyFixture(dataDir, { patients: 2, items: 0 });
    let failIndex = false;
    const target = path.join(dataDir, 'secure', 'gen-1', 'index.enc');
    const ffs = { ...fs, renameSync: (a, b) => { if (failIndex && path.resolve(String(b)) === path.resolve(target)) throw Object.assign(new Error('io'), { code: 'EIO' }); return fs.renameSync(a, b); } };
    const env = makeStoreEnv({ dataDir, fs: ffs, clock: { now: () => clk.t, uptimeMs: () => clk.up } });
    const f = boot(env);
    fs.writeFileSync(env.openGen(1).pathOf('index'), '{ not an envelope');
    f.loadAllPatients();
    const u = only(f, (x) => x.kind === 'index');
    failIndex = true;
    expect(() => f.resolveUnresolved(req(u, 'discard'))).toThrow();
    failIndex = false;
    expect(fs.existsSync(env.openGen(1).pathOf('index'))).toBe(true); // 목록이 "없음"이 되지 않는다
    expect(f.status().unresolved).toEqual([expect.objectContaining({ kind: 'index' })]);
  });

  it('T1 목록을 다시 만들 때 읽히지 않는 환자 파일은 조용히 빼지 않고 미해결로 올린다', () => {
    const { env, f } = migrated();
    fs.writeFileSync(env.openGen(1).pathOf('patients', 'p-2'), '{ not an envelope');
    fs.writeFileSync(env.openGen(1).pathOf('index'), '{ not an envelope');
    f.loadAllPatients();
    f.resolveUnresolved(req(only(f, (x) => x.kind === 'index'), 'discard'));
    expect(f.status().unresolved).toEqual([expect.objectContaining({ kind: 'patients', id: 'p-2', reason: 'enc_unreadable' })]);
  });

  it('T2 원천이 사라진 미해결은 확인하고 버리기가 내려 준다(들이기 · 복구본은 그대로 거부)', () => {
    const { f } = migrated();
    fs.writeFileSync(path.join(dataDir, 'saved', 'item-z.json'), JSON.stringify(item('item-z')));
    f.integrityCheck();
    const u = only(f, (x) => x.id === 'item-z');
    fs.rmSync(path.join(dataDir, 'saved', 'item-z.json'));
    expect(() => f.resolveUnresolved(req(u, 'import'))).toThrow('STORE_BLOCKED:source_missing');
    expect(f.resolveUnresolved(req(u, 'discard'))).toMatchObject({ ok: true, action: 'discard', movedTo: null });
    expect(f.status().unresolved).toEqual([]);
  });

  it('T2 환자 폴더의 이름 규칙 밖 파일도 버릴 수 있다', () => {
    const { f } = migrated();
    fs.writeFileSync(path.join(dataDir, 'patients', 'bad name.json'), '{}');
    f._addUnresolved([{ kind: 'patients', id: null, reason: 'bad_name', detail: 'bad name.json' }]);
    const u = only(f, (x) => x.reason === 'bad_name');
    expect(u.actions).toEqual(['discard']);
    const r = f.resolveUnresolved(req(u, 'discard'));
    expect(r.movedTo).toMatch(/patients[\\/]bad name\.json$/);
    expect(fs.existsSync(path.join(dataDir, 'patients', 'bad name.json'))).toBe(false);
    expect(f.status().unresolved).toEqual([]);
  });

  it('T3 읽지 못함은 버리기 직전에 다시 읽어, 지금 읽히면 버리지 않고 미해결만 내린다', () => {
    const { env, f } = migrated();
    const file = env.openGen(1).pathOf('saved', 'item-1');
    const good = fs.readFileSync(file);
    fs.writeFileSync(file, '{ not an envelope');
    f.loadItems();
    const u = only(f, (x) => x.reason === 'enc_unreadable');
    fs.writeFileSync(file, good);
    const r = f.resolveUnresolved(req(u, 'discard'));
    expect(r).toMatchObject({ ok: true, movedTo: null });
    expect(fs.existsSync(file)).toBe(true);
    expect(f.loadItems().map((i) => i.id)).toEqual(['item-1']);
    expect(f.status().unresolved).toEqual([]);
  });

  it('T3 목록이 가리키는데 없던 환자 파일이 지금 있으면 목록 행을 지우지 않는다', () => {
    const { env, f } = migrated();
    const file = env.openGen(1).pathOf('patients', 'p-2');
    fs.renameSync(file, path.join(tmp, 'away.enc'));
    f.loadAllPatients();
    const u = only(f, (x) => x.reason === 'listed_missing');
    fs.renameSync(path.join(tmp, 'away.enc'), file);
    f.resolveUnresolved(req(u, 'discard'));
    expect(f.loadAllPatients().map((p) => p.id)).toEqual(['p-1', 'p-2']);
    expect(f.status().unresolved).toEqual([]);
  });
});

describe('#586 검토', () => {
  it('목록을 다시 만들 때 빠졌던 환자 파일이 다시 읽히면 버리기가 목록에 되돌리고 미해결을 내린다', () => {
    const { env, f } = migrated();
    const file = env.openGen(1).pathOf('patients', 'p-2');
    const good = fs.readFileSync(file);
    fs.writeFileSync(file, '{ not an envelope');
    fs.writeFileSync(env.openGen(1).pathOf('index'), '{ not an envelope');
    f.loadAllPatients();
    f.resolveUnresolved(req(only(f, (x) => x.kind === 'index'), 'discard'));
    const u = only(f, (x) => x.id === 'p-2');
    fs.writeFileSync(file, good);
    f.resolveUnresolved(req(u, 'discard'));
    expect(f.loadAllPatients().map((p) => p.id).sort()).toEqual(['p-1', 'p-2']);
    expect(f.status().unresolved).toEqual([]);
  });

  it('지금 정본에서 찾은 id 불일치는 그 암호화 파일을 버린다(옛 경로의 평문을 건드리지 않는다)', () => {
    const { env, f } = migrated();
    const enc = env.openGen(1).pathOf('patients', 'p-2');
    env.openGen(1).write('patients', 'p-2', patient('p-9')); // 이름은 p-2인데 내용의 id가 다르다
    fs.writeFileSync(env.openGen(1).pathOf('index'), '{ not an envelope');
    fs.mkdirSync(path.join(dataDir, 'patients'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'patients', 'p-2.json'), JSON.stringify(patient('p-2'))); // 옛 경로의 다른 파일
    f.loadAllPatients();
    f.resolveUnresolved(req(only(f, (x) => x.kind === 'index'), 'discard'));
    const u = only(f, (x) => x.reason === 'id_mismatch');
    expect(u.detail).toBe('current');
    f.resolveUnresolved(req(u, 'discard'));
    expect(fs.existsSync(enc)).toBe(false);
    expect(fs.existsSync(path.join(dataDir, 'patients', 'p-2.json'))).toBe(true);
  });

  it('존재 확인이 오류로 끝나면(EACCES) 없음으로 보지 않는다 — 목록 행과 미해결을 그대로 둔다', () => {
    writeLegacyFixture(dataDir, { patients: 2, items: 0 });
    let deny = false;
    const target = path.join(dataDir, 'secure', 'gen-1', 'patients', 'p-2.enc');
    const ffs = { ...fs, lstatSync: (p, ...rest) => { if (deny && path.resolve(String(p)) === path.resolve(target)) throw Object.assign(new Error('denied'), { code: 'EACCES' }); return fs.lstatSync(p, ...rest); } };
    const env = makeStoreEnv({ dataDir, fs: ffs, clock: { now: () => clk.t, uptimeMs: () => clk.up } });
    const f = boot(env);
    fs.writeFileSync(target, '{ not an envelope');
    f.loadAllPatients();
    const u = only(f, (x) => x.id === 'p-2');
    deny = true;
    expect(() => f.resolveUnresolved(req(u, 'discard'))).toThrow();
    deny = false;
    expect(env.openGen(1).read('index').value.map((m) => m.id)).toEqual(['p-1', 'p-2']);
    expect(f.status().unresolved).toHaveLength(1);
  });
});

describe('구간 B 최종 확인 U6 — 목록은 배열까지 · 빠진 환자의 미해결을 먼저', () => {
  it('객체로 해석되는 목록: 다시 읽기가 미해결을 내리지 않고, 확인하고 버리기로 목록을 다시 만든다', () => {
    const { env, f } = migrated();
    env.openGen(1).write('index', undefined, { not: 'an array' });
    f.loadAllPatients();
    const u = only(f, (x) => x.kind === 'index');
    f.recheckUnreadable();
    expect(f.status().unresolved).toEqual([expect.objectContaining({ kind: 'index' })]);
    expect(f.resolveUnresolved(req(u, 'discard'))).toMatchObject({ ok: true, action: 'discard' });
    expect(f.status().unresolved).toEqual([]);
    expect(f.loadAllPatients().map((p) => p.id).sort()).toEqual(['p-1', 'p-2']);
  });

  it('목록을 다시 만들다 목록 쓰기에서 끊겨도 빠진 환자의 미해결은 남는다', () => {
    writeLegacyFixture(dataDir, { patients: 2, items: 0 });
    let failIndex = false;
    const target = path.join(dataDir, 'secure', 'gen-1', 'index.enc');
    const ffs = { ...fs, renameSync: (a, b) => { if (failIndex && path.resolve(String(b)) === path.resolve(target)) throw Object.assign(new Error('io'), { code: 'EIO' }); return fs.renameSync(a, b); } };
    const env = makeStoreEnv({ dataDir, fs: ffs, clock: { now: () => clk.t, uptimeMs: () => clk.up } });
    const f = boot(env);
    fs.writeFileSync(env.openGen(1).pathOf('patients', 'p-2'), '{ not an envelope');
    fs.writeFileSync(env.openGen(1).pathOf('index'), '{ not an envelope');
    f.loadAllPatients();
    failIndex = true;
    expect(() => f.resolveUnresolved(req(only(f, (x) => x.kind === 'index'), 'discard'))).toThrow();
    failIndex = false;
    expect(f.status().unresolved).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'patients', id: 'p-2', reason: 'enc_unreadable' })]));
  });
});
