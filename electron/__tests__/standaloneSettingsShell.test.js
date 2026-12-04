// 설정 구역이 쓰는 셸 쪽(Phase 3 구간 B, P3-28b-1): 직전 상태 바로 지우기 · 읽지 못하는 AI 키 저장소 비우기 · 확인 창 문구(멈춤 ② 넘김).
// 메인 프로세스를 가짜 electron(scripts/lib/mainHarness.cjs)으로 그대로 실행한다. 픽스처는 지어낸 값이고 키 값은 시험용 글자다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { loadMain } = require('../../scripts/lib/mainHarness.cjs');
const { encodeBackup } = require('../main/backup/backupFormat.js');
const { writeLegacyFixture } = require('../../scripts/lib/storeFixture.cjs');

const PW = 'backup-test-pw'; // 시험용
const TEST_KEY = 'test-key-gemini'; // 시험용 글자
const tempDirs = [];
afterEach(() => { for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

async function open(o = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-settings-shell-'));
  tempDirs.push(dir);
  const userDataDir = path.join(dir, 'userData');
  const files = path.join(dir, 'files');
  fs.mkdirSync(files, { recursive: true });
  if (o.seed) o.seed(path.join(userDataDir, 'wr-eval-data'));
  const openDialogResults = (o.open ?? []).map((make) => ({ canceled: false, filePaths: [make(files)] }));
  const raw = loadMain({ target: 'standalone', userDataDir, openDialogResults, dialogResponses: o.dialogResponses ?? [] });
  await raw.ready();
  const call = async (channel, args = []) => {
    const r = await raw.invoke(channel, args, raw.trustedEvent());
    if ('thrown' in r) throw new Error(r.thrown);
    return r.value;
  };
  const wc = () => raw.mainWindow().webContents;
  const reload = () => { wc().emit('did-start-navigation', {}, 'file:///index.html', false, true); wc().emit('did-finish-load'); };
  const dialogs = () => raw.log.filter((e) => e.type === 'dialog.showMessageBox').map((e) => e.options);
  return { raw, call, reload, dialogs, dataDir: path.join(userDataDir, 'wr-eval-data') };
}
function backupFile(files) {
  const file = path.join(files, 'a.wrbackup');
  const p = { id: 'b-1', data: { shared: { name: '합성' }, modules: {}, activeModules: [] } };
  fs.writeFileSync(file, encodeBackup({ password: PW, kdf: { logN: 14, r: 1, p: 1 }, entries: [{ kind: 'patients', id: 'b-1', value: p }, { kind: 'index', value: [{ id: 'b-1' }] }] }));
  return file;
}
/** 가져오기를 적용하고 쓰기가 열린 상태(세대 2 지금 · 1 직전) */
async function withPrevious(o = {}) {
  const h = await open({ open: [backupFile], ...o });
  await h.call('fs-save-all-patients', [[{ id: 'p-1', data: { shared: {}, modules: {}, activeModules: [] } }]]);
  await h.call('backup-import-apply', [{ gen: (await h.call('backup-import-prepare', [{ password: PW }])).gen }]);
  await h.call('store-settings-resynced');
  h.reload();
  return h;
}

describe('backup-previous-discard — 직전 상태 바로 지우기', () => {
  it('셸이 묻는다 — 취소하면 그대로, 지우기를 고르면 직전 세대를 지우고 포인터에서 뺀다', async () => {
    const h = await withPrevious({ dialogResponses: [0, 1] });
    expect((await h.call('store-status')).previous).toMatchObject({ gen: 1 });
    expect(await h.call('backup-previous-discard')).toEqual({ ok: false, reason: 'user_canceled' });
    expect(fs.existsSync(path.join(h.dataDir, 'secure', 'gen-1'))).toBe(true);
    expect(h.dialogs().at(-1)).toMatchObject({ cancelId: 0, defaultId: 0, title: '직전 상태 지우기' });
    expect(await h.call('backup-previous-discard')).toEqual({ ok: true, gen: 1 });
    expect(fs.existsSync(path.join(h.dataDir, 'secure', 'gen-1'))).toBe(false);
    const pointer = JSON.parse(fs.readFileSync(path.join(h.dataDir, 'store-pointer.json'), 'utf8'));
    expect(pointer).toMatchObject({ gen: 2, prevGen: null, retired: [] });
    expect((await h.call('fs-load-all-patients')).map((p) => p.id)).toEqual(['b-1']);
    expect(await h.call('backup-previous-discard')).toEqual({ ok: false, reason: 'no_previous' });
    // 저장소가 직접도 막는다(셸 채널의 앞선 확인과 별개로)
    const facade = require('../main/fs/storeRuntime.js').getStoreFacade();
    expect(() => facade.gens.discardPrevious(1)).toThrow(expect.objectContaining({ blockCode: 'no_previous' }));
    expect(fs.existsSync(path.join(h.dataDir, 'secure', 'gen-2'))).toBe(true);
  });

  it('확인 창을 기다리는 사이 되돌리기로 직전 자리가 바뀌면 지우지 않는다(확인한 그 세대만)', async () => {
    const h = await withPrevious();
    const { discardPreviousNow } = require('../main/ipc/backup.js');
    const runtime = require('../main/fs/storeRuntime.js');
    const result = await discardPreviousNow({
      // 확인 창이 떠 있는 사이(직전 = 1을 보임) 되돌리기와 다시 불러오기가 끝난다: 지금 1 · 직전 2
      confirmDiscard: async ({ at }) => {
        expect(at).toBeTruthy();
        const f2 = runtime.getStoreFacade();
        f2.gens.revert();
        f2.gens.settingsResynced();
        f2.gens.confirmReloaded();
        return true;
      },
    });
    expect(result).toEqual({ ok: false, reason: 'previous_changed' });
    for (const n of [1, 2]) expect(fs.existsSync(path.join(h.dataDir, 'secure', `gen-${n}`))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(h.dataDir, 'store-pointer.json'), 'utf8'))).toMatchObject({ gen: 1, prevGen: 2 });
  });

  it('지금 세대가 온전하지 않으면 지우지 않는다(직전 상태가 유일한 복구본일 수 있다)', async () => {
    const h = await withPrevious({ dialogResponses: [1] });
    const pDir = path.join(h.dataDir, 'secure', 'gen-2', 'patients');
    fs.writeFileSync(path.join(pDir, fs.readdirSync(pDir)[0]), 'not an envelope');
    expect(await h.call('backup-previous-discard')).toEqual({ ok: false, reason: 'current_not_intact' });
    expect(fs.existsSync(path.join(h.dataDir, 'secure', 'gen-1'))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(h.dataDir, 'store-pointer.json'), 'utf8')).prevGen).toBe(1);
  });

  it('세대 전환 뒤 쓰기가 열리기 전에는 지우지 않는다', async () => {
    const h = await open({ open: [backupFile], dialogResponses: [1] });
    await h.call('backup-import-apply', [{ gen: (await h.call('backup-import-prepare', [{ password: PW }])).gen }]);
    expect(await h.call('backup-previous-discard')).toEqual({ ok: false, reason: 'write_gate' });
    expect(fs.existsSync(path.join(h.dataDir, 'secure', 'gen-1'))).toBe(true);
  });
});

