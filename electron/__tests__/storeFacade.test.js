// 독립형 저장소의 상태 기계·16채널·이름 붙여 저장·지연 삭제·보관본 삭제·세대(REFACTORING_ROADMAP Phase 3 P3-23d — 미연결).
// 계획 원칙 4 · 1절(세대) · 3절(표식) · 4절(fs-migrate) · 5절(미해결·잠김 표, 이름 붙여 저장) · 6절(삭제 근거) · 8절(세대 전환).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { openStandaloneStore, createStoreFacade, chooseGeneration } = require('../main/fs/storeFacade.js');
const { defaultPointer } = require('../main/fs/storeState.js');
const { makeStoreEnv, writeLegacyFixture, synthPatient, tree, decryptGen, ageLeftoverLocks, yieldToWorker } = require('../../scripts/lib/storeFixture.cjs');
const { createFaultFs, enumerateFaults } = require('../../scripts/lib/faultFs.cjs');

const DAY = 24 * 3600_000;
const H = 3600_000;
const T0 = Date.UTC(2026, 11, 3, 9, 0, 0);

let tmp;
let dataDir;
let clock;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-facade-'));
  dataDir = path.join(tmp, 'wr-eval-data');
  fs.mkdirSync(dataDir);
  clock = { t: T0, up: 10 * H, hr: 9 * H }; // up = 원천 ① os.uptime · hr = 원천 ② process.hrtime
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

const envOf = (o = {}) => makeStoreEnv({ dataDir, fs: o.fs ?? fs, clock: { now: () => clock.t, uptimeMs: () => clock.up, hrMs: () => clock.hr } });
function boot(env, o = {}) {
  ageLeftoverLocks(dataDir); // 다시 시작은 앞선 프로세스가 끝나고 충분히 지난 뒤
  return openStandaloneStore({
    atomic: env.atomic, fs: env.fs, state: env.state, plain: env.plain, openGen: env.openGen, archive: env.archive,
    encryptString: env.ss.encryptString, decryptString: env.ss.decryptString,
    cryptoRoundTrip: o.cryptoRoundTrip ?? (() => true), localStateKeyOnDisk: () => true,
    isPidAlive: () => false, pid: 4242, startId: o.startId ?? `run-${clock.t}`, now: env.now, uptimeMs: env.uptimeMs, hrMs: env.hrMs,
  });
}
/** 시간을 흘린다(재부팅이면 가동 시간이 줄어든다). */
const advance = (ms, { reboot = false } = {}) => { clock.t += ms; clock.up = reboot ? 5 * 60_000 : clock.up + ms; clock.hr = reboot ? 4 * 60_000 : clock.hr + ms; };
const item = (id, extra = {}) => ({ id, name: `저장 ${id}`, savedAt: `2026-04-0${id.length % 9}T00:00:00.000Z`, patients: [synthPatient(1)], ...extra });

/** 열린 저장소(암호화 또는 평문). */
function openStore(kind) {
  writeLegacyFixture(dataDir);
  const env = envOf();
  const r = boot(env, { cryptoRoundTrip: () => kind === 'encrypted' });
  expect(r.facade.mode).toBe(kind);
  return { env, f: r.facade };
}

// ── 16채널 × 미해결·잠김 × 두 백엔드(5절 표) ─────────────────────────────────
describe('16채널 × 정상·미해결·잠김 × 두 백엔드(골든)', () => {
  const OPS = [
    ['fs-load-all-patients', (f) => f.loadAllPatients(), ['index', null]],
    ['fs-load-patient', (f) => f.loadPatient('p-1'), ['patients', 'p-1']],
    ['fs-save-patient', (f) => f.savePatient(synthPatient(1)), ['patients', 'p-1']],
    ['fs-delete-patient', (f) => f.deletePatient('p-2'), ['patients', 'p-2']],
    ['fs-save-all-patients', (f) => f.saveAllPatients([synthPatient(1)]), ['index', null]],
    ['fs-load-items', (f) => f.loadItems(), ['saved', 'item-1']],
    ['fs-save-item', (f) => f.saveItem(item('item-1')), ['saved', 'item-1']],
    ['fs-delete-item', (f) => f.deleteItem('item-1'), ['saved', 'item-1']],
    ['fs-save-autosave', (f) => f.saveAutosave({ patients: [] }), ['autosave', null]],
    ['fs-load-autosave', (f) => f.loadAutosave(), ['autosave', null]],
    ['fs-clear-autosave', (f) => f.clearAutosave(), ['autosave', null]],
    ['fs-save-settings', (f) => f.saveSettings({ theme: 'dark' }), ['settings', null]],
    ['fs-load-settings', (f) => f.loadSettings(), ['settings', null]],
    ['fs-load-custom-presets', (f) => f.loadPresets(), ['presets', null]],
    ['fs-save-custom-presets', (f) => f.savePresets([]), ['presets', null]],
    ['fs-migrate', (f) => f.migrateLegacy({ savedItems: [] }), ['settings', null]],
    ['store-save-named', (f) => f.saveNamed({ item: item('item-5'), patients: [synthPatient(1)], replacesId: 'item-1' }), ['saved', 'item-1']],
    ['store-migration-snapshot', (f) => f.migrationSnapshot(), ['saved', 'item-1']],
  ];
  const summarize = (v) => {
    if (v === undefined) return 'ok';
    if (v === null) return 'null';
    if (Array.isArray(v)) return `array(${v.length})`;
    if (v.blocked) return `blocked:${v.reason ?? ''}`;
    if ('migrated' in v) return `migrated:${v.migrated}`;
    if ('savedItems' in v) return `snapshot(${v.savedItems.length},${v.indexedPatients.length})`;
    return 'object';
  };
  const outcome = (fn, f) => { try { return summarize(fn(f)); } catch (e) { return `throws ${e.message}`; } };

  it('5절 표대로 — 결과를 골든으로 고정한다', async () => {
    const rows = {};
    for (const kind of ['encrypted', 'plain']) {
      for (const [name, fn, target] of OPS) {
        for (const cond of ['normal', 'unresolved', 'locked']) {
          fs.rmSync(dataDir, { recursive: true, force: true });
          fs.mkdirSync(dataDir);
          let { f } = openStore(kind);
          if (cond === 'unresolved') f._addUnresolved([{ kind: target[0], id: target[1], reason: 'enc_unreadable' }]);
          if (cond === 'locked') f = createStoreFacade({ ...envOf(), state: envOf().state, mode: 'locked', lockedReason: 'key_changed', pointer: null, meta: f.meta, startId: 's' });
          rows[`${kind} ${name} ${cond}`] = outcome(fn, f);
        }
      }
    }
    // 규칙 확인(골든과 별개로 핵심 줄을 단언)
    expect(rows['encrypted fs-load-items locked']).toBe('throws STORE_BLOCKED:locked');
    expect(rows['plain fs-load-settings locked']).toBe('throws STORE_BLOCKED:locked');
    expect(rows['encrypted fs-load-items unresolved']).toBe('array(2)'); // 읽기는 허용(미해결 표시여도 읽히는 항목은 나온다)
    expect(rows['encrypted fs-save-item unresolved']).toBe('throws STORE_BLOCKED:unresolved');
    expect(rows['encrypted fs-save-item normal']).toBe('ok');
    expect(rows['encrypted fs-migrate unresolved']).toBe('blocked:');
    expect(rows['encrypted store-migration-snapshot unresolved']).toBe('blocked:store_unresolved');
    expect(rows['plain store-migration-snapshot locked']).toBe('blocked:store_locked');
    await expect(`${JSON.stringify(rows, null, 2)}\n`).toMatchFileSnapshot('./__goldens__/store-channel-matrix.json');
  }, 120_000);

  it('미해결 판정은 항목과 그 목록 단위다(해석 ②) — 다른 항목의 쓰기는 된다', () => {
    const { f } = openStore('encrypted');
    f._addUnresolved([{ kind: 'saved', id: 'item-1', reason: 'enc_unreadable' }]);
    expect(() => f.saveItem(item('item-2'))).not.toThrow();
    expect(() => f.saveItem(item('item-1'))).toThrow('STORE_BLOCKED:unresolved');
    f._addUnresolved([{ kind: 'index', id: null, reason: 'enc_unreadable' }]);
    expect(() => f.savePatient(synthPatient(9))).toThrow('STORE_BLOCKED:unresolved');
    expect(() => f.saveItem(item('item-3'))).not.toThrow();
  });

  it('읽지 못한 항목은 읽기에서 빠지고 미해결로 올라간다(빈 값으로 숨기지 않는다)', () => {
    const { env, f } = openStore('encrypted');
    fs.writeFileSync(env.openGen(1).pathOf('saved', 'item-2'), 'garbage');
    expect(f.loadItems().map((i) => i.id)).toEqual(['item-1']);
    expect(f.status().unresolved).toEqual([expect.objectContaining({ kind: 'saved', id: 'item-2', reason: 'enc_unreadable' })]);
  });

  it('프리셋을 읽지 못하면 빈 목록을 돌려주지 않고 거부하며, 뒤따르는 저장도 거부한다', () => {
    const { env, f } = openStore('encrypted');
    fs.writeFileSync(env.openGen(1).pathOf('presets'), 'garbage');
    expect(() => f.loadPresets()).toThrow('STORE_BLOCKED:unresolved');
    expect(() => f.savePresets([])).toThrow('STORE_BLOCKED:unresolved');
  });

  it('지우기는 지우지 않고 지연 삭제함으로 옮기며 "사용자가 지움"을 남긴다(옮긴 것에만)', () => {
    const { f } = openStore('encrypted');
    f.deleteItem('item-1');
    f.deleteItem('item-404');
    expect(Object.keys(f.meta.userDeleted)).toEqual(['gen-1:saved/item-1']);
    const pending = Object.keys(tree(path.join(dataDir, 'secure', 'gen-1', 'pending-delete')));
    expect(pending.filter((p) => p.endsWith('item-1.enc'))).toHaveLength(1);
    expect(f.loadItems().map((i) => i.id)).toEqual(['item-2']);
  });

  it('환자 지우기는 목록을 먼저 고치고 파일을 옮긴다', () => {
    const { f } = openStore('encrypted');
    f.deletePatient('p-2');
    expect(f.loadAllPatients().map((p) => p.id)).toEqual(['p-1', 'p-3']);
    expect(f.meta.userDeleted['gen-1:patients/p-2']).toBeTruthy();
  });

  it('쓰기 값은 객체·배열만', () => {
    const { f } = openStore('encrypted');
    expect(() => f.saveAutosave(null)).toThrow(/object or array/);
  });
});

