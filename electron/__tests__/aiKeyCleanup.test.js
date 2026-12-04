// 암호화 모드의 API 키 사본 정리(REFACTORING_ROADMAP Phase 3 P3-25b-2 — 구간 B 계획 7절 · 멈춤 ② 넘김). 키 값은 지어낸 값이다.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { openStandaloneStore } = require('../main/fs/storeFacade.js');
const { createAiKeyStore } = require('../main/secrets/aiKeyStore.js');
const { STATE_FIELD } = require('../main/secrets/keyFields.js');
const { makeStoreEnv, writeLegacyFixture, ageLeftoverLocks } = require('../../scripts/lib/storeFixture.cjs');

const DAY = 24 * 60 * 60 * 1000;
let tmp;
let dataDir;
let clk;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-keyclean-'));
  dataDir = path.join(tmp, 'wr-eval-data');
  fs.mkdirSync(dataDir);
  clk = { t: Date.UTC(2026, 11, 5, 9, 0, 0), up: 50_000_000 };
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

function open(o = {}) {
  ageLeftoverLocks(dataDir);
  const env = makeStoreEnv({ dataDir, clock: { now: () => clk.t, uptimeMs: () => clk.up } });
  const facade = openStandaloneStore({
    atomic: env.atomic, fs: env.fs, state: env.state, plain: env.plain, openGen: env.openGen, archive: env.archive,
    encryptString: env.ss.encryptString, decryptString: env.ss.decryptString,
    cryptoRoundTrip: o.cryptoRoundTrip ?? (() => true), localStateKeyOnDisk: () => true,
    isPidAlive: () => false, pid: 4242, startId: o.startId ?? 'run-A', now: env.now, uptimeMs: env.uptimeMs, hrMs: env.hrMs,
  }).facade;
  const keys = createAiKeyStore({ getFacade: () => facade, state: env.state, atomic: env.atomic, encryptString: env.ss.encryptString, decryptString: env.ss.decryptString });
  facade.setSecretsReadable(() => keys.secretsReadable());
  return { env, facade, keys };
}
const legacySettings = (extra = {}) => (d) => fs.writeFileSync(path.join(d, 'settings.json'), JSON.stringify({ theme: 'dark', geminiApiKey: 'file-gemini', claudeApiKey: 'file-claude', ...extra }));
const archivedSettings = () => {
  const m = JSON.parse(fs.readFileSync(path.join(dataDir, 'plain-archive', 'manifest.json'), 'utf8'));
  const [key, e] = Object.entries(m.items).find(([, x]) => x.kind === 'settings');
  return { key, e, text: fs.readFileSync(path.join(dataDir, ...key.split('/')), 'utf8') };
};
const pendingCopies = (env) => {
  const root = path.join(env.state.paths.genDir(1), 'pending-delete');
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).map((b) => ({ b, batch: JSON.parse(fs.readFileSync(path.join(root, b, 'BATCH.json'), 'utf8')), file: path.join(root, b, 'settings.enc') }));
};