describe('ai-key-reset — 읽지 못하는 키 저장소 비우기', () => {
  it('읽히는 저장소면 창 없이 거부 · 사라진 저장소(secrets_missing)는 묻고 비운다', async () => {
    const h = await open({ dialogResponses: [0, 1] });
    expect(await h.call('ai-key-set', [{ provider: 'gemini', key: TEST_KEY }])).toMatchObject({ ok: true });
    expect(await h.call('ai-key-reset')).toEqual({ ok: false, reason: 'not_unreadable' });
    expect(h.dialogs()).toHaveLength(0);
    // 키 저장소가 직접도 막는다 — 읽히는 키를 비우지 않는다
    const keys = require('../main/fs/storeRuntime.js').getAiKeyStore();
    expect(() => keys.resetUnreadable()).toThrow(expect.objectContaining({ blockCode: 'not_unreadable' }));
    expect(await h.call('ai-key-status')).toMatchObject({ keys: { gemini: { state: 'set' } } });
    fs.rmSync(path.join(h.dataDir, 'secure', 'secrets.enc'));
    expect(await h.call('ai-key-status')).toMatchObject({ unreadable: true, reason: 'secrets_missing' });
    expect(await h.call('ai-key-reset')).toEqual({ ok: false, reason: 'user_canceled' });
    expect(fs.existsSync(path.join(h.dataDir, 'secure', 'secrets.enc'))).toBe(false);
    const r = await h.call('ai-key-reset');
    expect(r).toMatchObject({ ok: true, status: { available: true, keys: { gemini: { state: 'unset' }, claude: { state: 'unset' } } } });
    expect(await h.call('ai-key-set', [{ provider: 'claude', key: 'test-key-claude' }])).toMatchObject({ ok: true });
  });

  it('풀리지 않는 저장소(secrets_unreadable)는 지우지 않고 옆으로 옮긴 뒤 비운다', async () => {
    const h = await open({ dialogResponses: [1] });
    await h.call('ai-key-set', [{ provider: 'gemini', key: TEST_KEY }]);
    const file = path.join(h.dataDir, 'secure', 'secrets.enc');
    fs.writeFileSync(file, 'not an envelope');
    expect(await h.call('ai-key-status')).toMatchObject({ unreadable: true, reason: 'secrets_unreadable' });
    expect(await h.call('ai-key-reset')).toMatchObject({ ok: true });
    const aside = fs.readdirSync(path.join(h.dataDir, 'secure')).filter((n) => n.startsWith('secrets.enc.unreadable-'));
    expect(aside).toHaveLength(1);
    expect(fs.readFileSync(path.join(h.dataDir, 'secure', aside[0]), 'utf8')).toBe('not an envelope');
    expect(await h.call('ai-key-status')).toMatchObject({ available: true, keys: { gemini: { state: 'unset' } } });
  });
});

