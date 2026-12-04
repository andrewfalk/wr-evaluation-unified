// 독립형 저장소의 주기 작업 · 정합 검사 · 보관본 삭제 · 직전 세대 정리 · 관리 밖 평문 지연 삭제함 · 저장소 잠금 넘겨받기
// (REFACTORING_ROADMAP Phase 3 P3-24c-1 — 구간 B 계획 6절 · 8절 "직전 세대의 정리" · 위험 15 · 위험 16). 픽스처는 지어낸 값이다.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { openStandaloneStore } = require('../main/fs/storeFacade.js');
const { acquireStoreLock } = require('../main/fs/plainMigration.js');
const { makeStoreEnv, writeLegacyFixture, ageLeftoverLocks } = require('../../scripts/lib/storeFixture.cjs');

const DAY = 24 * 60 * 60 * 1000;
let tmp;
let dataDir;
let clk;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-maint-'));
  dataDir = path.join(tmp, 'wr-eval-data');
  fs.mkdirSync(dataDir);
  clk = { t: Date.UTC(2026, 11, 1, 9, 0, 0), up: 50_000_000, hr: 50_000_000 };
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

const env0 = () => makeStoreEnv({ dataDir, clock: { now: () => clk.t, uptimeMs: () => clk.up, hrMs: () => clk.hr } });
function boot(env, o = {}) {
  ageLeftoverLocks(dataDir);
  return openStandaloneStore({
    atomic: env.atomic, fs: env.fs, state: env.state, plain: env.plain, openGen: env.openGen, archive: env.archive,
    encryptString: env.ss.encryptString, decryptString: env.ss.decryptString,
    cryptoRoundTrip: o.cryptoRoundTrip ?? (() => true), localStateKeyOnDisk: () => true,
    isPidAlive: () => false, pid: 4242, startId: o.startId ?? 'run-A', now: env.now, uptimeMs: env.uptimeMs, hrMs: env.hrMs,
  });
}
/** 시간이 흐른다(같은 부팅 — 두 가동 시간도 함께 는다) */
const advance = (ms) => { clk.t += ms; clk.up += ms; clk.hr += ms; };
/** 재부팅 — 두 가동 시간이 함께 처음부터 다시 센다 */
const reboot = (afterMs = 60 * 60 * 1000) => { clk.t += afterMs; clk.up = 5_000; clk.hr = 5_000; };
const archiveFiles = () => {
  const out = [];
  const walk = (d) => { for (const n of fs.readdirSync(d)) { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) walk(p); else if (n !== 'manifest.json') out.push(p); } };
  const root = path.join(dataDir, 'plain-archive');
  if (fs.existsSync(root)) walk(root);
  return out;
};