// ── fs-migrate(4절) ─────────────────────────────────────────────────────────
describe('fs-migrate — localStorage 저장분 들이기', () => {
  const fresh = () => {
    const env = envOf();
    return { env, f: boot(env).facade }; // 평문 없음 → 빈 암호화 저장소(표식 false)
  };

  it('표식이 꺼져 있으면 들이고 표식을 켠다 — 켜진 뒤에는 다시 들이지 않는다', () => {
    const { f } = fresh();
    expect(f.pointer.fileStoreInitialized).toBe(false);
    expect(f.migrateLegacy({ savedItems: [item('item-1')], autoSave: { patients: [synthPatient(2)] }, settings: { theme: 'x' } })).toEqual({ migrated: true });
    expect(f.pointer.fileStoreInitialized).toBe(true);
    expect(f.loadItems().map((i) => i.id)).toEqual(['item-1']);
    expect(f.loadAllPatients().map((p) => p.id)).toEqual(['p-2']);
    expect(f.migrateLegacy({ savedItems: [item('item-9')] })).toEqual({ migrated: false });
    expect(f.loadItems().map((i) => i.id)).toEqual(['item-1']);
  });

  it('같은 id·같은 내용이면 이미 들인 것으로 본다', () => {
    const { f } = fresh();
    f.saveItem(item('item-1'));
    expect(f.migrateLegacy({ savedItems: [item('item-1')] })).toEqual({ migrated: true });
  });

  it('같은 id·다른 내용이면 덮지도 건너뛰지도 않고 미해결(legacy_conflict) — 표식을 켜지 않고, 충돌하지 않는 것은 들인다', () => {
    const { f } = fresh();
    f.saveItem(item('item-1', { name: '저장소의 것' }));
    expect(f.migrateLegacy({ savedItems: [item('item-1', { name: '옛것' }), item('item-2')] })).toEqual({ migrated: false, blocked: true });
    expect(f.loadItems().find((i) => i.id === 'item-1').name).toBe('저장소의 것');
    expect(f.loadItems().map((i) => i.id).sort()).toEqual(['item-1', 'item-2']);
    expect(f.status().unresolved).toEqual([expect.objectContaining({ kind: 'saved', id: 'item-1', reason: 'legacy_conflict' })]);
    expect(f.pointer.fileStoreInitialized).toBe(false);
    expect(f.migrateLegacy({ savedItems: [] })).toEqual({ migrated: false, blocked: true }); // 미해결 동안
  });

  it('포인터를 다시 만든 경우(표식 unknown): 남은 옛 원본은 자동으로 들이지도 조용히 빠지지도 않고 미해결(legacy_pending)', () => {
    const { env } = fresh();
    fs.unlinkSync(env.state.paths.pointer);
    const r = boot(env);
    expect(r.action).toBe('open_rebuilt');
    expect(r.facade.pointer).toMatchObject({ fileStoreInitialized: 'unknown', presetsInitialized: 'unknown' });
    expect(r.facade.migrateLegacy({ savedItems: [item('item-1')] })).toEqual({ migrated: false, blocked: true });
    expect(r.facade.status().unresolved).toEqual([expect.objectContaining({ reason: 'legacy_pending' })]);
    expect(r.facade.loadItems()).toEqual([]);
    expect(r.facade.migrationSnapshot()).toMatchObject({ blocked: true, reason: 'store_unresolved' }); // 그동안 이관이 시작되지 않는다
  });

  it('포인터를 다시 만들면 보관 삭제의 14일을 새로 센다', () => {
    const { env } = openStore('encrypted');
    advance(20 * DAY, { reboot: true });
    fs.unlinkSync(env.state.paths.pointer);
    const r = boot(envOf());
    expect(r.action).toBe('open_rebuilt');
    expect(r.facade.meta.archive).toMatchObject({ archivedAt: clock.t, dueObservedAt: [] });
  });

  it('프리셋 저장이 한 번 성공하면 presetsInitialized를 켠다(끄지 않는다)', () => {
    const { f } = fresh();
    f.savePresets([{ id: 'x' }]);
    expect(f.pointer.presetsInitialized).toBe(true);
  });
});