describe('암호화 모드 키 사본 정리', () => {
  it('두 키가 정리되면 settings.enc · 보관 settings.json · 떼어 둔 폴더의 평문 settings.json에서 키 칸을 지운다 — 키가 든 옛 설정은 지연 삭제함에 복사', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1, extra: legacySettings() });
    const { env, facade, keys } = open();
    // 떼어 둔 폴더(앞서 떼어 둔 저장소의 평문 사본)
    const det = path.join(dataDir, 'secure-locked-1', 'plain-inputs');
    fs.mkdirSync(det, { recursive: true });
    fs.writeFileSync(path.join(det, 'settings.json'), JSON.stringify({ theme: 'x', claudeApiKey: 'old-detached' }));
    fs.mkdirSync(path.join(dataDir, 'secure-locked-1', 'secure'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'secure-locked-1', 'secure', 'settings.json'), JSON.stringify({ claudeApiKey: 'enc-area-untouched' }));
    expect(keys.runCleanup()).toMatchObject({ done: false, reason: 'not_settled' }); // 1회 정리 전 — 설정 파일에만 값
    keys.adoptLegacy({});
    const r = keys.runCleanup();
    expect(r).toMatchObject({ done: true, settings: true });
    expect(env.openGen(1).read('settings').value).toEqual({ theme: 'dark' });
    const [copy] = pendingCopies(env);
    expect(copy.batch.items).toEqual([{ kind: 'settings', id: null, why: 'key_cleanup', replacedBy: null }]);
    expect(env.openGen(1).decodeItem(fs.readFileSync(copy.file)).value).toMatchObject({ geminiApiKey: 'file-gemini' });
    const a = archivedSettings();
    expect(JSON.parse(a.text)).toEqual({ theme: 'dark' });
    expect(a.e.sha256).toBe(crypto.createHash('sha256').update(a.text, 'utf8').digest('hex'));
    expect(JSON.parse(fs.readFileSync(path.join(det, 'settings.json'), 'utf8'))).toEqual({ theme: 'x' });
    expect(fs.readFileSync(path.join(dataDir, 'secure-locked-1', 'secure', 'settings.json'), 'utf8')).toContain('enc-area-untouched');
    expect(keys.getKey('gemini')).toBe('file-gemini'); // 키는 secrets.enc에
    expect(facade.loadSettings()).toEqual({ theme: 'dark' });
    expect(keys.runCleanup()).toMatchObject({ done: true, settings: false, archive: [], detached: [] }); // 다시 해도 같다
  });

  it('U5: 떼어 둔 폴더의 키 칸은 그 업체의 키가 지금 저장소에 정해졌거나(set) 사용자가 지운(cleared) 경우에만 지운다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 }); // 설정 파일에 키가 없는 새 저장소 — 두 키 모두 unset
    const { keys } = open();
    const det = path.join(dataDir, 'secure-locked-1', 'plain-inputs');
    fs.mkdirSync(det, { recursive: true });
    fs.writeFileSync(path.join(det, 'settings.json'), JSON.stringify({ theme: 'x', geminiApiKey: 'only-copy-gemini', claudeApiKey: 'only-copy-claude' }));
    keys.adoptLegacy({});
    expect(keys.runCleanup()).toMatchObject({ done: true, detached: [] });
    expect(JSON.parse(fs.readFileSync(path.join(det, 'settings.json'), 'utf8'))).toEqual({ theme: 'x', geminiApiKey: 'only-copy-gemini', claudeApiKey: 'only-copy-claude' });
    keys.set('claude', 'new-claude-value'); // 한 업체만 정함 → 그 업체의 칸만 지운다
    expect(keys.runCleanup()).toMatchObject({ done: true, detached: [path.join('secure-locked-1', 'plain-inputs', 'settings.json')] });
    expect(JSON.parse(fs.readFileSync(path.join(det, 'settings.json'), 'utf8'))).toEqual({ theme: 'x', geminiApiKey: 'only-copy-gemini' });
    keys.clear('gemini'); // 사용자가 지움 → 그 칸도 지운다
    keys.runCleanup();
    expect(JSON.parse(fs.readFileSync(path.join(det, 'settings.json'), 'utf8'))).toEqual({ theme: 'x' });
  });

  it('U5: 해석되지 않는 떼어 둔 설정은 두 업체가 모두 정리됐을 때만 가린다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1 });
    const { keys } = open();
    const det = path.join(dataDir, 'secure-locked-1', 'plain-inputs');
    fs.mkdirSync(det, { recursive: true });
    fs.writeFileSync(path.join(det, 'settings.json'), '{ "geminiApiKey": "half-written');
    keys.adoptLegacy({});
    keys.set('claude', 'new-claude-value');
    keys.runCleanup();
    expect(fs.readFileSync(path.join(det, 'settings.json'), 'utf8')).toContain('half-written');
    keys.clear('gemini');
    keys.runCleanup();
    expect(fs.readFileSync(path.join(det, 'settings.json'), 'utf8')).not.toContain('half-written');
  });

  it('평문 모드는 파일의 키를 지우지 않는다(정본)', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1, extra: legacySettings() });
    const { keys } = open({ cryptoRoundTrip: () => false });
    keys.adoptLegacy({});
    expect(keys.runCleanup()).toEqual({ done: false, reason: 'not_encrypted' });
    expect(JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8')).geminiApiKey).toBe('file-gemini');
  });

  it('평문에서 넘어와 상태만 이어받은 경우: secrets.enc를 먼저 확정한 뒤에 settings.enc의 상태 칸을 지운다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1, extra: legacySettings() });
    const p = open({ cryptoRoundTrip: () => false });
    p.keys.set('gemini', 'g-set');
    p.keys.clear('claude');
    const { env, keys } = open({ startId: 'run-B' });
    expect(fs.existsSync(path.join(env.state.paths.secureDir, 'secrets.enc'))).toBe(false);
    expect(keys.runCleanup()).toMatchObject({ done: true, settings: true });
    expect(fs.existsSync(path.join(env.state.paths.secureDir, 'secrets.enc'))).toBe(true);
    expect(env.openGen(1).read('settings').value).not.toHaveProperty(STATE_FIELD);
    expect(keys.status().keys).toEqual({ gemini: { state: 'set' }, claude: { state: 'cleared' } });
    expect(keys.getKey('gemini')).toBe('g-set');
  });

  it('키가 든 옛 설정 사본은 secrets.enc가 읽히고 하루 + 재부팅이 확인된 뒤에만 지운다 — 읽히지 않으면 되살리지 않고 남긴다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1, extra: legacySettings() });
    const { env, facade, keys } = open();
    keys.adoptLegacy({});
    keys.runCleanup();
    const [copy] = pendingCopies(env);
    clk.t += 2 * DAY; clk.up = 5_000; // 이틀 뒤 · 재부팅
    facade.observeDurability();
    const secretsPath = path.join(env.state.paths.secureDir, 'secrets.enc');
    const good = fs.readFileSync(secretsPath);
    fs.writeFileSync(secretsPath, '{ broken');
    expect(facade.maintainPending().kept).toEqual([{ batch: copy.b, reason: 'secrets_unreadable' }]);
    expect(fs.existsSync(copy.file)).toBe(true);
    expect(env.openGen(1).read('settings').value).toEqual({ theme: 'dark' }); // 되살리지 않았다
    fs.writeFileSync(secretsPath, good); // secrets.enc가 다시 읽힌다
    expect(keys.secretsReadable()).toBe(true);
    clk.t += 2 * DAY; clk.up = 4_000;
    facade.observeDurability();
    expect(facade.maintainPending().purged).toContain('settings');
    expect(fs.existsSync(copy.file)).toBe(false);
  });

  it('키 정리가 끝났는가: unset인데 localStorage에 값이 있으면 아니다 · 정리 뒤에는 그렇다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1, extra: legacySettings() });
    const { keys } = open();
    expect(keys.cleanupDone({})).toBe(false); // 설정 파일에만 값
    keys.adoptLegacy({});
    expect(keys.cleanupDone({})).toBe(true);
    const { keys: fresh } = (() => { fs.rmSync(dataDir, { recursive: true, force: true }); fs.mkdirSync(dataDir); return open({ startId: 'run-F' }); })();
    expect(fresh.cleanupDone({ gemini: 'ls-only' })).toBe(false);
    expect(fresh.cleanupDone({})).toBe(true);
  });
});