describe('주기 작업(6절 — 창을 만든 직후 1회 + 6시간마다)', () => {
  it('잠김이나 쓰기 관문이 닫혀 있으면 하지 않는다', () => {
    const env = env0();
    fs.writeFileSync(path.join(dataDir, 'store-pointer.json'), '{ broken');
    const locked = boot(env).facade;
    expect(locked.mode).toBe('locked');
    expect(locked.maintenance()).toEqual({ ran: false, errors: [] });
  });

  it('정합 검사를 한다 — 이전 뒤 옛 경로에 새로 생긴 평문은 미해결(stray_plain)로, 상태의 요약도 새로 센다', () => {
    writeLegacyFixture(dataDir, { patients: 2, items: 1 });
    const env = env0();
    const f = boot(env).facade;
    expect(f.mode).toBe('encrypted');
    const before = f.status();
    expect(before.archive.items).toBe(archiveFiles().length);
    expect(before.archive.deleteAfter).toBe(before.archive.archivedAt + 14 * DAY);
    expect(before.plainPending).toEqual({ batches: 0 });
    fs.writeFileSync(path.join(dataDir, 'saved', 'item-new.json'), JSON.stringify({ id: 'item-new', name: '이전 뒤 생김', savedAt: '2026-12-01T00:00:00.000Z', patients: [] }));
    const out = f.maintenance();
    expect(out.ran).toBe(true);
    expect(out.errors).toEqual([]);
    expect(f.status().unresolved).toEqual([expect.objectContaining({ kind: 'saved', id: 'item-new', reason: 'stray_plain' })]);
  });

  it('보관본 자동 삭제: 14일 · 재부팅 확인 · 서로 다른 두 번의 검사 뒤에만 지운다', () => {
    writeLegacyFixture(dataDir, { patients: 2, items: 1 });
    const env = env0();
    const f = boot(env).facade;
    const n = archiveFiles().length;
    expect(n).toBeGreaterThan(0);
    f.maintenance();
    expect(archiveFiles()).toHaveLength(n); // 14일 전
    reboot(15 * DAY);
    const first = f.maintenance();
    expect(first.archive.deleted).toEqual([]); // 기한 경과를 한 번만 봤다
    expect(archiveFiles()).toHaveLength(n);
    advance(6 * 60 * 60 * 1000);
    const second = f.maintenance();
    expect(second.archive.deleted).toHaveLength(n);
    expect(archiveFiles()).toHaveLength(0);
    expect(f.status().archive.items).toBe(0);
  });

  it('보관본 자동 삭제: 재부팅이 확인되지 않으면 14일이 지나도 지우지 않는다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    const f = boot(env0()).facade;
    const n = archiveFiles().length;
    advance(15 * DAY);
    f.maintenance();
    advance(6 * 60 * 60 * 1000);
    const r = f.maintenance();
    expect(r.archive.deleted).toEqual([]);
    expect(archiveFiles()).toHaveLength(n);
  });

  it('보관 목록을 읽지 못하면 옮기지도 지우지도 않고, 요약에 알린다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    const f = boot(env0()).facade;
    const n = archiveFiles().length;
    fs.writeFileSync(path.join(dataDir, 'plain-archive', 'manifest.json'), '{ broken');
    reboot(15 * DAY);
    f.maintenance();
    advance(6 * 60 * 60 * 1000);
    const out = f.maintenance();
    expect(out.archive.kept).toEqual([{ key: '*', reason: 'manifest_unreadable' }]);
    expect(archiveFiles()).toHaveLength(n);
    expect(f.status().archive.unreadable).toBe(true);
  });

  it('한 단계가 예외로 끝나도 다음 단계는 하고, 실패는 돌려준다(주기 작업이 메인 프로세스를 끊지 않는다)', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    const env = env0();
    const f = boot(env).facade;
    env.archive.readManifest = () => { throw Object.assign(new Error('io'), { code: 'EIO' }); };
    const out = f.maintenance();
    expect(out.ran).toBe(true);
    expect(out.errors).toEqual(['integrity:EIO', 'archive:EIO', 'summary:EIO']);
    expect(out.pending).toEqual({ purged: [], restored: [], kept: [] }); // 정합 검사 뒤 단계도 했다
    expect(out.previous).toEqual({ retired: null, reason: 'not_applicable' });
  });
});