// ── 이름 붙여 저장(5절 · 6절 기록) ─────────────────────────────────────────
describe('이름 붙여 저장(store-save-named)', () => {
  it('새 항목 저장 → 되읽어 확인 → 전체 환자 → 옛 id·자동저장을 지연 삭제함으로, "새 id로 바뀜" 기록', () => {
    const { f } = openStore('encrypted');
    f.saveNamed({ item: item('item-new'), patients: [synthPatient(1), synthPatient(5)], replacesId: 'item-1' });
    expect(f.loadItems().map((i) => i.id).sort()).toEqual(['item-2', 'item-new']);
    expect(f.loadAutosave()).toBeNull();
    expect(f.loadAllPatients().map((p) => p.id)).toEqual(['p-1', 'p-5']);
    expect(f.meta.replacements).toEqual({ 'gen-1:saved/item-1': 'saved/item-new', 'gen-1:autosave': 'saved/item-new' });
    expect(f.meta.durability['gen-1:saved/item-new']).toMatchObject({ wallAt: T0 });
  });

  it('새 항목을 되읽은 값이 다르면 옛 항목을 옮기지 않고 "바뀜" 기록도 남기지 않는다', () => {
    writeLegacyFixture(dataDir);
    const env = envOf();
    const realOpen = env.openGen;
    env.openGen = (n) => {
      const g = realOpen(n);
      return { ...g, read: (kind, id) => { const r = g.read(kind, id); return kind === 'saved' && id === 'item-new' && r.state === 'ok' ? { ...r, value: { ...r.value, name: '다름' } } : r; } };
    };
    const f = boot(env).facade;
    expect(() => f.saveNamed({ item: item('item-new'), patients: [], replacesId: 'item-1' })).toThrow(/readback/);
    expect(f.meta.replacements).toEqual({});
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1', 'pending-delete'))).toBe(false);
  });

  it('자동저장이 없으면 그 "바뀜" 기록을 남기지 않는다', () => {
    const { f } = openStore('encrypted');
    f.clearAutosave();
    f.saveNamed({ item: item('item-new'), patients: [], replacesId: 'item-1' });
    expect(f.meta.replacements).toEqual({ 'gen-1:saved/item-1': 'saved/item-new' });
  });

  it('거부 판정은 맨 앞에서 한 번(옛 id·자동저장·목록·환자 중 하나라도 미해결이면 아무것도 쓰지 않는다)', () => {
    const { f, env } = openStore('encrypted');
    f._addUnresolved([{ kind: 'autosave', id: null, reason: 'enc_unreadable' }]);
    const before = decryptGen(env, 1);
    expect(() => f.saveNamed({ item: item('item-new'), patients: [], replacesId: 'item-1' })).toThrow('STORE_BLOCKED:unresolved');
    expect(decryptGen(env, 1)).toEqual(before);
  });

  it('전수 실패 주입 — 어디서 끊겨도 옛 항목이 남고, "바뀜" 기록이 있으면 새 항목이 읽힌다', async () => {
    const { env: env0 } = openStore('encrypted');
    void env0;
    const base = tree(dataDir);
    const counter = createFaultFs({ rootDir: dataDir });
    const run = (fsImpl) => {
      const e = envOf({ fs: fsImpl });
      const r = boot(e, { startId: 'run-B' });
      r.facade.saveNamed({ item: item('item-new'), patients: [synthPatient(1)], replacesId: 'item-1' });
    };
    run(counter.fs);
    const total = counter.count();
    const restore = () => {
      fs.rmSync(dataDir, { recursive: true, force: true });
      for (const [rel, text] of Object.entries(base)) { const p = path.join(dataDir, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); }
    };
    for (const fault of enumerateFaults(total)) {
      await yieldToWorker(); // 긴 동기 반복 사이에 작업자의 통신을 들여보낸다(시간 초과 방지)
      restore();
      try { run(createFaultFs({ rootDir: dataDir, fault }).fs); } catch { /* 끊김 */ }
      const label = JSON.stringify(fault);
      const r = boot(envOf(), { startId: 'run-C' });
      const f = r.facade;
      expect(f.mode, label).toBe('encrypted');
      const oldHere = f.loadItems().some((i) => i.id === 'item-1');
      const pendingFiles = Object.keys(tree(path.join(dataDir, 'secure', 'gen-1', 'pending-delete')));
      const oldPending = pendingFiles.some((p) => p.endsWith('saved/item-1.enc'));
      expect(oldHere || oldPending, label).toBe(true); // 옛 항목을 잃지 않는다
      if (f.meta.replacements['gen-1:saved/item-1']) expect(f.loadItems().some((i) => i.id === 'item-new'), label).toBe(true);
      if (!f.loadItems().some((i) => i.id === 'item-new')) expect(f.meta.replacements['gen-1:saved/item-1'], label).toBeUndefined();
      const tmps = Object.keys(tree(dataDir)).filter((k) => k.endsWith('.tmp'));
      const reported = new Set(f.status().unresolved.filter((u) => u.reason === 'orphan_tmp').map((u) => u.detail));
      for (const t of tmps) expect(reported.has(t.replace(/^secure\/gen-1\//, '')), `${label} ${t}`).toBe(true);
    }
  }, 120_000);
});

// ── 지연 삭제함(원칙 4) ─────────────────────────────────────────────────────
describe('지연 삭제함 비우기와 되살리기', () => {
  const setup = () => {
    const { env, f } = openStore('encrypted');
    f.saveNamed({ item: item('item-new'), patients: [], replacesId: 'item-1' });
    return { env, f };
  };
  const pendingTree = () => tree(path.join(dataDir, 'secure', 'gen-1', 'pending-delete'));
  const reopen = () => { const r = boot(envOf()); return r.facade; };

  it('하루가 지나지 않았거나 재부팅이 확인되지 않으면 비우지 않는다', () => {
    setup();
    advance(2 * H);
    let f = reopen();
    expect(f.maintainPending().kept.map((k) => k.reason)).toContain('too_recent');
    advance(2 * DAY); // 재부팅 없음(가동 시간이 이어짐 — 빠른 시작 포함)
    f = reopen();
    expect(f.maintainPending().purged).toEqual([]);
    expect(Object.keys(pendingTree()).some((p) => p.endsWith('item-1.enc'))).toBe(true);
  });

  it('하루 + 재부팅 확인 + 대신한 새 사본이 지금 읽힘 → 비운다(묶음 기록도 치운다)', () => {
    setup();
    advance(2 * DAY, { reboot: true });
    const f = reopen();
    expect(f.maintainPending()).toMatchObject({ purged: ['saved/item-1', 'autosave'], restored: [] });
    expect(pendingTree()).toEqual({});
  });

  it('시계가 앞으로 튄 한 번의 시작으로는 비우지 않는다(서로 다른 두 시작)', () => {
    setup();
    clock.t += 3 * DAY; // 시계만 튐(가동 시간 그대로 이어짐 → 부팅 시각이 쓴 시각보다 뒤로 보인다)
    clock.up += 5 * 60_000;
    clock.hr += 5 * 60_000;
    const f = reopen();
    expect(f.maintainPending().purged).toEqual([]);
  });

  it('대신한 새 사본이 읽히지 않으면 지우지 않고 되살린다', () => {
    const { env } = setup();
    fs.unlinkSync(env.openGen(1).pathOf('saved', 'item-new'));
    advance(2 * DAY, { reboot: true });
    const f = reopen();
    expect(f.maintainPending().restored).toEqual(['saved/item-1', 'autosave']);
    expect(f.loadItems().map((i) => i.id).sort()).toEqual(['item-1', 'item-2']);
  });

  it('되살릴 자리에 파일이 있으면 덮지 않고 둘 다 두고 restore_conflict', () => {
    const { env } = setup();
    fs.unlinkSync(env.openGen(1).pathOf('saved', 'item-new'));
    const f0 = reopen();
    f0.saveAutosave({ patients: [], newer: true });
    advance(2 * DAY, { reboot: true });
    const f = reopen();
    const r = f.maintainPending();
    expect(r.restored).toEqual(['saved/item-1']);
    expect(f.status().unresolved).toEqual([expect.objectContaining({ kind: 'autosave', reason: 'restore_conflict' })]);
    expect(f.loadAutosave()).toMatchObject({ newer: true });
    expect(Object.keys(pendingTree()).some((p) => p.endsWith('autosave.enc'))).toBe(true);
  });

  it('교체 사슬을 끝까지 따라간다 — 끝을 사용자가 지웠으면 비운다', () => {
    const { f } = setup();
    f.saveNamed({ item: item('item-newer'), patients: [], replacesId: 'item-new' });
    f.deleteItem('item-newer');
    advance(2 * DAY, { reboot: true });
    const g = reopen();
    expect(g.maintainPending().restored).toEqual([]);
  });
});

// ── 보관본 삭제(6절) ────────────────────────────────────────────────────────
describe('보관한 평문 원본의 삭제', () => {
  const archiveFiles = () => Object.keys(tree(path.join(dataDir, 'plain-archive'))).filter((k) => k !== 'manifest.json');
  const open = () => boot(envOf()).facade;

  it('14일 · 서로 다른 두 번의 검사 · 근거 사본의 하루+재부팅 확인 — 다 갖춰야 자동으로 지운다', () => {
    const { env } = openStore('encrypted');
    expect(archiveFiles()).toHaveLength(9);
    advance(15 * DAY); // 재부팅 없음
    let f = open();
    expect(f.archiveMaintenance({ archive: env.archive })).toMatchObject({ due: false, deleted: [] });
    advance(60_000);
    f = open();
    const r = f.archiveMaintenance({ archive: env.archive });
    expect(r.due).toBe(true);
    expect(r.deleted).toEqual([]);
    expect(new Set(r.kept.map((k) => k.reason))).toEqual(new Set(['not_durable_yet']));
    advance(H, { reboot: true });
    f = open();
    expect(f.archiveMaintenance({ archive: env.archive }).deleted).toHaveLength(9);
    expect(archiveFiles()).toEqual([]);
  });

  it('시계가 뒤로 가면 기한 관찰을 비우고 지우지 않는다', () => {
    const { env } = openStore('encrypted');
    advance(15 * DAY, { reboot: true });
    open().archiveMaintenance({ archive: env.archive });
    clock.t -= 20 * DAY;
    expect(open().archiveMaintenance({ archive: env.archive })).toMatchObject({ due: false, deleted: [] });
  });

  it('근거: 사용자가 지운 항목 · 새 id로 바뀐 항목(사슬 끝이 읽힘) — 근거가 없거나 끝이 읽히지 않으면 남긴다', () => {
    const { env, f } = openStore('encrypted');
    f.deleteItem('item-2');
    f.saveNamed({ item: item('item-new'), patients: [], replacesId: 'item-1' });
    fs.unlinkSync(env.openGen(1).pathOf('settings')); // 근거 없음(사라짐)
    advance(15 * DAY, { reboot: true });
    open().archiveMaintenance({ archive: env.archive });
    advance(H);
    const r = open().archiveMaintenance({ archive: env.archive });
    expect(r.deleted).toEqual(expect.arrayContaining(['plain-archive/run-' + T0 + '/saved/item-2.json', 'plain-archive/run-' + T0 + '/saved/item-1.json', 'plain-archive/run-' + T0 + '/autosave.json']));
    expect(r.kept).toEqual(expect.arrayContaining([{ key: 'plain-archive/run-' + T0 + '/settings.json', reason: 'no_evidence' }]));
  });

  it('보관 파일이 목록의 해시와 다르면 지우지 않는다', () => {
    const { env } = openStore('encrypted');
    fs.writeFileSync(path.join(dataDir, 'plain-archive', `run-${T0}`, 'settings.json'), '{"changed":1}');
    advance(15 * DAY, { reboot: true });
    open().archiveMaintenance({ archive: env.archive });
    advance(H);
    const r = open().archiveMaintenance({ archive: env.archive });
    expect(r.kept).toEqual(expect.arrayContaining([{ key: `plain-archive/run-${T0}/settings.json`, reason: 'archive_changed' }]));
  });

  it('바로 지우기(사용자 확인)는 14일·재부팅 확인을 보지 않지만 근거 사본의 "쓴 지 하루"와 항목별 근거는 본다(6절 3번)', () => {
    const { env } = openStore('encrypted');
    fs.unlinkSync(env.openGen(1).pathOf('settings'));
    const r0 = open().archiveMaintenance({ archive: env.archive, manual: true });
    expect(r0.deleted).toEqual([]);
    expect(new Set(r0.kept.map((k) => k.reason))).toEqual(new Set(['not_durable_yet', 'no_evidence']));
    advance(DAY); // 재부팅 없음
    const r = open().archiveMaintenance({ archive: env.archive, manual: true });
    expect(r.deleted).toHaveLength(8);
    expect(r.kept).toEqual([{ key: `plain-archive/run-${T0}/settings.json`, reason: 'no_evidence' }]);
  });

  it('지우기 직전에 보관 파일의 해시를 다시 확인한다(판정 뒤 바뀌면 지우지 않는다)', () => {
    const { env } = openStore('encrypted');
    const m = env.archive.readManifest().manifest;
    const key = `plain-archive/run-${T0}/settings.json`;
    fs.writeFileSync(path.join(dataDir, ...key.split('/')), '{"late":1}');
    const r = env.archive.deleteArchived({ manifest: m, keys: [key], now: clock.t, by: 'user' });
    expect(r).toMatchObject({ deleted: [], skipped: [{ key, reason: 'archive_changed' }] });
    expect(fs.existsSync(path.join(dataDir, ...key.split('/')))).toBe(true);
  });

  it('잠김·미해결 항목은 지우지 않는다', () => {
    const { env, f } = openStore('encrypted');
    f._addUnresolved([{ kind: 'saved', id: 'item-1', reason: 'enc_unreadable' }]);
    const r = f.archiveMaintenance({ archive: env.archive, manual: true });
    expect(r.kept).toEqual(expect.arrayContaining([{ key: `plain-archive/run-${T0}/saved/item-1.json`, reason: 'unresolved' }]));
  });
});

describe('전수 실패 주입 — 삭제(보관본 · 지연 삭제함)', () => {
  const restoreFrom = (base) => {
    fs.rmSync(dataDir, { recursive: true, force: true });
    for (const [rel, text] of Object.entries(base)) { const p = path.join(dataDir, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); }
  };
  it('보관본 삭제: 어디서 끊겨도 지울 대상만 사라지고, 목록·메타가 해석되며, 다시 하면 같은 끝 상태', async () => {
    openStore('encrypted');
    advance(15 * DAY, { reboot: true });
    boot(envOf()).facade.archiveMaintenance({ archive: envOf().archive }); // 첫 번째 검사
    advance(H);
    const base = tree(dataDir);
    const run = (fsImpl) => { const e = envOf({ fs: fsImpl }); boot(e, { startId: 'del' }).facade.archiveMaintenance({ archive: e.archive }); };
    const counter = createFaultFs({ rootDir: dataDir });
    run(counter.fs);
    const expected = tree(dataDir);
    const plainOriginals = Object.keys(base).filter((k) => k.startsWith('plain-archive/run-'));
    for (const fault of enumerateFaults(counter.count())) {
      await yieldToWorker(); // 긴 동기 반복 사이에 작업자의 통신을 들여보낸다(시간 초과 방지)
      restoreFrom(base);
      try { run(createFaultFs({ rootDir: dataDir, fault }).fs); } catch { /* 끊김 */ }
      const label = JSON.stringify(fault);
      const env = envOf();
      expect(env.archive.readManifest().state, label).toBe('ok');
      expect(env.state.readMeta().rebuilt, label).toBe(false);
      for (const k of plainOriginals) { // 지워졌다면 그 항목의 암호화본이 읽힌다
        if (!fs.existsSync(path.join(dataDir, ...k.split('/')))) {
          const m = env.archive.readManifest().manifest.items[k];
          expect(env.openGen(1).read(m.kind, m.id ?? undefined).state, `${label} ${k}`).toBe('ok');
        }
      }
      const metaRebuilt = Object.keys(tree(dataDir)).some((k) => k.startsWith('store-meta.unreadable-'));
      run(fs);
      const left = Object.keys(tree(dataDir)).filter((k) => k.startsWith('plain-archive/run-')).sort();
      if (metaRebuilt) {
        // 메타를 읽지 못한 시작은 보수적인 빈 값(재부팅 기록 없음)으로 다시 만든다 — 더 지우지 않는 쪽으로만 다르다
        for (const k of Object.keys(expected).filter((x) => x.startsWith('plain-archive/run-'))) expect(left, label).toContain(k);
      } else {
        expect(left, label).toEqual(Object.keys(expected).filter((k) => k.startsWith('plain-archive/run-')).sort());
      }
      expect(Object.keys(tree(dataDir)).filter((k) => k.endsWith('.tmp')), label).toEqual([]);
    }
  }, 120_000);

  it('지연 삭제함 비우기·되살리기: 어디서 끊겨도 옛 사본이 지연 삭제함이나 원래 자리에 있거나, 대신한 새 사본이 읽힌다', async () => {
    const { f, env: env0 } = openStore('encrypted');
    f.saveNamed({ item: item('item-new'), patients: [], replacesId: 'item-1' });
    f.saveNamed({ item: item('item-other'), patients: [], replacesId: 'item-2' });
    fs.unlinkSync(env0.openGen(1).pathOf('saved', 'item-other')); // 둘째 묶음은 되살리기 길로
    advance(2 * DAY, { reboot: true });
    boot(envOf()); // 재부팅 관찰
    const base = tree(dataDir);
    const run = (fsImpl) => boot(envOf({ fs: fsImpl }), { startId: 'purge' }).facade.maintainPending();
    const counter = createFaultFs({ rootDir: dataDir });
    run(counter.fs);
    for (const fault of enumerateFaults(counter.count())) {
      await yieldToWorker(); // 긴 동기 반복 사이에 작업자의 통신을 들여보낸다(시간 초과 방지)
      restoreFrom(base);
      try { run(createFaultFs({ rootDir: dataDir, fault }).fs); } catch { /* 끊김 */ }
      const label = JSON.stringify(fault);
      const g = boot(envOf(), { startId: 'after' }).facade;
      const pending = Object.keys(tree(path.join(dataDir, 'secure', 'gen-1', 'pending-delete')));
      const items = g.loadItems().map((i) => i.id);
      // item-1: 새 사본(item-new)이 읽히므로 지워져도 된다 — 지워지지 않았다면 지연 삭제함에 있다
      expect(items.includes('item-new'), label).toBe(true);
      // item-2: 새 사본이 없다 — 지연 삭제함에 있거나 되살아났다(잃지 않는다)
      expect(items.includes('item-2') || pending.some((p) => p.endsWith('saved/item-2.enc')), label).toBe(true);
      expect(Object.keys(tree(dataDir)).filter((k) => k.endsWith('.tmp')), label).toEqual([]);
    }
  }, 120_000);
});

// ── 세대(1절 · 8절) ─────────────────────────────────────────────────────────
describe('세대 준비·전환·되돌리기·정리', () => {
  const entries = [{ kind: 'saved', id: 'imp-1', text: JSON.stringify(item('imp-1')) }, { kind: 'settings', text: '{"theme":"imported"}' }];

  it('준비는 지금 데이터를 건드리지 않고 gen-<최댓값+1>에 쓴 뒤 맨 마지막에 PREPARED', () => {
    const { env, f } = openStore('encrypted');
    const before = decryptGen(env, 1);
    const n = f.gens.prepare(entries);
    expect(n).toBe(2);
    expect(decryptGen(env, 1)).toEqual(before);
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-2', 'PREPARED'))).toBe(true);
    expect(f.gens.describe().unapplied).toEqual([{ gen: 2, prepared: true }]);
  });

  it('준비가 실패하면 이 실행이 만든 그 세대를 지운다(적용한 적이 없다)', () => {
    const { f } = openStore('encrypted');
    expect(() => f.gens.prepare([...entries, { kind: 'saved', id: 'bad', text: '{ broken' }])).toThrow();
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-2'))).toBe(false);
    expect(f.pointer.gen).toBe(1);
  });

  it('가져오기로 바꾼 뒤에는 보관본을 자동으로 지우지 않는다(해석 ④) — 바로 지우기만', () => {
    const { env, f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries));
    f.gens.settingsResynced(); f.gens.confirmReloaded();
    advance(15 * DAY, { reboot: true });
    boot(envOf()).facade.archiveMaintenance({ archive: env.archive });
    advance(H);
    const r = boot(envOf()).facade.archiveMaintenance({ archive: env.archive });
    expect(r).toMatchObject({ due: false, deleted: [] });
    expect(new Set(r.kept.map((k) => k.reason))).toEqual(new Set(['auto_disabled']));
  });

  it('전환: 포인터 한 번에 gen·prevGen·pendingSettingsResync·두 표식, ACTIVE — 관문은 설정 맞추기 + 다시 불러오기 뒤에만 열린다', () => {
    const { f } = openStore('encrypted');
    const n = f.gens.prepare(entries);
    f.gens.apply(n);
    expect(f.pointer).toMatchObject({ gen: 2, prevGen: 1, pendingSettingsResync: true, fileStoreInitialized: true, presetsInitialized: true });
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-2', 'ACTIVE'))).toBe(true);
    expect(() => f.saveItem(item('x'))).toThrow('STORE_BLOCKED:write_gate');
    f.gens.confirmReloaded();
    expect(f.gate).toBe('closed'); // 설정 맞추기 전
    f.gens.settingsResynced();
    f.gens.confirmReloaded();
    expect(f.gate).toBe('open');
    expect(f.loadItems().map((i) => i.id)).toEqual(['imp-1']);
    expect(f.loadSettings()).toEqual({ theme: 'imported' });
  });

  it('다시 켜도 pendingSettingsResync가 남아 있으면 쓰기를 막는다', () => {
    const { f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries));
    const g = boot(envOf()).facade;
    expect(g.gate).toBe('closed');
    expect(() => g.saveAutosave({ patients: [] })).toThrow('STORE_BLOCKED:write_gate');
  });

  it('준비 완료 목록이 없거나 목록과 내용이 다르면 통째로 열 수 없다(복구 원천)', () => {
    const { env, f } = openStore('encrypted');
    const n = f.gens.prepare(entries);
    env.openGen(n).writeText('saved', 'imp-1', '{"id":"imp-1","tampered":true}');
    expect(() => f.gens.apply(n)).toThrow('STORE_BLOCKED:not_prepared');
    fs.unlinkSync(path.join(dataDir, 'secure', `gen-${n}`, 'PREPARED'));
    expect(() => f.gens.apply(n)).toThrow('STORE_BLOCKED:not_prepared');
    expect(f.gens.describe().unapplied).toEqual([{ gen: n, prepared: false }]);
    expect(f.pointer.gen).toBe(1);
  });

  it('되돌리기는 gen과 prevGen을 맞바꾸고 어느 쪽도 지우지 않는다', () => {
    const { f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries));
    f.gens.settingsResynced(); f.gens.confirmReloaded();
    f.gens.revert();
    expect(f.pointer).toMatchObject({ gen: 1, prevGen: 2, pendingSettingsResync: true });
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-2'))).toBe(true);
  });

  it('직전 상태가 있으면 새 전환은 그것을 내려놓을 근거(자동 조건 또는 사용자 확인)가 있어야 한다', () => {
    const { f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries));
    f.gens.settingsResynced(); f.gens.confirmReloaded();
    const n3 = f.gens.prepare(entries);
    expect(() => f.gens.apply(n3)).toThrow('STORE_BLOCKED:previous_exists');
    f.gens.apply(n3, { discardPrevious: true });
    expect(f.pointer).toMatchObject({ gen: 3, prevGen: 2, retired: [1] });
  });

  it('내려놓은 세대는 그 실행에서 지우지 않고, 다음 시작에서 지금 세대가 온전하고 재부팅이 확인됐을 때만 지운다', () => {
    const { f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries));
    f.gens.settingsResynced(); f.gens.confirmReloaded();
    f.gens.apply(f.gens.prepare(entries), { discardPrevious: true });
    expect(f.gens.cleanupRetired()).toEqual({ deleted: [], kept: [{ gen: 1, reason: 'retired_this_run' }] });
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1'))).toBe(true);
    advance(H, { reboot: true });
    const g = boot(envOf()).facade;
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1'))).toBe(false);
    expect(g.pointer.retired).toEqual([]);
  });

  it('다음 시작에서 지금 세대가 온전하지 않으면 지우지 않는다', () => {
    const { env, f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries));
    f.gens.settingsResynced(); f.gens.confirmReloaded();
    f.gens.apply(f.gens.prepare(entries), { discardPrevious: true });
    fs.writeFileSync(env.openGen(3).pathOf('settings'), 'garbage');
    advance(H, { reboot: true }); // 재부팅은 확인된다 — 남는 이유는 온전하지 않음뿐이다
    const g = boot(envOf()).facade;
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1'))).toBe(true);
    expect(g.meta.durability['gen-3'].confirmed).toBe(true);
  });

  it('포인터가 옛 값으로 돌아간 상태(ACTIVE가 있는데 가리키지 않는 세대)는 두 세대를 모두 남기고 잠근다', () => {
    const { env, f } = openStore('encrypted');
    const oldPointer = fs.readFileSync(env.state.paths.pointer);
    f.gens.apply(f.gens.prepare(entries));
    fs.writeFileSync(env.state.paths.pointer, oldPointer); // 전원이 끊겨 포인터가 옛 값으로
    const r = boot(envOf());
    expect(r.facade.status().lockedReason).toBe('store_ambiguous');
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1')) && fs.existsSync(path.join(dataDir, 'secure', 'gen-2'))).toBe(true);
  });

  it('이 실행이 만들고 적용하지 않은 준비분만 지울 수 있다', () => {
    const { f } = openStore('encrypted');
    const n = f.gens.prepare(entries);
    expect(() => f.gens.discardPrepared(1)).toThrow('STORE_BLOCKED:not_owned');
    f.gens.discardPrepared(n);
    expect(fs.existsSync(path.join(dataDir, 'secure', `gen-${n}`))).toBe(false);
    const n2 = f.gens.prepare(entries);
    const g = boot(envOf()).facade;
    expect(() => g.gens.discardPrepared(n2)).toThrow('STORE_BLOCKED:not_owned');
  });

  it('평문 모드·미해결·잠김에서는 세대를 준비하지 않는다', () => {
    expect(() => openStore('plain').f.gens.prepare(entries)).toThrow('STORE_BLOCKED:plain_mode');
  });

  // 전수 실패 주입 — 세대 전환 · 되돌리기 · 세대 정리
  const PTR = () => path.join(dataDir, 'store-pointer.json');
  const SCEN = {
    apply: { pre: (f) => f.gens.prepare(entries), run: (f, n) => f.gens.apply(n) },
    // 적용 → 설정 맞추기 → 다시 불러오기(각 단계 사이의 중단 지점)
    apply_full: {
      pre: (f) => f.gens.prepare(entries),
      run: (f, n) => { f.gens.apply(n); f.gens.settingsResynced(); f.gens.confirmReloaded(); },
      full: true,
    },
    revert: {
      pre: (f) => { f.gens.apply(f.gens.prepare(entries)); f.gens.settingsResynced(); f.gens.confirmReloaded(); },
      run: (f) => f.gens.revert(),
    },
    // 모호 상태(ACTIVE가 있는데 가리키지 않는 세대)에서 고르기
    choose: {
      pre: (f) => { const old = fs.readFileSync(PTR()); const n = f.gens.prepare(entries); f.gens.apply(n); fs.writeFileSync(PTR(), old); return n; },
      run: (f, n, env) => chooseGeneration({ atomic: env.atomic, state: env.state, gen: n, now: env.now, uptimeMs: env.uptimeMs, hrMs: env.hrMs }),
    },
    // 포인터 다시 만들기(시작 자체가 하는 일)
    rebuild: { pre: () => { advance(DAY); fs.unlinkSync(PTR()); }, run: () => {}, rebuild: true },
    cleanup: {
      pre: (f) => {
        f.gens.apply(f.gens.prepare(entries)); f.gens.settingsResynced(); f.gens.confirmReloaded();
        f.gens.apply(f.gens.prepare(entries), { discardPrevious: true }); f.gens.settingsResynced(); f.gens.confirmReloaded();
        advance(H, { reboot: true }); // 지금 세대의 재부팅 확인은 이 시작이 관찰한다
      },
      run: () => {}, // 다음 시작(boot)이 정리한다
    },
  };
  it.each(Object.keys(SCEN))('전수 실패 주입 — %s: 포인터가 해석되고, 가리키는 세대가 온전하고, 가리키지 않는 세대는 자동으로 지워지지 않는다', async (name) => {
    const s = SCEN[name];
    const { f: f0 } = openStore('encrypted');
    const n = s.pre(f0);
    const base = tree(dataDir);
    const gen0 = base['store-pointer.json'] ? JSON.parse(base['store-pointer.json']).gen : null;
    const restore = () => {
      fs.rmSync(dataDir, { recursive: true, force: true });
      for (const [rel, text] of Object.entries(base)) { const p = path.join(dataDir, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); }
    };
    const runOnce = (fsImpl) => { const e = envOf({ fs: fsImpl }); const r = boot(e, { startId: 'run-X' }); s.run(r.facade, n, e); };
    const counter = createFaultFs({ rootDir: dataDir });
    runOnce(counter.fs);
    const genDirsBefore = Object.keys(base).filter((k) => /^secure\/gen-\d+\/ACTIVE$/.test(k) || /^secure\/gen-\d+\/PREPARED$/.test(k)).map((k) => k.split('/')[1]);
    for (const fault of enumerateFaults(counter.count())) {
      await yieldToWorker(); // 긴 동기 반복 사이에 작업자의 통신을 들여보낸다(시간 초과 방지)
      restore();
      try { runOnce(createFaultFs({ rootDir: dataDir, fault }).fs); } catch { /* 끊김 */ }
      const label = `${name} ${JSON.stringify(fault)}`;
      const env = envOf();
      const pr = env.state.readPointer();
      if (s.rebuild) expect(['ok', 'absent'], label).toContain(pr.state); else expect(pr.state, label).toBe('ok'); // ④
      if (pr.state === 'ok' && gen0 !== null && pr.pointer.gen !== gen0) {
        // 세대가 바뀌었으면: 자동 삭제 금지는 포인터보다 먼저 남았고, 설정 맞추기 전에는 쓰기 관문이 닫힌다
        expect(env.state.readMeta().meta.archive.autoDisabled, label).toBe(true);
        if (!s.full) expect(pr.pointer.pendingSettingsResync, label).toBe(true);
      }
      if (s.rebuild && pr.state === 'ok') {
        // 다시 만든 포인터가 디스크에 있으면 14일 재시작(메타)도 이미 있다(메타를 읽지 못해 다시 만들었으면 기준 시각 없음 =
        // 자동 삭제 없음 — 더 지우지 않는 쪽) · 두 표식은 unknown
        expect([clock.t, null], label).toContain(env.state.readMeta().meta.archive.archivedAt);
        expect(pr.pointer.fileStoreInitialized, label).toBe('unknown');
      }
      const r = boot(env, { startId: 'run-Y' });
      if (r.facade.mode === 'locked') {
        expect(r.facade.status().lockedReason, label).toBe('store_ambiguous');
      } else {
        const v = env.openGen(r.facade.pointer.gen).verifyAll(); // ⑤
        expect(v.items.every((i) => i.state === 'ok'), label).toBe(true);
      }
      const after = new Set(Object.keys(tree(dataDir)).filter((k) => /^secure\/gen-\d+\//.test(k)).map((k) => k.split('/')[1]));
      const retiredBefore = name === 'cleanup' ? ['gen-1'] : [];
      for (const g of genDirsBefore) if (!retiredBefore.includes(g)) expect(after.has(g), `${label} ${g}`).toBe(true);
      expect(Object.keys(tree(dataDir)).filter((k) => k.endsWith('.tmp')), label).toEqual([]); // ③ (상태 파일·준비분만 쓴다)
    }
  }, 120_000);
});

