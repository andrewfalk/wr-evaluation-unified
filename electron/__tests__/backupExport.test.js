// 독립형 백업 내보내기(Phase 3 구간 B 계획 8절 · 9절, P3-27b-1): backup-export · backup-prompt-dismiss. 메인 프로세스를 가짜 electron
// (scripts/lib/mainHarness.cjs)으로 그대로 실행한다. 픽스처는 지어낸 값이고 비밀번호·키는 시험용 글자다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { loadMain } = require('../../scripts/lib/mainHarness.cjs');
const { decodeBackup } = require('../main/backup/backupFormat.js');
const { createAtomicFile } = require('../main/fs/atomicFile.js');
const { writeLegacyFixture } = require('../../scripts/lib/storeFixture.cjs');

const PW = 'backup-test-pw'; // 시험용
const tempDirs = [];
afterEach(() => { for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

async function standalone(o = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-backup-exp-'));
  tempDirs.push(dir);
  const userDataDir = path.join(dir, 'userData');
  const outDir = path.join(dir, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  if (o.seed) o.seed(path.join(userDataDir, 'wr-eval-data'));
  const saveDialogResults = typeof o.saveDialogResults === 'function' ? o.saveDialogResults({ userDataDir, dir }) : (o.saveDialogResults ?? []);
  const raw = loadMain({ target: 'standalone', userDataDir, saveDialogResults, encryptionAvailable: o.encryptionAvailable, dialogResponses: o.dialogResponses ?? [] });
  await raw.ready();
  const invoke = async (channel, args = []) => {
    const r = await raw.invoke(channel, args);
    if ('thrown' in r) throw new Error(r.thrown);
    return r.value;
  };
  const saveDialogs = () => raw.log.filter((e) => e.type === 'dialog.showSaveDialog');
  return { raw, invoke, userDataDir, outDir, dir, saveDialogs };
}
const patient = (id) => ({ id, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z', data: { shared: { name: `합성 ${id}` }, modules: {}, activeModules: [] } });
const listTmp = (dir) => fs.readdirSync(dir).filter((n) => n.endsWith('.tmp'));

describe('backup-export', () => {
  it('여섯 가지를 담아 고른 곳에 만들고 다시 풀린다 — API 키는 담지 않고, 마지막 백업 날짜를 남긴다', async () => {
    let target;
    const h = await standalone({ saveDialogResults: ({ dir }) => [{ canceled: false, filePath: (target = path.join(dir, 'out', 'mine.wrbackup')) }] });
    const dir0 = h.outDir;
    await h.invoke('fs-save-all-patients', [[patient('p-1'), patient('p-2')]]);
    await h.invoke('fs-save-item', [{ id: 'item-1', name: '합성 저장', savedAt: '2026-02-01T00:00:00.000Z', patients: [patient('p-1')] }]);
    await h.invoke('fs-save-settings', [{ theme: 'dark' }]);
    await h.invoke('fs-save-custom-presets', [[{ id: 'preset-1' }]]);
    expect(await h.invoke('ai-key-set', [{ provider: 'gemini', key: 'x-test-key-0001' }])).toMatchObject({ ok: true });

    const r = await h.invoke('backup-export', [{ password: PW }]);
    expect(r).toMatchObject({ ok: true, fileName: 'mine.wrbackup', recorded: true });
    expect(JSON.stringify(r)).not.toContain(PW);
    const buf = fs.readFileSync(target);
    expect(buf.includes(Buffer.from('x-test-key-0001'))).toBe(false);
    const d = decodeBackup(buf, PW);
    expect(d.ok).toBe(true);
    expect(d.entries.filter((e) => e.kind === 'patients').map((e) => e.id).sort()).toEqual(['p-1', 'p-2']);
    expect(d.entries.find((e) => e.kind === 'index').value.map((m) => m.id)).toEqual(['p-1', 'p-2']);
    expect(d.entries.find((e) => e.kind === 'saved').id).toBe('item-1');
    expect(d.entries.find((e) => e.kind === 'presets').value).toEqual([{ id: 'preset-1' }]);
    const settings = d.entries.find((e) => e.kind === 'settings').value;
    expect(settings.theme).toBe('dark');
    for (const k of ['geminiApiKey', 'claudeApiKey', '__shellAiKeyState']) expect(settings).not.toHaveProperty(k);
    expect(listTmp(dir0)).toEqual([]);
    const status = await h.invoke('store-status');
    expect(status).toMatchObject({ lastBackupAt: r.at, backupPromptPending: false });
    expect(h.saveDialogs()[0].options).toMatchObject({ filters: [{ extensions: ['wrbackup'] }] });
  });

  it('확장자는 셸이 붙인다 · 평문 유지 PC에서도 된다', async () => {
    let target;
    const h2 = await standalone({ encryptionAvailable: () => false, saveDialogResults: ({ dir }) => [{ canceled: false, filePath: (target = path.join(dir, 'out', 'noext')) }] });
    expect((await h2.invoke('store-status')).mode).toBe('plain');
    await h2.invoke('fs-save-all-patients', [[patient('p-1')]]);
    expect(await h2.invoke('backup-export', [{ password: PW }])).toMatchObject({ ok: true, fileName: 'noext.wrbackup' });
    expect(decodeBackup(fs.readFileSync(`${target}.wrbackup`), PW).ok).toBe(true);
    expect(fs.existsSync(target)).toBe(false);
  });

  it('확장자를 붙인 경로에 파일이 있으면 따로 묻는다 — 취소하면 그 파일은 그대로, 바꾸기면 바꾼다', async () => {
    let base;
    const h = await standalone({
      dialogResponses: [0, 1],
      saveDialogResults: ({ dir }) => {
        base = path.join(dir, 'out', 'mine');
        return [{ canceled: false, filePath: base }, { canceled: false, filePath: base }];
      },
    });
    fs.writeFileSync(`${base}.wrbackup`, 'old backup');
    expect(await h.invoke('backup-export', [{ password: PW }])).toEqual({ ok: false, reason: 'user_canceled' });
    expect(fs.readFileSync(`${base}.wrbackup`, 'utf8')).toBe('old backup');
    const asked = h.raw.log.filter((e) => e.type === 'dialog.showMessageBox');
    expect(asked[0].options.message).toContain('mine.wrbackup');
    expect(await h.invoke('backup-export', [{ password: PW }])).toMatchObject({ ok: true, fileName: 'mine.wrbackup' });
    expect(decodeBackup(fs.readFileSync(`${base}.wrbackup`), PW).ok).toBe(true);
  });

  it('비밀번호가 10자 미만이거나 요청 모양이 틀리면 창을 띄우지 않는다', async () => {
    const h = await standalone({ saveDialogResults: [{ canceled: false, filePath: 'unused' }] });
    expect(await h.invoke('backup-export', [{ password: '123456789' }])).toEqual({ ok: false, reason: 'weak_password' });
    expect(await h.invoke('backup-export', [null])).toEqual({ ok: false, reason: 'bad_request' });
    expect(await h.invoke('backup-export', [{ password: 1234567890 }])).toEqual({ ok: false, reason: 'bad_request' });
    expect(h.saveDialogs()).toHaveLength(0);
  });

  it('창을 취소하면 아무것도 쓰지 않고 날짜도 남기지 않는다', async () => {
    const h = await standalone({ saveDialogResults: [{ canceled: true }] });
    expect(await h.invoke('backup-export', [{ password: PW }])).toEqual({ ok: false, reason: 'user_canceled' });
    expect(fs.readdirSync(h.outDir)).toEqual([]);
    expect((await h.invoke('store-status')).lastBackupAt).toBeNull();
  });

  it('userData 아래는 어디든 거부한다(아직 없는 하위 폴더 · 대소문자만 다른 경로 · 정션으로 가리키는 경로 포함)', async () => {
    const h = await standalone({
      saveDialogResults: ({ userDataDir, dir }) => {
        const link = path.join(dir, 'link');
        fs.mkdirSync(userDataDir, { recursive: true });
        fs.symlinkSync(userDataDir, link, 'junction');
        return [
          path.join(userDataDir, 'Local State.wrbackup'),
          path.join(userDataDir, 'wr-eval-data', 'secure', 'x'),
          path.join(userDataDir, 'not-yet', 'deeper', 'x.wrbackup'),
          ...(process.platform === 'win32' ? [path.join(userDataDir.toUpperCase(), 'y.wrbackup')] : []),
          path.join(link, 'z.wrbackup'),
          path.join(userDataDir, '..backups', 'w.wrbackup'), // '..'로 시작하는 하위 폴더 이름도 안쪽이다
        ].map((filePath) => ({ canceled: false, filePath }));
      },
    });
    const n = process.platform === 'win32' ? 6 : 5;
    for (let i = 0; i < n; i += 1) expect(await h.invoke('backup-export', [{ password: PW }])).toEqual({ ok: false, reason: 'inside_user_data' });
    expect(h.saveDialogs()).toHaveLength(n);
    expect(fs.readdirSync(h.userDataDir).filter((x) => x.endsWith('.wrbackup'))).toEqual([]);
    expect(fs.existsSync(path.join(h.userDataDir, 'wr-eval-data', 'secure', 'x.wrbackup'))).toBe(false);
    expect((await h.invoke('store-status')).lastBackupAt).toBeNull();
  });

  it('미해결이 있으면 창을 띄우지 않고 사유를 돌려준다(일부만 담지 않는다)', async () => {
    const h = await standalone({
      saveDialogResults: [{ canceled: false, filePath: 'unused' }],
      seed: (dataDir) => {
        writeLegacyFixture(dataDir, { patients: 1, items: 2 });
        fs.writeFileSync(path.join(dataDir, 'saved', 'item-2.json'), '{ broken');
      },
    });
    expect((await h.invoke('store-status')).unresolved.length).toBeGreaterThan(0);
    expect(await h.invoke('backup-export', [{ password: PW }])).toEqual({ ok: false, reason: 'unresolved' });
    expect(h.saveDialogs()).toHaveLength(0);
  });
});

describe('backup-prompt-dismiss', () => {
  it('이전 직후 1회 안내를 끈다(셸 쪽에 남는다)', async () => {
    const h = await standalone({ seed: (dataDir) => writeLegacyFixture(dataDir, { patients: 1, items: 1 }) });
    expect((await h.invoke('store-status')).backupPromptPending).toBe(true);
    expect(await h.invoke('backup-prompt-dismiss')).toEqual({ ok: true });
    expect((await h.invoke('store-status')).backupPromptPending).toBe(false);
    expect(await h.invoke('backup-prompt-dismiss')).toEqual({ ok: true });
  });
});

describe('원자적 쓰기의 다시 읽기 확인(atomicFile verify)', () => {
  it('확인이 실패하면 이름을 바꾸지 않는다 — 그 자리의 옛 파일은 그대로, 임시 파일은 치운다', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-atomic-verify-'));
    tempDirs.push(dir);
    const atomic = createAtomicFile({ fs });
    const target = path.join(dir, 'old.wrbackup');
    fs.writeFileSync(target, 'old backup');
    let seen = null;
    expect(() => atomic.writeAtomic(target, Buffer.from('new'), { verify: (b) => { seen = b.toString(); return false; } })).toThrow(expect.objectContaining({ code: 'VERIFY' }));
    expect(seen).toBe('new');
    expect(fs.readFileSync(target, 'utf8')).toBe('old backup');
    expect(listTmp(dir)).toEqual([]);
    expect(() => atomic.writeAtomic(target, 'x', { verify: () => { throw new Error('boom'); } })).toThrow(expect.objectContaining({ code: 'VERIFY' }));
    atomic.writeAtomic(target, 'new backup', { verify: (b) => b.toString() === 'new backup' });
    expect(fs.readFileSync(target, 'utf8')).toBe('new backup');
  });
});

describe('다시 읽어 풀어 보기(내보내기의 마지막 확인)', () => {
  it('임시 파일을 다시 읽은 내용이 풀리지 않으면 넣지 않는다 — 그 자리의 옛 백업은 그대로, 날짜도 남기지 않는다', async () => {
    const runtime = require('../main/fs/storeRuntime.js');
    const { exportBackup } = require('../main/ipc/backup.js');
    const { createFakeSafeStorage } = require('../../scripts/lib/fakeElectron.cjs');
    const { fakeLocalStateKey } = require('../../scripts/lib/fakeDpapiKey.cjs');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-backup-verify-'));
    tempDirs.push(dir);
    const userData = path.join(dir, 'userData');
    fs.mkdirSync(userData, { recursive: true });
    fs.writeFileSync(path.join(userData, 'Local State'), JSON.stringify({ os_crypt: { encrypted_key: fakeLocalStateKey() } }));
    runtime.resetStoreRuntimeForTests();
    try {
      const app = { isPackaged: true, getPath: (n) => (n === 'userData' ? userData : path.join(dir, 'appData')) };
      class Win { loadURL() { return Promise.resolve(); } isDestroyed() { return true; } close() {} }
      await runtime.prepareStandaloneStore({ app, safeStorage: createFakeSafeStorage(), BrowserWindow: Win, sleep: async () => {}, pid: 4242, isPidAlive: () => false });
      runtime.getStoreFacade().saveAllPatients([patient('p-1')]);
      const target = path.join(dir, 'b.wrbackup');
      fs.writeFileSync(target, 'old backup');
      // 임시 파일을 다시 읽을 때만 한 바이트를 바꿔 돌려준다(디스크·캐시 손상 흉내)
      const corruptFs = new Proxy(fs, { get(t, prop) {
        if (prop === 'readFileSync') return (p, ...a) => { const b = t.readFileSync(p, ...a); if (String(p).endsWith('.tmp') && Buffer.isBuffer(b)) { const c = Buffer.from(b); c[c.length - 1] ^= 1; return c; } return b; };
        const v = t[prop]; return typeof v === 'function' ? v.bind(t) : v;
      } });
      const r = await exportBackup({ password: PW }, { fs: corruptFs, userDataDir: userData, showSaveDialog: async () => ({ canceled: false, filePath: target }) });
      expect(r).toEqual({ ok: false, reason: 'verify_failed' });
      expect(fs.readFileSync(target, 'utf8')).toBe('old backup');
      expect(listTmp(dir)).toEqual([]);
      expect(runtime.getStoreFacade().status().lastBackupAt).toBeNull();
      // 같은 길로 손상 없이는 넣는다
      expect(await exportBackup({ password: PW }, { userDataDir: userData, showSaveDialog: async () => ({ canceled: false, filePath: target }) })).toMatchObject({ ok: true, recorded: true });
      expect(decodeBackup(fs.readFileSync(target), PW).ok).toBe(true);
      // 시작 뒤에 읽히지 않게 된 항목(아직 미해결로 올라가지 않음)도 스냅샷이 직접 거부한다 — 일부만 담지 않는다
      runtime.getStoreFacade().saveItem({ id: 'item-1', name: '합성', savedAt: '2026-02-01T00:00:00.000Z', patients: [] });
      const savedDir = path.join(userData, 'wr-eval-data', 'secure', 'gen-1', 'saved');
      fs.writeFileSync(path.join(savedDir, fs.readdirSync(savedDir)[0]), 'not an envelope');
      expect(() => runtime.getStoreFacade().backupSnapshot()).toThrow(expect.objectContaining({ code: 'STORE_BLOCKED', blockCode: 'unresolved' }));
      const before = fs.readFileSync(target);
      expect(await exportBackup({ password: PW }, { userDataDir: userData, showSaveDialog: async () => ({ canceled: false, filePath: target }) })).toEqual({ ok: false, reason: 'unresolved' });
      expect(fs.readFileSync(target).equals(before)).toBe(true);
    } finally {
      runtime.resetStoreRuntimeForTests();
    }
  });
});
