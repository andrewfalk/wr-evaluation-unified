// 독립형 AI API 키 저장소(REFACTORING_ROADMAP Phase 3 P3-25a — 구간 B 계획 7절 · M5). 키 값은 지어낸 값이다(실제 키 아님).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { openStandaloneStore } = require('../main/fs/storeFacade.js');
const { createAiKeyStore, STATE_FIELD } = require('../main/secrets/aiKeyStore.js');
const { makeStoreEnv, writeLegacyFixture, ageLeftoverLocks } = require('../../scripts/lib/storeFixture.cjs');

const K1 = 'test-key-one';
const K2 = 'test-key-two';
let tmp;
let dataDir;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-aikey-'));
  dataDir = path.join(tmp, 'wr-eval-data');
  fs.mkdirSync(dataDir);
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

function open(o = {}) {
  ageLeftoverLocks(dataDir);
  const env = makeStoreEnv({ dataDir });
  const r = openStandaloneStore({
    atomic: env.atomic, fs: env.fs, state: env.state, plain: env.plain, openGen: env.openGen, archive: env.archive,
    encryptString: env.ss.encryptString, decryptString: env.ss.decryptString,
    cryptoRoundTrip: o.cryptoRoundTrip ?? (() => true), localStateKeyOnDisk: () => true,
    isPidAlive: () => false, pid: 4242, startId: 'run-A', now: env.now, uptimeMs: env.uptimeMs, hrMs: env.hrMs,
  });
  const facade = r.facade;
  const keys = createAiKeyStore({ getFacade: () => facade, state: env.state, atomic: env.atomic, encryptString: env.ss.encryptString, decryptString: env.ss.decryptString });
  return { env, facade, keys };
}
const secretsFile = () => path.join(dataDir, 'secure', 'secrets.enc');
const settingsFile = () => path.join(dataDir, 'settings.json');

describe('암호화 모드 — secure\\secrets.enc', () => {
  it('정하기 · 지우기: 상태만 보이고 값은 보이지 않는다 · 파일에 평문 키가 없다', () => {
    const { keys } = open();
    expect(keys.status()).toEqual({ available: true, mode: 'encrypted', keys: { gemini: { state: 'unset' }, claude: { state: 'unset' } } });
    keys.set('gemini', K1);
    expect(keys.status().keys).toEqual({ gemini: { state: 'set' }, claude: { state: 'unset' } });
    expect(JSON.stringify(keys.status())).not.toContain(K1);
    expect(fs.readFileSync(secretsFile(), 'utf8')).not.toContain(K1);
    expect(JSON.parse(fs.readFileSync(secretsFile(), 'utf8'))).toMatchObject({ v: 1, enc: 'safeStorage' });
    expect(keys.getKey('gemini')).toBe(K1);
    keys.clear('gemini');
    expect(keys.status().keys.gemini).toEqual({ state: 'cleared' });
    expect(keys.getKey('gemini')).toBeNull();
  });

  it('잘못된 키 · 업체는 거부한다(헤더에 들어가는 값)', () => {
    const { keys } = open();
    for (const bad of ['', ' ', 'a b', 'x\u0001', 'x'.repeat(513), 42, null]) expect(() => keys.set('gemini', bad), String(bad)).toThrow('STORE_BLOCKED:bad_key');
    expect(() => keys.set('openai', K1)).toThrow('STORE_BLOCKED:bad_provider');
    expect(fs.existsSync(secretsFile())).toBe(false);
  });

  it('키 파일을 읽지 못하면 빈 키로 숨기지 않고 알리며, 덮어쓰지 않는다', () => {
    const { keys } = open();
    keys.set('claude', K1);
    fs.writeFileSync(secretsFile(), '{ broken');
    expect(keys.status()).toMatchObject({ available: true, unreadable: true, reason: 'secrets_unreadable' });
    expect(() => keys.set('gemini', K2)).toThrow('STORE_BLOCKED:secrets_unreadable');
    expect(() => keys.getKey('claude')).toThrow('STORE_BLOCKED:secrets_unreadable');
    expect(fs.readFileSync(secretsFile(), 'utf8')).toBe('{ broken');
  });

  it('미해결이 있어도 쓴다(키는 세대 밖) · 잠겼으면 거부한다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    const a = open();
    fs.writeFileSync(path.join(dataDir, 'saved', 'item-z.json'), JSON.stringify({ id: 'item-z', name: 'x', savedAt: '2026-12-01T00:00:00.000Z', patients: [] }));
    a.facade.integrityCheck();
    expect(a.facade.status().unresolved.length).toBeGreaterThan(0);
    a.keys.set('gemini', K1);
    expect(a.keys.getKey('gemini')).toBe(K1);
    fs.writeFileSync(path.join(dataDir, 'store-pointer.json'), '{ broken');
    const b = open();
    expect(b.facade.mode).toBe('locked');
    expect(b.keys.status()).toEqual({ available: false, reason: 'locked' });
    expect(() => b.keys.set('gemini', K2)).toThrow('STORE_BLOCKED:locked');
  });

  it('옛 키 들이기: 상태가 unset인 키만 — localStorage 값이 먼저, 없으면 이전 때 복사된 settings.enc 값 · set·cleared는 덮지 않는다 · 빈 값은 지우지 않는다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1, extra: (d) => fs.writeFileSync(path.join(d, 'settings.json'), JSON.stringify({ theme: 'dark', geminiApiKey: 'file-gemini', claudeApiKey: 'file-claude' })) });
    const { keys } = open();
    keys.set('claude', K2); // 이미 정함
    const r = keys.adoptLegacy({ gemini: '', claude: 'local-claude' });
    expect(r.adopted).toEqual(['gemini']); // gemini는 localStorage가 비어 파일 값, claude는 이미 set이라 그대로
    expect(keys.getKey('gemini')).toBe('file-gemini');
    expect(keys.getKey('claude')).toBe(K2);
    keys.clear('gemini');
    expect(keys.adoptLegacy({ gemini: 'local-gemini' }).adopted).toEqual([]); // 사용자가 지운 키는 다시 들이지 않는다
    expect(keys.status().keys.gemini).toEqual({ state: 'cleared' });
  });

  it('옛 키 들이기: localStorage 값이 파일 값보다 먼저다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1, extra: (d) => fs.writeFileSync(path.join(d, 'settings.json'), JSON.stringify({ geminiApiKey: 'file-gemini' })) });
    const { keys } = open();
    expect(keys.adoptLegacy({ gemini: 'local-gemini' }).adopted).toEqual(['gemini']);
    expect(keys.getKey('gemini')).toBe('local-gemini');
  });
});