describe('P3-23d 검토 회귀', () => {
  const entries = [{ kind: 'saved', id: 'imp-1', text: JSON.stringify(item('imp-1')) }, { kind: 'settings', text: '{"theme":"imported"}' }];
  const ready = (f) => { f.gens.settingsResynced(); f.gens.confirmReloaded(); };

  it('이미 적용된 세대(지금·직전·내려놓음·ACTIVE)는 다시 적용할 수 없다 — 지금 세대가 내려놓은 목록에 들어가지 않는다', () => {
    const { f } = openStore('encrypted');
    const n = f.gens.prepare(entries);
    f.gens.apply(n); ready(f);
    f.gens.revert(); ready(f);
    expect(() => f.gens.apply(n, { discardPrevious: true })).toThrow('STORE_BLOCKED:not_prepared');
    expect(() => f.gens.apply(1, { discardPrevious: true })).toThrow('STORE_BLOCKED:not_prepared');
    expect(f.pointer).toMatchObject({ gen: 1, prevGen: 2, retired: [] });
  });

  it('포인터는 gen·prevGen·retired가 겹치면 쓰지 않는다', () => {
    const { env } = openStore('encrypted');
    expect(() => env.state.writePointer({ ...env.state.readPointer().pointer, retired: [1] })).toThrow(/invalid pointer/);
  });

  it('지연 삭제함은 세대마다 — 가져온 세대에 옛 세대의 사본을 되살리지 않는다', () => {
    const { f } = openStore('encrypted');
    f.saveNamed({ item: item('item-new'), patients: [], replacesId: 'item-1' });
    f.gens.apply(f.gens.prepare(entries)); ready(f);
    advance(2 * DAY, { reboot: true });
    const g = boot(envOf()).facade;
    expect(g.maintainPending()).toMatchObject({ purged: [], restored: [] });
    expect(g.loadItems().map((i) => i.id)).toEqual(['imp-1']);
    expect(g.loadAutosave()).toBeNull();
  });

  it('덮어쓰기 전에 그 항목의 재부팅 확인을 새로 시작한다 — 새로 쓴 파일이 옛 확인으로 삭제 근거가 되지 않는다', () => {
    const { env } = openStore('encrypted');
    advance(15 * DAY, { reboot: true });
    boot(envOf()).facade.archiveMaintenance({ archive: env.archive });
    advance(H);
    const f = boot(envOf()).facade;
    f.saveSettings({ theme: 'new' });
    expect(f.meta.durability['gen-1:settings']).toMatchObject({ wallAt: clock.t, confirmed: false });
    const r = f.archiveMaintenance({ archive: env.archive });
    expect(r.kept).toEqual(expect.arrayContaining([{ key: `plain-archive/run-${T0}/settings.json`, reason: 'not_durable_yet' }]));
  });

  it('전체 저장·이름 붙여 저장은 미해결 환자를 목록에서 빼지 못한다', () => {
    const { env } = openStore('encrypted');
    fs.writeFileSync(env.openGen(1).pathOf('patients', 'p-2'), 'garbage');
    const f = boot(envOf()).facade;
    const loaded = f.loadAllPatients();
    expect(loaded.map((p) => p.id)).toEqual(['p-1', 'p-3']);
    expect(() => f.saveAllPatients(loaded)).toThrow('STORE_BLOCKED:unresolved');
    expect(() => f.saveNamed({ item: item('item-x'), patients: loaded })).toThrow('STORE_BLOCKED:unresolved');
    expect(f.loadAllPatients().map((p) => p.id)).toEqual(['p-1', 'p-3']); // 목록은 그대로(p-2를 가리킨다)
    expect(JSON.parse(env.openGen(1).read('index').text).map((m) => m.id)).toEqual(['p-1', 'p-2', 'p-3']);
  });

  it('자동 삭제 금지(가져오기 뒤)는 포인터를 쓰기 전에 남긴다', () => {
    const { f } = openStore('encrypted');
    const n = f.gens.prepare(entries);
    const ff = createFaultFs({ rootDir: dataDir });
    const g = boot(envOf({ fs: ff.fs })).facade;
    g.gens.apply(n);
    const renames = ff.calls.filter((c) => c.op === 'renameSync').map((c) => c.to);
    expect(renames.indexOf('store-meta.json')).toBeLessThan(renames.indexOf('store-pointer.json'));
  });

  it('평문 모드의 지연 삭제 묶음도 재부팅을 관찰해 비운다', () => {
    const { f } = openStore('plain');
    f.deleteItem('item-1');
    advance(2 * DAY, { reboot: true });
    const g = boot(envOf(), { cryptoRoundTrip: () => false }).facade;
    expect(g.mode).toBe('plain');
    expect(g.maintainPending().purged).toEqual(['saved/item-1']);
  });
});