describe('확인 창 문구(멈춤 ② 넘김)', () => {
  it('목록의 줄만 지우는 경우와 설정 파일을 그대로 말한다', async () => {
    const h = await open({
      dialogResponses: [0, 0],
      seed: (dataDir) => {
        writeLegacyFixture(dataDir, { patients: 1, items: 1 });
        fs.writeFileSync(path.join(dataDir, 'index.json'), JSON.stringify([{ id: 'p-1' }, { id: 'p-gone' }]));
        fs.writeFileSync(path.join(dataDir, 'settings.json'), '{ broken');
      },
    });
    const unresolved = (await h.call('store-status')).unresolved;
    const listed = unresolved.find((u) => u.reason === 'listed_missing');
    const settings = unresolved.find((u) => u.kind === 'settings');
    expect(listed).toBeTruthy();
    expect(settings).toBeTruthy();
    expect(await h.call('store-resolve', [{ action: 'discard', kind: listed.kind, id: listed.id, reason: listed.reason, detail: listed.detail ?? null }])).toEqual({ ok: false, reason: 'user_canceled' });
    expect(h.dialogs().at(-1).message).toContain('환자 목록의 p-gone 줄');
    expect(h.dialogs().at(-1).detail).toBe('환자 목록에서 그 줄만 지웁니다. 환자 파일은 건드리지 않습니다.');
    expect(await h.call('store-resolve', [{ action: 'discard', kind: 'settings', id: null, reason: settings.reason, detail: settings.detail ?? null }])).toEqual({ ok: false, reason: 'user_canceled' });
    expect(h.dialogs().at(-1).detail).toContain('API 키가 들어 있을 수 있어 그대로 보관하지 않습니다');
  });
});