describe('평문 유지 모드 — settings.json의 기존 두 칸이 정본', () => {
  it('키 값과 상태를 설정 파일 한 번의 쓰기로 — 다른 칸은 그대로, 새 평문 파일을 만들지 않는다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1, extra: (d) => fs.writeFileSync(path.join(d, 'settings.json'), JSON.stringify({ theme: 'dark', fontSize: 'large' })) });
    const { facade, keys } = open({ cryptoRoundTrip: () => false });
    expect(facade.mode).toBe('plain');
    keys.set('claude', K1);
    const s = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    expect(s).toMatchObject({ theme: 'dark', fontSize: 'large', claudeApiKey: K1, [STATE_FIELD]: { gemini: 'unset', claude: 'set' } });
    expect(fs.existsSync(secretsFile())).toBe(false);
    keys.clear('claude');
    const s2 = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    expect(s2).not.toHaveProperty('claudeApiKey');
    expect(s2[STATE_FIELD]).toEqual({ gemini: 'unset', claude: 'cleared' });
    expect(s2.theme).toBe('dark');
  });

  it('옛 키 들이기: 파일 값(상태 칸 없음 = unset)을 상태 set으로 확정한다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1, extra: (d) => fs.writeFileSync(path.join(d, 'settings.json'), JSON.stringify({ geminiApiKey: 'file-gemini' })) });
    const { keys } = open({ cryptoRoundTrip: () => false });
    expect(keys.status().keys.gemini).toEqual({ state: 'unset' });
    expect(keys.adoptLegacy({}).adopted).toEqual(['gemini']);
    expect(keys.status().keys.gemini).toEqual({ state: 'set' });
    expect(keys.getKey('gemini')).toBe('file-gemini');
  });

  it('설정 파일을 읽지 못하면 쓰지 않고 거부한다(빈 값으로 덮지 않는다)', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    const { keys } = open({ cryptoRoundTrip: () => false });
    fs.writeFileSync(settingsFile(), '{ broken');
    expect(() => keys.set('gemini', K1)).toThrow('STORE_BLOCKED:settings_unreadable');
    expect(fs.readFileSync(settingsFile(), 'utf8')).toBe('{ broken');
    expect(keys.status()).toMatchObject({ unreadable: true, reason: 'settings_unreadable' });
  });
});