describe('P3-23d 검토 2회차 회귀', () => {
  const entries = [{ kind: 'saved', id: 'imp-1', text: JSON.stringify(item('imp-1')) }];
  const ready = (f) => { f.gens.settingsResynced(); f.gens.confirmReloaded(); };

  it('교체 사슬·지움 기록은 세대마다 — 다른 세대의 사슬로 이 세대의 묶음을 되살리지 않는다', () => {
    const { f } = openStore('encrypted');
    f.saveNamed({ item: item('item-b'), patients: [], replacesId: 'item-1' }); // gen-1: item-1 → item-b
    f.gens.apply(f.gens.prepare([...entries, { kind: 'saved', id: 'item-b', text: JSON.stringify(item('item-b')) }])); ready(f);
    f.saveNamed({ item: item('item-c'), patients: [], replacesId: 'item-b' }); // gen-2: item-b → item-c
    f.gens.revert(); ready(f); // gen-1로
    advance(2 * DAY, { reboot: true });
    const g = boot(envOf()).facade;
    expect(g.pointer.gen).toBe(1);
    expect(g.maintainPending()).toMatchObject({ restored: [] }); // gen-1의 item-b가 읽힌다(gen-2의 사슬을 따르지 않는다)
  });

  it('교체본을 그 뒤 다시 쓰면 그 쓰기의 하루·재부팅 확인 전에는 지연 삭제함을 비우지 않는다', () => {
    const { f } = openStore('encrypted');
    f.saveNamed({ item: item('item-b'), patients: [], replacesId: 'item-1' });
    advance(2 * DAY, { reboot: true });
    const g = boot(envOf()).facade;
    g.saveItem(item('item-b', { name: '다시 씀' }));
    expect(g.maintainPending().purged).not.toContain('saved/item-1');
  });

  it('전환 중 포인터 쓰기가 실패하면 그 실행은 잠그고(쓰기 대상이 어긋나지 않게), 다시 시작이 디스크 포인터로 연다', () => {
    const { f } = openStore('encrypted');
    const n = f.gens.prepare(entries);
    const ff = createFaultFs({ rootDir: dataDir, fault: { kind: 'failWhere', match: (op, p, to) => op === 'renameSync' && to === 'store-pointer.json', code: 'EIO' } });
    const g = boot(envOf({ fs: ff.fs })).facade;
    expect(() => g.gens.apply(n)).toThrow();
    expect(g.status()).toMatchObject({ mode: 'locked', lockedReason: 'switch_incomplete' });
    expect(() => g.saveItem(item('x'))).toThrow('STORE_BLOCKED:locked');
    expect(boot(envOf()).facade.pointer.gen).toBe(1);
  });

  it('전환 중 ACTIVE 쓰기만 실패해도 쓰기 대상은 포인터와 같은 세대다', () => {
    const { f } = openStore('encrypted');
    const n = f.gens.prepare(entries);
    const ff = createFaultFs({ rootDir: dataDir, fault: { kind: 'failWhere', match: (op, p, to) => op === 'renameSync' && String(to) === `secure/gen-${n}/ACTIVE`, code: 'ENOSPC' } });
    const g = boot(envOf({ fs: ff.fs })).facade;
    g.gens.apply(n); ready(g);
    g.saveItem(item('after'));
    expect(envOf().openGen(n).read('saved', 'after').state).toBe('ok');
    expect(boot(envOf()).facade.loadItems().map((i) => i.id)).toContain('after');
  });

  it('목록이 가리키는데 파일이 없는 환자: 읽기가 미해결(listed_missing)로 올리고 전체 저장이 조용히 빼지 못한다', () => {
    const { env } = openStore('plain');
    fs.unlinkSync(env.plain.pathOf('patients', 'p-2'));
    const f = boot(envOf(), { cryptoRoundTrip: () => false }).facade;
    const loaded = f.loadAllPatients();
    expect(f.status().unresolved).toEqual([expect.objectContaining({ kind: 'patients', id: 'p-2', reason: 'listed_missing' })]);
    expect(() => f.saveAllPatients(loaded)).toThrow('STORE_BLOCKED:unresolved');
  });

  it('전체 저장은 읽기 전에도 빠지게 되는 없는 환자를 알아챈다', () => {
    const { env } = openStore('encrypted');
    fs.unlinkSync(env.openGen(1).pathOf('patients', 'p-2'));
    const f = boot(envOf()).facade;
    expect(() => f.saveAllPatients([synthPatient(1)])).toThrow('STORE_BLOCKED:unresolved');
    expect(f.status().unresolved).toEqual([expect.objectContaining({ kind: 'patients', id: 'p-2', reason: 'listed_missing' })]);
  });
});

describe('P3-23d 검토 3회차 회귀', () => {
  const entries = [{ kind: 'saved', id: 'imp-1', text: JSON.stringify(item('imp-1')) }];

  it('전환 결과가 불확실해 잠긴 뒤에는 준비분 취소가 세대를 지우지 않는다', () => {
    openStore('encrypted');
    // 포인터 이름 바꾸기는 되고 되읽기만 실패하는 저장소(시작은 정상으로 끝낸 뒤 실패를 켠다)
    let failReadback = false;
    const ff = createFaultFs({ rootDir: dataDir, fault: { kind: 'failWhere', match: (op, pth) => failReadback && op === 'readFileSync' && pth === 'store-pointer.json', code: 'EIO' } });
    const k = boot(envOf({ fs: ff.fs })).facade;
    const n = k.gens.prepare(entries);
    failReadback = true;
    expect(() => k.gens.apply(n)).toThrow();
    expect(k.status().lockedReason).toBe('switch_incomplete');
    expect(() => k.gens.discardPrepared(n)).toThrow('STORE_BLOCKED:locked');
    expect(fs.existsSync(path.join(dataDir, 'secure', `gen-${n}`))).toBe(true);
    expect(boot(envOf()).facade.pointer.gen).toBe(n); // 디스크의 포인터는 새 세대 — 그 세대가 남아 있다
  });

  it('지운 id를 다시 쓰면 옛 "지움" 기록을 지운다 — 그 교체본을 잃으면 옛 사본을 되살린다', () => {
    const { env, f } = openStore('encrypted');
    f.saveItem(item('item-z')); // 이전된 적 없는 id
    f.deleteItem('item-z');
    expect(f.meta.userDeleted['gen-1:saved/item-z']).toBeTruthy();
    f.saveNamed({ item: item('item-z', { name: '같은 id 새것' }), patients: [], replacesId: 'item-1' });
    expect(f.meta.userDeleted['gen-1:saved/item-z']).toBeUndefined();
    fs.unlinkSync(env.openGen(1).pathOf('saved', 'item-z'));
    advance(2 * DAY, { reboot: true });
    const g = boot(envOf()).facade;
    expect(g.maintainPending().restored).toContain('saved/item-1');
  });

  it('포인터를 다시 만들 때 14일 재시작(메타)을 포인터보다 먼저 남긴다', () => {
    const { env } = openStore('encrypted');
    fs.unlinkSync(env.state.paths.pointer);
    const ff = createFaultFs({ rootDir: dataDir });
    boot(envOf({ fs: ff.fs }));
    const renames = ff.calls.filter((c) => c.op === 'renameSync').map((c) => c.to);
    expect(renames.indexOf('store-meta.json')).toBeGreaterThanOrEqual(0);
    expect(renames.indexOf('store-meta.json')).toBeLessThan(renames.indexOf('store-pointer.json'));
  });
});