describe('#589 검토', () => {
  it('정리 뒤 secrets.enc만 사라지면 빈 문서로 다시 만들지 않고, 키가 든 옛 사본도 지우지 않는다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1, extra: legacySettings() });
    const { env, facade, keys } = open();
    keys.adoptLegacy({});
    keys.runCleanup();
    const [copy] = pendingCopies(env);
    fs.rmSync(path.join(env.state.paths.secureDir, 'secrets.enc'));
    expect(keys.status()).toMatchObject({ unreadable: true, reason: 'secrets_missing' });
    expect(keys.runCleanup()).toMatchObject({ done: false, reason: 'secrets_missing' });
    expect(fs.existsSync(path.join(env.state.paths.secureDir, 'secrets.enc'))).toBe(false);
    expect(() => keys.set('gemini', 'new')).toThrow('STORE_BLOCKED:secrets_missing');
    clk.t += 2 * DAY; clk.up = 5_000;
    facade.observeDurability();
    expect(facade.maintainPending().kept).toEqual([{ batch: copy.b, reason: 'secrets_unreadable' }]);
    expect(fs.existsSync(copy.file)).toBe(true);
  });

  it('보존 사본을 원자적 쓰기로 확정하지 못하면 원본의 키를 지우지 않는다', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1, extra: legacySettings() });
    let fail = false;
    const ffs = { ...fs, renameSync: (a, b) => { if (fail && String(b).includes(`${path.sep}pending-delete${path.sep}`) && String(b).endsWith('settings.enc')) throw Object.assign(new Error('io'), { code: 'EIO' }); return fs.renameSync(a, b); } };
    ageLeftoverLocks(dataDir);
    const env = makeStoreEnv({ dataDir, fs: ffs, clock: { now: () => clk.t, uptimeMs: () => clk.up } });
    const facade = openStandaloneStore({
      atomic: env.atomic, fs: env.fs, state: env.state, plain: env.plain, openGen: env.openGen, archive: env.archive,
      encryptString: env.ss.encryptString, decryptString: env.ss.decryptString, cryptoRoundTrip: () => true, localStateKeyOnDisk: () => true,
      isPidAlive: () => false, pid: 4242, startId: 'run-A', now: env.now, uptimeMs: env.uptimeMs, hrMs: env.hrMs,
    }).facade;
    const keys = createAiKeyStore({ getFacade: () => facade, state: env.state, atomic: env.atomic, encryptString: env.ss.encryptString, decryptString: env.ss.decryptString });
    keys.adoptLegacy({});
    fail = true;
    expect(keys.runCleanup()).toMatchObject({ done: false });
    expect(env.openGen(1).read('settings').value).toMatchObject({ geminiApiKey: 'file-gemini' });
  });
});

describe('#600 검토 — 표식 전에 끊긴 첫 쓰기 뒤의 정리', () => {
  it('secrets.enc는 있는데 표식이 없으면 사본을 지우기 전에 표식을 확정한다 — 그 뒤 secrets.enc가 사라지면 secrets_missing', () => {
    writeLegacyFixture(dataDir, { patients: 1, items: 1, extra: legacySettings() });
    const { env, keys } = open();
    keys.adoptLegacy({}); // secrets.enc를 만든다(표식 포함)
    const markerPath = path.join(dataDir, 'secure', 'secrets.established');
    fs.rmSync(markerPath); // 표식 쓰기 직전에 끊긴 상태
    expect(keys.runCleanup()).toMatchObject({ done: true, settings: true });
    expect(fs.existsSync(markerPath)).toBe(true);
    fs.rmSync(path.join(dataDir, 'secure', 'secrets.enc'));
    expect(keys.status()).toMatchObject({ unreadable: true, reason: 'secrets_missing' });
    expect(keys.secretsReadable()).toBe(false);
    void env;
  });
});
