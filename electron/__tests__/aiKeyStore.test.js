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