// ── 전수 점검(4회차 전) — 표의 빈칸을 메운 시험 ─────────────────────────────
describe('전수 점검 — 지우거나 옮기는 길 × 범위 × 재부팅 기록 × 잠김·미해결', () => {
  const entries = [{ kind: 'saved', id: 'imp-1', text: JSON.stringify(item('imp-1')) }];
  const ready = (f) => { f.gens.settingsResynced(); f.gens.confirmReloaded(); };
  const clearUnresolved = () => { const env = envOf(); const m = env.state.readMeta().meta; env.state.writeMeta({ ...m, unresolved: [] }); };
  const restoreFrom = (base) => {
    fs.rmSync(dataDir, { recursive: true, force: true });
    for (const [rel, text] of Object.entries(base)) { const p = path.join(dataDir, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); }
  };

  it('지연 삭제함: 그 항목·그 종류 전체·알 수 없는 항목(store)·대신한 새 사본이 미해결이면 비우지 않는다', () => {
    const { f } = openStore('encrypted');
    f.saveNamed({ item: item('item-new'), patients: [], replacesId: 'item-1' });
    advance(2 * DAY, { reboot: true });
    boot(envOf()); // 재부팅 관찰
    const cases = [
      { kind: 'saved', id: 'item-1', reason: 'orphan_tmp', detail: 'x' },
      { kind: 'saved', id: null, reason: 'orphan_tmp', detail: 'saved/x' },
      { kind: 'store', id: null, reason: 'orphan_tmp', detail: 'x' },
      { kind: 'saved', id: 'item-new', reason: 'orphan_tmp', detail: 'x' },
    ];
    for (const u of cases) {
      clearUnresolved();
      const g = boot(envOf()).facade;
      g._addUnresolved([u]);
      expect(g.maintainPending().purged, JSON.stringify(u)).not.toContain('saved/item-1');
    }
    clearUnresolved();
    expect(boot(envOf()).facade.maintainPending().purged).toContain('saved/item-1');
  });

  it('지연 삭제함: 대신한 새 사본의 재부팅 기록이 없으면(메타를 다시 만든 뒤 등) 그 기록을 새로 시작하고 비우지 않는다', () => {
    const { f } = openStore('encrypted');
    f.saveNamed({ item: item('item-new'), patients: [], replacesId: 'item-1' });
    advance(2 * DAY, { reboot: true });
    const env = envOf();
    const m = env.state.readMeta().meta;
    const { 'gen-1:saved/item-new': _gone, ...durability } = m.durability;
    env.state.writeMeta({ ...m, durability });
    const g = boot(envOf()).facade;
    const r = g.maintainPending();
    expect(r.purged).toEqual([]);
    expect(g.meta.durability['gen-1:saved/item-new']).toMatchObject({ wallAt: clock.t, confirmed: false });
  });

  it('지연 삭제함: 묶음에 항목 밖의 파일(함께 옮겨 온 임시 파일 등)이 남으면 묶음 폴더를 지우지 않는다', () => {
    const { f } = openStore('encrypted');
    f.saveNamed({ item: item('item-new'), patients: [], replacesId: 'item-1' });
    const root = path.join(dataDir, 'secure', 'gen-1', 'pending-delete');
    const [batch] = fs.readdirSync(root);
    const leftover = path.join(root, batch, 'saved', 'item-1.enc.999-1-abcd.tmp');
    fs.writeFileSync(leftover, 'partial');
    advance(2 * DAY, { reboot: true });
    const r = boot(envOf()).facade.maintainPending();
    expect(r.purged).toEqual(['saved/item-1', 'autosave']);
    expect(fs.existsSync(leftover)).toBe(true);
    expect(r.kept).toEqual([{ batch, reason: 'batch_leftover' }]);
  });

  it('보관본 삭제: 그 종류 전체가 미해결이면 그 종류의 보관본을 지우지 않는다', () => {
    const { env, f } = openStore('encrypted');
    f._addUnresolved([{ kind: 'saved', id: null, reason: 'enc_unreadable', detail: 'list:EIO' }]);
    advance(DAY); // 바로 지우기도 근거 사본의 하루는 본다
    const r = f.archiveMaintenance({ archive: env.archive, manual: true });
    expect(r.deleted.filter((k) => k.includes('/saved/'))).toEqual([]);
    expect(r.deleted).toHaveLength(7);
    expect(r.kept).toEqual(expect.arrayContaining([{ key: `plain-archive/run-${T0}/saved/item-1.json`, reason: 'unresolved' }]));
  });

  it('보관 목록의 items가 객체가 아니면(null 등) 읽지 못하는 목록으로 다룬다 — 시작·삭제가 예외로 끊기지 않는다', () => {
    const { env } = openStore('encrypted');
    fs.writeFileSync(env.archive.manifestPath, '{"v":1,"items":{"plain-archive/run-A/settings.json":null}}\n');
    expect(env.archive.readManifest()).toEqual({ state: 'unreadable', reason: 'shape' }); // 항목 하나가 객체가 아님
    expect(boot(envOf()).facade.mode).toBe('encrypted');
    fs.writeFileSync(env.archive.manifestPath, '{"v":1,"items":null}\n');
    expect(env.archive.readManifest()).toEqual({ state: 'unreadable', reason: 'shape' });
    const g = boot(envOf()).facade;
    expect(g.mode).toBe('encrypted');
    expect(g.archiveMaintenance({ archive: env.archive, manual: true })).toMatchObject({ deleted: [], kept: [{ key: '*', reason: 'manifest_unreadable' }] });
  });

  it('보관본 삭제: 알 수 없는 항목(store)이 미해결이면 아무것도 지우지 않는다', () => {
    const { env, f } = openStore('encrypted');
    f._addUnresolved([{ kind: 'store', id: null, reason: 'orphan_tmp', detail: 'x' }]);
    expect(f.archiveMaintenance({ archive: env.archive, manual: true }).deleted).toEqual([]);
  });

  it('보관: 이미 보관한 경로에 평문이 다시 생기면(같은 글자라도) 덮지 않고 그 자리에 둔 채 미해결 — 시작이 실패하지 않는다', () => {
    openStore('encrypted');
    const legacy = path.join(dataDir, 'settings.json');
    const archived = path.join(dataDir, 'plain-archive', `run-${T0}`, 'settings.json');
    const original = fs.readFileSync(archived, 'utf8');
    fs.writeFileSync(legacy, original);
    const r = boot(envOf());
    expect(r.facade.mode).toBe('encrypted');
    expect(r.facade.status().unresolved).toEqual([expect.objectContaining({ kind: 'settings', reason: 'stray_plain' })]);
    expect(fs.readFileSync(legacy, 'utf8')).toBe(original);
    expect(fs.readFileSync(archived, 'utf8')).toBe(original);
  });

  it('보관: 보관본을 지운 뒤 같은 경로에 평문이 다시 생겨도 지움 기록을 덮지 않고 미해결', () => {
    const { env, f } = openStore('encrypted');
    advance(DAY);
    f.archiveMaintenance({ archive: env.archive, manual: true });
    const key = `plain-archive/run-${T0}/settings.json`;
    expect(env.archive.readManifest().manifest.items[key].deletedAt).toBeTruthy();
    fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ theme: 'light', apiBaseUrl: '' }, null, 2));
    const g = boot(envOf()).facade;
    expect(g.status().unresolved).toEqual([expect.objectContaining({ kind: 'settings', reason: 'stray_plain' })]);
    expect(envOf().archive.readManifest().manifest.items[key].deletedAt).toBeTruthy();
    expect(fs.existsSync(path.join(dataDir, 'settings.json'))).toBe(true);
  });

  it('교체된 id를 다시 쓰면 그 id의 보관본 삭제 근거는 새로 쓴 사본의 재부팅 확인이다(옛 사슬이 아니다)', () => {
    const { env, f } = openStore('encrypted');
    f.saveNamed({ item: item('item-new'), patients: [], replacesId: 'item-1' });
    advance(15 * DAY, { reboot: true });
    boot(envOf()).facade.archiveMaintenance({ archive: env.archive });
    advance(H);
    const g = boot(envOf()).facade;
    g.saveItem(item('item-1', { name: '다시 만듦' }));
    expect(g.meta.replacements['gen-1:saved/item-1']).toBeUndefined();
    const r = g.archiveMaintenance({ archive: env.archive });
    expect(r.kept).toEqual(expect.arrayContaining([{ key: `plain-archive/run-${T0}/saved/item-1.json`, reason: 'not_durable_yet' }]));
    expect(r.deleted).toContain(`plain-archive/run-${T0}/saved/item-2.json`);
  });

  it('평문 모드의 지연 삭제함은 이전 뒤 관리 범위 밖이다 — 지우지도 옮기지도 않고 남긴다', () => {
    const { env, f } = openStore('plain');
    f.deleteItem('item-1');
    f.saveNamed({ item: item('item-new'), patients: [], replacesId: 'item-2' });
    const before = tree(path.join(dataDir, 'pending-delete'));
    expect(Object.keys(before).length).toBeGreaterThan(0);
    advance(2 * DAY, { reboot: true });
    const g = boot(envOf()).facade; // 이제 암호화 가능 → 이전
    expect(g.mode).toBe('encrypted');
    advance(2 * DAY, { reboot: true });
    const h = boot(envOf()).facade;
    h.maintainPending();
    h.archiveMaintenance({ archive: env.archive, manual: true });
    expect(tree(path.join(dataDir, 'pending-delete'))).toEqual(before);
    expect(h.loadItems().map((i) => i.id)).toEqual(['item-new']);
  });

  it('준비분 취소는 적용된 적이 있는 세대(ACTIVE · 내려놓음)를 지우지 않는다 — 이 실행이 만들었어도', () => {
    const { f } = openStore('encrypted');
    const n2 = f.gens.prepare(entries);
    f.gens.apply(n2); ready(f);
    f.gens.revert(); ready(f); // gen 1 · 직전 2
    f.gens.apply(f.gens.prepare(entries), { discardPrevious: true }); ready(f); // gen 3 · 직전 1 · 내려놓음 [2]
    expect(f.pointer).toMatchObject({ gen: 3, prevGen: 1, retired: [2] });
    expect(() => f.gens.discardPrepared(n2)).toThrow('STORE_BLOCKED:not_owned');
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-2', 'ACTIVE'))).toBe(true);
  });

  it('내려놓은 세대: 지금 세대의 재부팅이 확인되기 전의 시작에서는 지우지 않는다(내려놓은 채 둔다)', () => {
    const { f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries)); ready(f);
    f.gens.apply(f.gens.prepare(entries), { discardPrevious: true }); ready(f);
    advance(2 * DAY); // 재부팅 없음
    const g = boot(envOf()).facade;
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1'))).toBe(true);
    expect(g.pointer.retired).toEqual([1]);
    expect(g.gens.cleanupRetired().kept).toEqual([{ gen: 1, reason: 'current_not_durable' }]);
  });

  it('새 가져오기의 자동 내려놓기는 저장소가 직접 지금 세대의 재부팅 확인과 전체 검증을 본다', () => {
    const { env, f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries)); ready(f);
    expect(f.gens.canRetirePrevious()).toEqual({ ok: false, reason: 'current_not_durable' });
    expect(() => f.gens.apply(f.gens.prepare(entries))).toThrow('STORE_BLOCKED:previous_exists');
    advance(H, { reboot: true });
    const g = boot(envOf()).facade;
    const settingsPath = env.openGen(2).pathOf('settings');
    fs.writeFileSync(settingsPath, 'garbage'); // 지금 세대가 온전하지 않다
    expect(g.gens.canRetirePrevious()).toEqual({ ok: false, reason: 'current_not_intact' });
    expect(() => g.gens.apply(g.gens.prepare(entries))).toThrow('STORE_BLOCKED:previous_exists');
    fs.rmSync(settingsPath);
    expect(g.gens.canRetirePrevious()).toEqual({ ok: true });
    const n = g.gens.prepare(entries);
    g.gens.apply(n);
    expect(g.pointer).toMatchObject({ gen: n, prevGen: 2, retired: [1] });
  });

  it('세대 번호를 다시 쓰지 않는다 — 기록이 남은 번호에 새 세대를 준비하지 않는다', () => {
    const { f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries)); ready(f);
    f.gens.revert(); ready(f);
    f.gens.apply(f.gens.prepare(entries), { discardPrevious: true }); ready(f); // 내려놓음 [2]
    advance(H, { reboot: true });
    const g = boot(envOf()).facade;
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-2'))).toBe(false);
    const used = new Set();
    for (const k of Object.keys(g.meta.durability)) { const m = /gen-(\d+)/.exec(k); if (m) used.add(Number(m[1])); }
    const n = g.gens.prepare(entries);
    expect(n).toBe(4);
    expect(used.has(n)).toBe(false);
  });

  it('모호 상태에서 고르기: ACTIVE가 있는 세대 가운데 하나를 같은 전환 절차로 고르고, 고르지 않은 쪽은 직전 상태로 남긴다', () => {
    const { env, f } = openStore('encrypted');
    const old = fs.readFileSync(env.state.paths.pointer);
    f.gens.apply(f.gens.prepare(entries));
    fs.writeFileSync(env.state.paths.pointer, old); // 포인터가 옛 값으로
    expect(boot(envOf()).facade.status().lockedReason).toBe('store_ambiguous');
    const e = envOf();
    const m = e.state.readMeta().meta; // 고를 세대에 옛 "확인됨" 기록이 있어도 물려받지 않는다(가리키게 된 때부터 새로)
    e.state.writeMeta({ ...m, durability: { ...m.durability, 'gen-2': { wallAt: T0, uptimeAt: 1, confirmed: true } } });
    expect(() => chooseGeneration({ atomic: e.atomic, state: e.state, gen: 3, now: e.now, uptimeMs: e.uptimeMs, hrMs: e.hrMs })).toThrow('STORE_BLOCKED:not_candidate');
    expect(chooseGeneration({ atomic: e.atomic, state: e.state, gen: 2, now: e.now, uptimeMs: e.uptimeMs, hrMs: e.hrMs })).toEqual({ gen: 2, prevGen: 1 });
    const g = boot(envOf()).facade;
    expect(g.mode).toBe('encrypted');
    expect(g.pointer).toMatchObject({ gen: 2, prevGen: 1, retired: [], pendingSettingsResync: true });
    expect(g.gate).toBe('closed');
    expect(g.meta.archive.autoDisabled).toBe(true);
    expect(g.meta.durability['gen-2'].confirmed).toBe(false);
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1')) && fs.existsSync(path.join(dataDir, 'secure', 'gen-2'))).toBe(true);
  });

  it('모호 상태에서 고르기(포인터 없음): 다시 만들기와 같이 14일을 새로 세고 두 표식은 unknown', () => {
    const { env, f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries)); ready(f);
    fs.unlinkSync(env.state.paths.pointer);
    advance(DAY);
    expect(boot(envOf()).facade.status().lockedReason).toBe('store_ambiguous');
    const e = envOf();
    chooseGeneration({ atomic: e.atomic, state: e.state, gen: 1, now: e.now, uptimeMs: e.uptimeMs, hrMs: e.hrMs });
    const g = boot(envOf()).facade;
    expect(g.pointer).toMatchObject({ gen: 1, prevGen: 2, fileStoreInitialized: 'unknown', presetsInitialized: 'unknown', pendingSettingsResync: true });
    expect(g.meta.archive.archivedAt).toBe(clock.t);
  });

  it('잠긴 저장소는 어떤 정리·세대·기록 연산으로도 파일을 바꾸지 않는다', () => {
    const { env } = openStore('encrypted');
    const lockedBoots = [
      () => boot(envOf(), { cryptoRoundTrip: () => false }), // crypto_unavailable
      () => { const k2 = makeStoreEnv({ dataDir, keyId: () => 'K2', clock: { now: () => clock.t, uptimeMs: () => clock.up, hrMs: () => clock.hr } }); return boot(k2); }, // key_changed
    ];
    for (const make of lockedBoots) {
      const before = tree(dataDir);
      const f = make().facade;
      advance(H, { reboot: true }); // 재부팅 관찰이 기록을 실제로 바꿀 수 있는 때에 부른다
      expect(f.meta.durability['gen-1:settings']?.confirmed).toBe(false);
      expect(f.mode).toBe('locked');
      const calls = [
        () => f.maintainPending(), () => f.archiveMaintenance({ archive: env.archive }), () => f.archiveMaintenance({ archive: env.archive, manual: true }),
        () => f.observeDurability(), () => f.recheckUnreadable(), () => f.gens.prepare(entries), () => f.gens.apply(2), () => f.gens.revert(),
        () => f.gens.settingsResynced(), () => f.gens.confirmReloaded(), () => f.gens.cleanupRetired(), () => f.gens.discardPrepared(1),
        () => f.gens.describe(), () => f.gens.canRetirePrevious(), () => f.migrateLegacy({ savedItems: [item('x')] }), () => f.migrationSnapshot(),
        () => f.saveItem(item('x')), () => f.deleteItem('item-1'), () => f.savePatient(synthPatient(9)), () => f.deletePatient('p-1'),
        () => f.saveAllPatients([]), () => f.saveAutosave({ patients: [] }), () => f.clearAutosave(), () => f.saveSettings({}), () => f.savePresets([]),
        () => f.saveNamed({ item: item('y'), patients: [] }), () => f.loadAllPatients(), () => f.loadItems(), () => f.loadPresets(),
      ];
      for (const c of calls) { try { c(); } catch { /* 거부 */ } }
      expect(tree(dataDir)).toEqual(before);
    }
  });

  it.each(['deletePatient', 'deleteItem', 'clearAutosave'])('전수 실패 주입 — %s: 옛 사본은 원래 자리나 지연 삭제함에 있고, 목록이 없는 환자를 가리키지 않으며, "지움" 기록은 옮긴 것에만', async (op) => {
    openStore('encrypted');
    const base = tree(dataDir);
    const [kind, id] = op === 'deletePatient' ? ['patients', 'p-2'] : op === 'deleteItem' ? ['saved', 'item-1'] : ['autosave', undefined];
    const key = id ? `${kind}/${id}` : kind;
    const call = (f) => (op === 'deletePatient' ? f.deletePatient(id) : op === 'deleteItem' ? f.deleteItem(id) : f.clearAutosave());
    const run = (fsImpl) => call(boot(envOf({ fs: fsImpl }), { startId: 'del' }).facade);
    const counter = createFaultFs({ rootDir: dataDir });
    run(counter.fs);
    const rel = envOf().openGen(1).relPathOf(kind, id).split(path.sep).join('/');
    for (const fault of enumerateFaults(counter.count())) {
      await yieldToWorker(); // 긴 동기 반복 사이에 작업자의 통신을 들여보낸다(시간 초과 방지)
      restoreFrom(base);
      try { run(createFaultFs({ rootDir: dataDir, fault }).fs); } catch { /* 끊김 */ }
      const label = `${op} ${JSON.stringify(fault)}`;
      const env = envOf();
      const g = boot(env, { startId: 'after' }).facade;
      const atHome = env.openGen(1).read(kind, id).state === 'ok';
      const pending = Object.keys(tree(path.join(dataDir, 'secure', 'gen-1', 'pending-delete'))).filter((p) => p.endsWith(`/${rel}`));
      expect(atHome !== (pending.length === 1), label).toBe(true); // 정확히 한 곳
      if (g.meta.userDeleted[`gen-1:${key}`]) expect(atHome, label).toBe(false);
      if (op === 'deletePatient') {
        g.loadAllPatients();
        expect(g.status().unresolved.filter((u) => u.reason === 'listed_missing'), label).toEqual([]);
      }
      // 끊긴 쓰기의 임시 파일은 지우지 않고 미해결(orphan_tmp)로 알린다(원칙 4)
      const reported = new Set(g.status().unresolved.filter((u) => u.reason === 'orphan_tmp').map((u) => u.detail));
      for (const t of Object.keys(tree(dataDir)).filter((k) => k.endsWith('.tmp'))) expect(reported.has(t.replace(/^secure\/gen-1\//, '')), `${label} ${t}`).toBe(true);
    }
  }, 120_000);
});

// ── 계획 세션 확인(R3 · R4 · R6) ───────────────────────────────────────────
describe('계획 세션 확인 — 세대 기록 · 하루 조건 · 작은 방어', () => {
  const entries = [{ kind: 'saved', id: 'imp-1', text: JSON.stringify(item('imp-1')) }, { kind: 'settings', text: '{"theme":"imported"}' }];
  const ready = (f) => { f.gens.settingsResynced(); f.gens.confirmReloaded(); };

  it('세대를 바꿀 때마다 그 세대의 재부팅 기록을 새로 시작한다 — 되돌린 직후(재부팅 전)에는 내려놓은 세대를 지우지 않는다', () => {
    let { f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries)); ready(f); // gen 2 · 직전 1
    f.gens.revert(); ready(f); // gen 1 · 직전 2
    advance(H, { reboot: true });
    f = boot(envOf()).facade; // gen-1 기록 확인됨
    expect(f.meta.durability['gen-1'].confirmed).toBe(true);
    f.gens.apply(f.gens.prepare(entries), { discardPrevious: true }); ready(f); // gen 3 · 직전 1 · 내려놓음 [2]
    f.gens.revert(); ready(f); // gen 1 · 직전 3 · 내려놓음 [2]
    expect(f.meta.durability['gen-1'].confirmed).toBe(false); // 가리키게 된 때부터 새로 센다
    advance(60_000); // 재부팅 없음
    const g = boot(envOf()).facade;
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-2'))).toBe(true);
    expect(g.pointer.retired).toEqual([2]);
  });

  it('지연 삭제함: 사용자 지움·자동저장 비우기 묶음도 옮긴 지 하루가 지나야 비운다(재부팅이 확인돼도)', () => {
    const { f } = openStore('encrypted');
    f.deleteItem('item-1');
    f.clearAutosave();
    advance(2 * H, { reboot: true });
    const r = boot(envOf()).facade.maintainPending();
    expect(r.purged).toEqual([]);
    expect(new Set(r.kept.map((k) => k.reason))).toEqual(new Set(['too_recent']));
    advance(DAY);
    expect(boot(envOf()).facade.maintainPending().purged.sort()).toEqual(['autosave', 'saved/item-1']);
  });

  it('내려놓은 세대를 지우다 실패하면 그 세대만 남기고(내려놓은 채) 시작은 끝난다', () => {
    const { f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries)); ready(f);
    f.gens.apply(f.gens.prepare(entries), { discardPrevious: true }); ready(f);
    advance(H, { reboot: true });
    const ff = createFaultFs({ rootDir: dataDir, fault: { kind: 'failWhere', match: (op, p) => op === 'rmSync' && p === 'secure/gen-1', code: 'EBUSY' } });
    const r = boot(envOf({ fs: ff.fs }));
    expect(r.facade.mode).toBe('encrypted');
    expect(r.facade.pointer.retired).toEqual([1]);
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1'))).toBe(true);
  });

  it('보관 목록의 키가 보관 폴더 밖을 가리키거나 형식이 틀리면 목록 전체를 읽지 못함으로 다룬다', () => {
    const { env } = openStore('encrypted');
    const m = env.archive.readManifest().manifest;
    const [k0] = Object.keys(m.items);
    for (const bad of ['plain-archive/../saved/item-1.json', 'saved/item-1.json', 'plain-archive/run-x/../../x.json', 'plain-archive\\run-x\\x.json', '/plain-archive/x.json', 'plain-archive/']) {
      fs.writeFileSync(env.archive.manifestPath, JSON.stringify({ v: 1, items: { ...m.items, [bad]: m.items[k0] } }));
      expect(env.archive.readManifest(), bad).toEqual({ state: 'unreadable', reason: 'shape' });
    }
  });

  it('지연 삭제 묶음의 재부팅 기록을 잃어도 묶음 기록의 두 기준으로 다시 만들고, 원천 ①만 줄어든 시작(시계를 뒤로)은 확인이 아니다', () => {
    const { env, f } = openStore('encrypted');
    f.deleteItem('item-1');
    const m = env.state.readMeta().meta;
    env.state.writeMeta({ ...m, durability: Object.fromEntries(Object.entries(m.durability).filter(([k]) => !k.startsWith('pending/'))) });
    clock.t += 2 * DAY; clock.up = 60_000; clock.hr += 2 * DAY; // ①만 줄어듦
    expect(boot(envOf()).facade.maintainPending().purged).toEqual([]); // 기록을 묶음에서 다시 만든다
    clock.t += H; clock.up += H; clock.hr += H;
    expect(boot(envOf()).facade.maintainPending().purged).toEqual([]);
    advance(H, { reboot: true }); // 두 원천 모두 줄어듦
    boot(envOf());
    expect(boot(envOf()).facade.maintainPending().purged).toEqual(['saved/item-1']);
  });

  it('잃은 묶음 기록을 되살릴 때 지금 값도 관찰해 적는다 — 되살린 시작에서 ①만, 다음 시작에서 ②만 줄면 확인이 아니다', () => {
    const { env, f } = openStore('encrypted');
    f.deleteItem('item-1'); // 묶음 기준 (10시간, 9시간)
    const m = env.state.readMeta().meta;
    env.state.writeMeta({ ...m, durability: Object.fromEntries(Object.entries(m.durability).filter(([k]) => !k.startsWith('pending/'))) });
    clock.t += 2 * DAY; clock.up = 60_000; clock.hr = 57 * H; // ①만 줄어듦
    expect(boot(envOf()).facade.maintainPending().purged).toEqual([]);
    clock.t += H; clock.up = 61 * 60_000; clock.hr = 60_000; // ②만 줄어듦(①은 직전보다 늘었다)
    expect(boot(envOf()).facade.maintainPending().purged).toEqual([]);
    clock.t += H; clock.up = 30_000; clock.hr = 30_000; // 진짜 재부팅 — 같은 간격에서 둘 다 직전보다 줄어듦
    expect(boot(envOf()).facade.maintainPending().purged).toEqual(['saved/item-1']);
  });

  it('①만 줄어든 관찰 뒤 기록을 잃고, 다음 시작에서 ②만 줄어도 확인이 아니다 — 되살린 시작은 확인하지 않고 지금 값을 직전 관찰로 둔다', () => {
    const { env, f } = openStore('encrypted');
    f.deleteItem('item-1'); // 묶음 기준 (10시간, 9시간)
    clock.t += 2 * DAY; clock.up = 60_000; clock.hr = 57 * H; // 시작 A: ①만 줄어듦(기록이 있다)
    expect(boot(envOf()).facade.maintainPending().purged).toEqual([]);
    const m = env.state.readMeta().meta;
    env.state.writeMeta({ ...m, durability: Object.fromEntries(Object.entries(m.durability).filter(([k]) => !k.startsWith('pending/'))) });
    clock.t += H; clock.up = 61 * 60_000; clock.hr = 60_000; // 시작 B: 기록을 잃은 뒤 ②만 줄어듦
    expect(boot(envOf()).facade.maintainPending().purged).toEqual([]);
    clock.t += H; clock.up = 30_000; clock.hr = 30_000; // 진짜 재부팅
    boot(envOf());
    expect(boot(envOf()).facade.maintainPending().purged).toEqual(['saved/item-1']);
  });

  it('묶음 기록의 항목 이유가 아는 값이 아니면 지우지도 되살리지도 않는다', () => {
    const { f } = openStore('encrypted');
    f.deleteItem('item-1');
    const root = path.join(dataDir, 'secure', 'gen-1', 'pending-delete');
    const [b] = fs.readdirSync(root);
    const bp = path.join(root, b, 'BATCH.json');
    const batch = JSON.parse(fs.readFileSync(bp, 'utf8'));
    batch.items[0].why = 'something_else';
    fs.writeFileSync(bp, JSON.stringify(batch));
    advance(2 * DAY, { reboot: true });
    const r = boot(envOf()).facade.maintainPending();
    expect(r).toMatchObject({ purged: [], restored: [] });
    expect(r.kept).toEqual([{ batch: b, reason: 'batch_unknown_why' }]);
    expect(fs.existsSync(path.join(root, b, 'saved', 'item-1.enc'))).toBe(true);
  });
});