describe('직전 세대의 정리(8절 — 14일 뒤 자동, 확인받는 것 B)', () => {
  /** 새 세대를 준비·적용하고 쓰기를 연다(가져오기 흉내) */
  function switchToNewGen(f) {
    const text = JSON.stringify({ id: 'item-g2', name: '가져온 것', savedAt: '2026-12-01T00:00:00.000Z', patients: [] });
    const n = f.gens.prepare([{ kind: 'saved', id: 'item-g2', text }]);
    f.gens.apply(n);
    f.gens.settingsResynced();
    f.gens.confirmReloaded();
    return n;
  }

  it('14일 · 시계가 뒤로 가지 않음 · 두 번의 검사 · 지금 세대의 재부팅 확인 뒤에만 내려놓고, 지우기는 다음 시작이 한다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    const env = env0();
    let f = boot(env).facade;
    const n = switchToNewGen(f);
    expect(f.pointer).toMatchObject({ gen: n, prevGen: 1 });
    expect(f.maintenance().previous).toEqual({ retired: null, reason: 'not_due' });
    advance(15 * DAY);
    expect(f.maintenance().previous).toEqual({ retired: null, reason: 'due_once' });
    advance(60 * 60 * 1000);
    // 기한 경과는 두 번 봤지만 지금 세대의 재부팅이 확인되지 않았다
    expect(f.maintenance().previous).toEqual({ retired: null, reason: 'current_not_durable' });
    reboot();
    expect(f.maintenance().previous).toEqual({ retired: 1 });
    expect(f.pointer).toMatchObject({ gen: n, prevGen: null, retired: [1] });
    expect(fs.existsSync(env.state.paths.genDir(1))).toBe(true); // 이번 실행에서는 지우지 않는다
    expect(f.gens.cleanupRetired()).toEqual({ deleted: [], kept: [{ gen: 1, reason: 'retired_this_run' }] });
    expect(fs.existsSync(env.state.paths.genDir(1))).toBe(true);
    f = boot(env, { startId: 'run-B' }).facade;
    expect(f.pointer.retired).toEqual([]);
    expect(fs.existsSync(env.state.paths.genDir(1))).toBe(false);
  });

  it('시계가 뒤로 가면 앞의 관찰을 믿지 않는다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    const f = boot(env0()).facade;
    switchToNewGen(f);
    advance(15 * DAY);
    expect(f.maintenance().previous.reason).toBe('due_once');
    clk.t -= 2 * DAY;
    expect(f.maintenance().previous.reason).toBe('clock_back');
    expect(f.meta.prevGenRetire.dueObservedAt).toEqual([]);
  });

  it('지금 세대가 온전하지 않으면(미해결) 내려놓지 않는다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    const f = boot(env0()).facade;
    switchToNewGen(f);
    reboot(15 * DAY);
    f.maintenance();
    advance(60 * 60 * 1000);
    fs.writeFileSync(path.join(dataDir, 'saved', 'item-stray.json'), JSON.stringify({ id: 'item-stray', name: 'x', savedAt: '2026-12-01T00:00:00.000Z', patients: [] }));
    expect(f.maintenance().previous).toEqual({ retired: null, reason: 'current_not_intact' });
    expect(f.pointer.prevGen).toBe(1);
  });
});

describe('관리 밖 평문 지연 삭제함(위험 15)', () => {
  it('평문 모드에서 생긴 지연 삭제 묶음은 암호화 뒤 상태에 보이고, 확인 창에 보인 묶음만 지운다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 2 });
    const env = env0();
    const p = boot(env, { cryptoRoundTrip: () => false }).facade;
    expect(p.mode).toBe('plain');
    expect(() => p.plainPendingBatches()).toThrow('STORE_BLOCKED:plain_mode'); // 평문 모드에서는 저장소가 관리한다
    p.deleteItem('item-1');
    const [batch] = fs.readdirSync(env.state.paths.plainPendingDir);
    expect(Object.keys(p.meta.durability)).toContain(`pending/plain/${batch}`);
    const f = boot(env, { startId: 'run-B' }).facade;
    expect(f.mode).toBe('encrypted');
    expect(f.status().plainPending).toEqual({ batches: 1 });
    const shown = f.plainPendingBatches();
    expect(shown).toEqual([batch]);
    // 확인 창이 떠 있는 사이 생긴 묶음은 지우지 않는다
    fs.mkdirSync(path.join(env.state.paths.plainPendingDir, 'later'));
    const r = f.deletePlainPending(shown);
    expect(r).toEqual({ deleted: [batch], kept: [] });
    expect(fs.readdirSync(env.state.paths.plainPendingDir)).toEqual(['later']);
    expect(Object.keys(f.meta.durability)).not.toContain(`pending/plain/${batch}`);
    expect(f.status().plainPending).toEqual({ batches: 1 });
  });
});