describe('평문 → 암호화 전환(#587 검토)', () => {
  it('평문에서 정한 set · cleared 상태와 값을 이어받는다 — 옛 키 들이기가 덮거나 되살리지 않는다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1, extra: (d) => fs.writeFileSync(path.join(d, 'settings.json'), JSON.stringify({ theme: 'dark', claudeApiKey: 'old-claude' })) });
    const p = open({ cryptoRoundTrip: () => false });
    expect(p.facade.mode).toBe('plain');
    p.keys.set('gemini', 'new-gemini');
    p.keys.clear('claude');
    const e = open(); // 암호화를 쓸 수 있게 됐다 — 이전
    expect(e.facade.mode).toBe('encrypted');
    expect(fs.existsSync(secretsFile())).toBe(false);
    expect(e.keys.status().keys).toEqual({ gemini: { state: 'set' }, claude: { state: 'cleared' } });
    expect(e.keys.getKey('gemini')).toBe('new-gemini');
    expect(e.keys.adoptLegacy({ gemini: 'old-local-gemini', claude: 'old-local-claude' }).adopted).toEqual([]);
    expect(e.keys.getKey('gemini')).toBe('new-gemini');
    expect(e.keys.getKey('claude')).toBeNull();
    e.keys.set('claude', 'fresh-claude'); // 처음 쓸 때 이어받은 상태를 secrets.enc로
    expect(e.keys.status().keys).toEqual({ gemini: { state: 'set' }, claude: { state: 'set' } });
    expect(fs.readFileSync(secretsFile(), 'utf8')).not.toContain('new-gemini');
  });
});

describe('localStorage 사본을 지워도 되는가(P3-25b — 원칙 4)', () => {
  it('저장된 값과 같은 사본은 그 쓰기의 재부팅이 확인된 뒤에만 지워도 된다 · 다른 값 · 지운 키의 값은 leftover', () => {
    const { facade, keys } = open();
    keys.adoptLegacy({ gemini: 'local-g' });
    expect(keys.adoptLegacy({ gemini: 'local-g' })).toMatchObject({ adopted: [], removable: [], leftover: [] }); // 재부팅 확인 전
    // 재부팅이 확인됐다(기록을 확인됨으로) — 쓴 지 하루가 지나기 전에는 아직 아니다(원칙 4 — U5)
    const m = facade.meta;
    const rec = m.durability['secrets/gemini'];
    facade._reload(facade.pointer, { ...m, durability: { ...m.durability, 'secrets/gemini': { ...rec, confirmed: true } } });
    expect(keys.adoptLegacy({ gemini: 'local-g' })).toMatchObject({ removable: [], leftover: [] });
    facade._reload(facade.pointer, { ...m, durability: { ...m.durability, 'secrets/gemini': { ...rec, confirmed: true, wallAt: rec.wallAt - 24 * 3600_000 } } });
    expect(keys.adoptLegacy({ gemini: 'local-g' })).toMatchObject({ removable: ['gemini'], leftover: [] });
    expect(keys.adoptLegacy({ gemini: 'other-g' })).toMatchObject({ removable: [], leftover: ['gemini'] });
    keys.set('gemini', 'new-g'); // 다시 정하면 기록을 새로 센다
    expect(keys.adoptLegacy({ gemini: 'new-g' })).toMatchObject({ removable: [] });
    keys.clear('claude');
    expect(keys.adoptLegacy({ claude: 'local-c' })).toMatchObject({ adopted: [], leftover: ['claude'] });
  });
});