describe('이관 스냅샷(10절)', () => {
  it('한 번에 전부 읽어 데이터 전체를 돌려준다', () => {
    const { f } = openStore('encrypted');
    expect(f.migrationSnapshot()).toMatchObject({ summary: { savedItemCount: 2, indexedPatientCount: 3, hasAutosave: true }, customPresets: [{ id: 'preset-1' }] });
  });
  it('읽는 도중 실패 하나가 전체를 막는다(일부만 내주지 않는다)', () => {
    const { env } = openStore('encrypted');
    fs.writeFileSync(env.openGen(1).pathOf('patients', 'p-2'), 'garbage');
    const f = boot(envOf()).facade;
    const s = f.migrationSnapshot();
    expect(s).toMatchObject({ blocked: true, reason: 'store_unresolved', savedItems: [], indexedPatients: [] });
  });
});

describe('메타를 읽지 못할 때(3절)', () => {
  it('보수적인 빈 값으로 다시 만들되, 읽지 못한 파일은 덮지 않고 옆으로 옮겨 둔다', () => {
    const { env } = openStore('encrypted');
    fs.writeFileSync(env.state.paths.meta, '{ broken');
    const r = boot(envOf());
    expect(r.facade.mode).toBe('encrypted');
    expect(r.facade.meta.verified).toEqual({});
    const aside = Object.keys(tree(dataDir)).filter((k) => k.startsWith('store-meta.unreadable-'));
    expect(aside).toHaveLength(1);
    expect(fs.readFileSync(path.join(dataDir, aside[0]), 'utf8')).toBe('{ broken');
  });
  it('옆으로 옮기지 못하면 덮어쓰지 않고 잠근다', () => {
    const { env } = openStore('encrypted');
    fs.writeFileSync(env.state.paths.meta, '{ broken');
    const ff = createFaultFs({ rootDir: dataDir, fault: { kind: 'failWhere', match: (op, p, to) => op === 'renameSync' && p === 'store-meta.json' && String(to).startsWith('store-meta.unreadable-'), code: 'EPERM' } });
    const r = boot(envOf({ fs: ff.fs }));
    expect(r.facade.status()).toMatchObject({ mode: 'locked', lockedReason: 'state_unreadable' });
    expect(fs.readFileSync(env.state.paths.meta, 'utf8')).toBe('{ broken');
  });
});