describe('저장소 잠금 넘겨받기(위험 16)', () => {
  const crypto = require('crypto');
  const lockPath = () => path.join(dataDir, 'store.lock');
  const claimOf = (content) => `${lockPath()}.reclaim-${crypto.createHash('sha256').update(content).digest('hex').slice(0, 16)}-0`;
  const take = (o) => acquireStoreLock({ atomic: env0().atomic, fs, lockPath: lockPath(), pid: 100, isPidAlive: () => true, packaged: true, ...o });

  it('잠금에 쓴 프로세스의 종류를 적는다(패키지 p · 개발 d)', () => {
    const a = take();
    expect(fs.readFileSync(lockPath(), 'utf8')).toMatch(/^100:p:[a-z0-9]+$/);
    a.release();
    const b = take({ packaged: false });
    expect(fs.readFileSync(lockPath(), 'utf8')).toMatch(/^100:d:[a-z0-9]+$/);
    b.release();
  });

  it('살아 있는 다른 pid: 단일 실행 잠금을 쥔 실행은 패키지된 실행이 쓴 잠금만 넘겨받는다 — 개발 실행이 쓴 것 · 옛 형식은 바쁨', () => {
    fs.writeFileSync(lockPath(), '200:p:abc');
    expect(take().acquired).toBe(false); // 단일 실행 잠금 없음
    const r = take({ ownsUserData: true });
    expect(r.acquired).toBe(true);
    expect(fs.readFileSync(lockPath(), 'utf8')).toMatch(/^100:p:/);
    r.release();
    expect(fs.existsSync(lockPath())).toBe(false);
    for (const other of ['200:d:abc', '200:abc']) {
      fs.writeFileSync(lockPath(), other);
      expect(take({ ownsUserData: true }).acquired, other).toBe(false);
    }
    // 그 pid가 끝났으면 종류와 관계없이 넘겨받는다(기존 규칙)
    fs.writeFileSync(lockPath(), '200:d:abc');
    expect(take({ ownsUserData: true, isPidAlive: () => false }).acquired).toBe(true);
  });

  it('넘겨받는 동안의 표식에도 쓴 프로세스의 종류를 적는다', () => {
    fs.writeFileSync(lockPath(), '200:p:abc');
    for (const [packaged, kind] of [[true, 'p'], [false, 'd']]) {
      const written = [];
      const recFs = { ...fs, writeSync: (fd, data, ...rest) => { written.push(String(data)); return fs.writeSync(fd, data, ...rest); } };
      const r = take({ fs: recFs, packaged, isPidAlive: () => false });
      expect(r.acquired).toBe(true);
      expect(written).toContain(`100:${kind}`);
      r.release();
      fs.writeFileSync(lockPath(), '200:p:abc');
    }
  });

  it('넘겨받기 표식도 같다 — 패키지된 실행의 표식만 넘어가고, 개발 실행·옛 형식의 살아 있는 표식은 바쁨', () => {
    for (const [claimText, expected] of [['300:p', true], ['300:d', false], ['300', false]]) {
      fs.writeFileSync(lockPath(), '200:p:abc');
      fs.writeFileSync(claimOf('200:p:abc'), claimText);
      expect(take({ isPidAlive: (p) => p === 300 }).acquired, claimText).toBe(false);
      expect(take({ isPidAlive: (p) => p === 300, ownsUserData: true }).acquired, claimText).toBe(expected);
      fs.rmSync(claimOf('200:p:abc'), { force: true });
    }
  });

  it('내용이 없는(만드는 중일 수 있는) 잠금·표식은 단일 실행 잠금이 있어도 나이로만 본다', () => {
    fs.writeFileSync(lockPath(), '');
    expect(take({ ownsUserData: true, now: () => Date.now() }).acquired).toBe(false);
    expect(take({ ownsUserData: true, now: () => Date.now() + 60_000 }).acquired).toBe(true);
    fs.writeFileSync(lockPath(), '200:p:abc');
    fs.writeFileSync(claimOf('200:p:abc'), '');
    expect(take({ ownsUserData: true, isPidAlive: () => false, now: () => Date.now() }).acquired).toBe(false);
    expect(take({ ownsUserData: true, isPidAlive: () => false, now: () => Date.now() + 60_000 }).acquired).toBe(true);
  });
});

describe('멈춤 ② 확인(T7 — 바로 지우기와 쓰기 관문)', () => {
  it('쓰기 관문이 닫혀 있으면 보관본 바로 지우기 · 평문 지연 삭제함 지우기를 하지 않는다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    const env = env0();
    boot(env);
    const p = JSON.parse(fs.readFileSync(path.join(dataDir, 'store-pointer.json'), 'utf8'));
    fs.writeFileSync(path.join(dataDir, 'store-pointer.json'), JSON.stringify({ ...p, pendingSettingsResync: true }));
    const f = boot(env, { startId: 'run-G' }).facade;
    expect(f.gate).toBe('closed');
    expect(() => f.archiveMaintenance({ archive: env.archive, manual: true })).toThrow('STORE_BLOCKED:write_gate');
    expect(() => f.deletePlainPending([])).toThrow('STORE_BLOCKED:write_gate');
    expect(f.archiveMaintenance({ archive: env.archive })).toMatchObject({ deleted: [] }); // 자동은 판정만(주기 작업은 관문에서 이미 멈춘다)
  });
});