describe('키가 화면으로 새는 길 · 설정 쓰기의 키 보존(P3-25b)', () => {
  it('평문 모드: 설정 읽기는 키·상태 칸을 빼고, 설정 쓰기는 들어온 키를 버리고 저장된 키·상태를 그대로 둔다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1, extra: (d) => fs.writeFileSync(path.join(d, 'settings.json'), JSON.stringify({ theme: 'dark' })) });
    const { facade, keys } = open({ cryptoRoundTrip: () => false });
    keys.set('gemini', K1);
    expect(facade.loadSettings()).toEqual({ theme: 'dark' });
    facade.saveSettings({ theme: 'light', geminiApiKey: 'from-screen', claudeApiKey: 'from-screen', [STATE_FIELD]: { gemini: 'cleared' } });
    const s = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    expect(s).toEqual({ theme: 'light', geminiApiKey: K1, [STATE_FIELD]: { gemini: 'set', claude: 'unset' } });
    expect(keys.getKey('gemini')).toBe(K1);
  });

  it('암호화 모드: settings.enc의 키 칸(정리 전 사본)도 설정 쓰기가 지우지 않는다 · 읽기는 빼고 준다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1, extra: (d) => fs.writeFileSync(path.join(d, 'settings.json'), JSON.stringify({ theme: 'dark', claudeApiKey: 'file-claude' })) });
    const { env, facade } = open();
    expect(facade.loadSettings()).toEqual({ theme: 'dark' });
    facade.saveSettings({ theme: 'light' });
    expect(env.openGen(1).read('settings').value).toEqual({ theme: 'light', claudeApiKey: 'file-claude' });
  });

  it('옛 localStorage 설정 들이기(fs-migrate)는 들어온 키 칸을 버린다 — 키는 1회 정리로만', () => {
    const { env, facade } = open(); // 새 PC — 아직 옛 저장분을 들이지 않았다
    expect(facade.pointer.fileStoreInitialized).toBe(false);
    expect(facade.migrateLegacy({ settings: { theme: 'dark', geminiApiKey: 'ls-key', [STATE_FIELD]: { gemini: 'set' } } })).toEqual({ migrated: true });
    expect(env.openGen(1).read('settings').value).toEqual({ theme: 'dark' });
  });

  it('저장된 설정을 읽지 못하면 설정 쓰기를 거부한다(키를 덮어 지우지 않게)', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    const { facade } = open({ cryptoRoundTrip: () => false });
    fs.writeFileSync(settingsFile(), '{ broken');
    expect(() => facade.saveSettings({ theme: 'light' })).toThrow('STORE_BLOCKED:unresolved');
    expect(fs.readFileSync(settingsFile(), 'utf8')).toBe('{ broken');
  });
});

describe('#588 검토 — 재부팅 확인 기록을 쓰기 전에 새로 시작', () => {
  it('새 키를 쓰다 기록 갱신에서 끊겨도 옛 쓰기의 "확인됨"이 새 값의 지워도 됨이 되지 않는다', () => {
    const { facade, keys } = open();
    keys.set('gemini', 'key-a');
    const m = facade.meta;
    const rec = m.durability['secrets/gemini'];
    facade._reload(facade.pointer, { ...m, durability: { ...m.durability, 'secrets/gemini': { ...rec, confirmed: true, wallAt: rec.wallAt - 24 * 3600_000 } } });
    expect(keys.adoptLegacy({ gemini: 'key-a' }).removable).toEqual(['gemini']);
    const real = facade.startDurability;
    facade.startDurability = () => { throw new Error('crash'); };
    expect(() => keys.set('gemini', 'key-b')).toThrow('crash');
    facade.startDurability = real;
    expect(keys.adoptLegacy({ gemini: 'key-b' }).removable).toEqual([]);
  });
});

describe('구간 B 최종 확인 U5 — 키 저장소 표식의 쓰기 순서', () => {
  it('처음 만들 때 키 파일 쓰기가 실패하면 표식을 남기지 않는다 — 다음 읽기가 "만든 뒤 사라짐"(secrets_missing)으로 굳지 않는다', () => {
    const { env, facade } = open();
    let fail = true;
    const atomic = { ...env.atomic, writeAtomic: (p, d, o) => { if (fail && path.resolve(String(p)) === path.resolve(secretsFile())) throw Object.assign(new Error('disk'), { code: 'EIO' }); return env.atomic.writeAtomic(p, d, o); } };
    const keys = createAiKeyStore({ getFacade: () => facade, state: env.state, atomic, encryptString: env.ss.encryptString, decryptString: env.ss.decryptString });
    expect(() => keys.set('gemini', 'first-try')).toThrow('disk');
    expect(fs.existsSync(path.join(dataDir, 'secure', 'secrets.established'))).toBe(false);
    expect(keys.status().unreadable).toBeUndefined();
    fail = false;
    keys.set('gemini', 'second-try');
    expect(keys.getKey('gemini')).toBe('second-try');
    expect(fs.existsSync(path.join(dataDir, 'secure', 'secrets.established'))).toBe(true);
  });
});