describe('평문 유지 모드(결정 1)', () => {
  it('같은 엄격 읽기와 미해결 규칙을 쓴다', () => {
    const { f } = openStore('plain');
    fs.writeFileSync(path.join(dataDir, 'saved', 'item-2.json'), '{ broken');
    expect(f.loadItems().map((i) => i.id)).toEqual(['item-1']);
    expect(f.status().unresolved).toEqual([expect.objectContaining({ kind: 'saved', id: 'item-2', reason: 'source_unreadable' })]);
    expect(() => f.saveItem(item('item-2'))).toThrow('STORE_BLOCKED:unresolved');
  });
  it('지우기도 지연 삭제함(평문 모드는 wr-eval-data\\pending-delete)', () => {
    const { f } = openStore('plain');
    f.deleteItem('item-1');
    expect(Object.keys(tree(path.join(dataDir, 'pending-delete'))).some((p) => p.endsWith('saved/item-1.json'))).toBe(true);
  });
  it('암호화본이 한 번 정본이 된 PC는 평문으로 열지 않는다', () => {
    openStore('encrypted');
    const r = boot(envOf(), { cryptoRoundTrip: () => false });
    expect(r.facade.status()).toMatchObject({ mode: 'locked', lockedReason: 'crypto_unavailable' });
    expect(() => r.facade.loadItems()).toThrow('STORE_BLOCKED:locked');
  });
});

describe('구간 B 최종 확인 — 직전 세대 정리의 근거 · 세대 번호 · 직전 상태가 있을 때의 고르기', () => {
  const entries = [{ kind: 'saved', id: 'imp-1', text: JSON.stringify(item('imp-1')) }, { kind: 'settings', text: '{"theme":"imported"}' }];
  const ready = (f) => { f.gens.settingsResynced(); f.gens.confirmReloaded(); };
  const { listCandidates } = require('../main/fs/storeLocked.js');

  it('U2: 사용자가 확인한 적용도 지금 세대가 온전할 때만 직전 세대를 내려놓는다', () => {
    const { env, f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries)); ready(f); // gen 2 · 직전 1
    fs.writeFileSync(env.openGen(2).pathOf('settings'), 'garbage'); // 지금 세대가 온전하지 않다
    const n = f.gens.prepare(entries);
    expect(() => f.gens.apply(n, { discardPrevious: true })).toThrow('STORE_BLOCKED:current_not_intact');
    expect(f.pointer).toMatchObject({ gen: 2, prevGen: 1, retired: [] });
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1'))).toBe(true);
  });

  it('U2: 지금 세대의 항목이 통째로 사라졌으면(직전 세대에는 있음) 재부팅이 확인돼도 직전 세대 정리의 근거가 아니다', () => {
    const { env, f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries)); ready(f); // gen 2 · 직전 1(옛 데이터)
    advance(H, { reboot: true });
    const g = boot(envOf()).facade;
    expect(g.gens.canRetirePrevious()).toEqual({ ok: true });
    fs.rmSync(path.join(env.state.paths.genDir(2), 'saved'), { recursive: true, force: true });
    fs.rmSync(env.openGen(2).pathOf('settings'));
    expect(g.gens.canRetirePrevious()).toEqual({ ok: false, reason: 'current_empty' });
    expect(() => g.gens.apply(g.gens.prepare(entries))).toThrow('STORE_BLOCKED:previous_exists');
    advance(15 * DAY, { reboot: true });
    const h = boot(envOf()).facade;
    expect(h.retirePreviousIfDue()).toMatchObject({ reason: 'due_once' });
    advance(60_000);
    expect(h.retirePreviousIfDue()).toEqual({ retired: null, reason: 'current_empty' });
    expect(h.pointer.prevGen).toBe(1);
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1'))).toBe(true);
  });

  it('U3: 가장 큰 번호의 세대를 지운 뒤에도 그 번호를 다시 쓰지 않는다(메타에 남은 그 범위의 기록이 새 세대의 근거가 되지 않게)', () => {
    const { f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries)); ready(f); // gen 2 · 직전 1
    f.gens.revert(); ready(f); // gen 1 · 직전 2
    expect(f.gens.discardPrevious(2)).toBe(2);
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-2'))).toBe(false);
    expect(Object.keys(f.meta.durability).some((k) => k.startsWith('gen-2'))).toBe(true);
    expect(f.gens.prepare(entries)).toBe(3);
  });

  it('U4: 직전 상태가 있는 PC에서 포인터가 옛 값으로 돌아가도(ACTIVE 셋) 지금 것 / 새로 적용한 것 가운데 고를 수 있다', () => {
    const { env, f } = openStore('encrypted');
    f.gens.apply(f.gens.prepare(entries)); ready(f); // gen 2 · 직전 1
    const old = fs.readFileSync(env.state.paths.pointer);
    f.gens.apply(f.gens.prepare(entries), { discardPrevious: true }); // gen 3 · 직전 2 · 내려놓음 [1]
    fs.writeFileSync(env.state.paths.pointer, old); // 포인터가 옛 값(gen 2 · 직전 1)으로
    expect(boot(envOf()).facade.status().lockedReason).toBe('store_ambiguous');
    const e = envOf();
    expect(listCandidates({ state: e.state, atomic: e.atomic, fs }).map((c) => [c.gen, c.current])).toEqual([[2, true], [3, false]]);
    expect(() => chooseGeneration({ state: e.state, gen: 1, now: e.now, uptimeMs: e.uptimeMs, hrMs: e.hrMs })).toThrow('STORE_BLOCKED:not_candidate');
    // 새것을 고르면 적용이 쓰려던 포인터와 같다
    expect(chooseGeneration({ state: e.state, gen: 3, now: e.now, uptimeMs: e.uptimeMs, hrMs: e.hrMs })).toEqual({ gen: 3, prevGen: 2 });
    let g = boot(envOf()).facade;
    expect(g.pointer).toMatchObject({ gen: 3, prevGen: 2, retired: [1] });
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-1'))).toBe(true); // 바로 지우지 않는다
    // 다시 옛 포인터로 — 이번에는 지금 것을 고른다: 새것은 지우지 않고 내려놓은 목록으로, 직전 상태는 그대로
    fs.writeFileSync(env.state.paths.pointer, old);
    const e2 = envOf();
    expect(chooseGeneration({ state: e2.state, gen: 2, now: e2.now, uptimeMs: e2.uptimeMs, hrMs: e2.hrMs })).toEqual({ gen: 2, prevGen: 1 });
    g = boot(envOf()).facade;
    expect(g.mode).toBe('encrypted');
    expect(g.pointer).toMatchObject({ gen: 2, prevGen: 1, retired: [3] });
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-3'))).toBe(true);
  });
});

void defaultPointer;
