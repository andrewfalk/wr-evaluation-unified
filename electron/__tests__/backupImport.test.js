// 독립형 백업 가져오기 · 적용 · 되돌리기 · 취소와 세대 전환 뒤 쓰기 관문 열기(Phase 3 구간 B 계획 8절, P3-27b-2 · 멈춤 ② 넘김).
// 메인 프로세스를 가짜 electron(scripts/lib/mainHarness.cjs)으로 그대로 실행한다. 픽스처는 지어낸 값이고 비밀번호·키는 시험용 글자다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { loadMain } = require('../../scripts/lib/mainHarness.cjs');
const { encodeBackup } = require('../main/backup/backupFormat.js');
const { createAtomicFile } = require('../main/fs/atomicFile.js');
const { createStoreState, defaultPointer, defaultMeta } = require('../main/fs/storeState.js');
const { chooseGeneration, scopeUnresolvedToGen } = require('../main/fs/storeFacade.js');

const PW = 'backup-test-pw'; // 시험용
const FAST = { logN: 14, r: 1, p: 1 };
const tempDirs = [];
afterEach(() => { for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

const patient = (id, name = `합성 ${id}`) => ({ id, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z', data: { shared: { name }, modules: {}, activeModules: [] } });
/** 백업 파일 하나(환자 · 목록 · 설정) */
function backupFile(dir, name, patients, settings = { theme: 'from-backup' }) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, encodeBackup({
    password: PW, kdf: FAST,
    entries: [...patients.map((p) => ({ kind: 'patients', id: p.id, value: p })), { kind: 'index', value: patients.map((p) => ({ id: p.id })) }, { kind: 'settings', value: settings }],
  }));
  return file;
}

async function standalone(o = {}) {
  const dir = o.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'wr-backup-imp-'));
  if (!o.dir) tempDirs.push(dir);
  const userDataDir = path.join(dir, 'userData');
  const files = path.join(dir, 'files');
  fs.mkdirSync(files, { recursive: true });
  if (o.beforeLoad) o.beforeLoad(path.join(userDataDir, 'wr-eval-data'));
  const openDialogResults = typeof o.open === 'function' ? o.open(files) : (o.open ?? []);
  const raw = loadMain({ target: 'standalone', userDataDir, openDialogResults, dialogResponses: o.dialogResponses ?? [], encryptionAvailable: o.encryptionAvailable });
  await raw.ready();
  const call = async (channel, args = []) => {
    const r = await raw.invoke(channel, args, raw.trustedEvent());
    if ('thrown' in r) throw new Error(r.thrown);
    return r.value;
  };
  const wc = () => raw.mainWindow().webContents;
  /** 화면이 창을 다시 불러온다(메인 프레임 탐색 시작 → 끝) */
  const reload = () => { wc().emit('did-start-navigation', {}, 'file:///index.html', false, true); wc().emit('did-finish-load'); };
  const ids = async () => (await call('fs-load-all-patients')).map((p) => p.id).sort();
  return { raw, call, reload, wc, ids, userDataDir, dataDir: path.join(userDataDir, 'wr-eval-data'), files, dir };
}
const opened = (file) => ({ canceled: false, filePaths: [file] });
const gate = async (h) => (await h.call('store-status')).writable;

describe('가져오기 준비 → 적용 → 설정 맞추기 → 다시 불러오기 → 쓰기 열림', () => {
  it('준비는 지금 데이터를 건드리지 않는다 · 적용하면 바뀌고 관문이 닫힌다 · 화면이 맞추고 다시 불러온 뒤에만 열린다', async () => {
    let file;
    const h = await standalone({ open: (files) => [opened((file = backupFile(files, 'a.wrbackup', [patient('b-1'), patient('b-2')])))] });
    await h.call('fs-save-all-patients', [[patient('p-1')]]);
    await h.call('fs-save-settings', [{ theme: 'local' }]);

    const prep = await h.call('backup-import-prepare', [{ password: PW }]);
    expect(prep).toMatchObject({ ok: true, gen: 2, fileName: 'a.wrbackup', counts: { patients: 2, index: 1, settings: 1 } });
    expect(await h.ids()).toEqual(['p-1']); // 준비는 지금 데이터를 건드리지 않는다
    expect(fs.existsSync(path.join(h.dataDir, 'secure', 'gen-2', 'PREPARED'))).toBe(true);
    void file;

    expect(await h.call('backup-import-apply', [{ gen: prep.gen }])).toEqual({ ok: true });
    expect(await h.ids()).toEqual(['b-1', 'b-2']);
    const st = await h.call('store-status');
    expect(st).toMatchObject({ pendingSettingsResync: true, writable: { gate: 'closed', reloadPending: true }, previous: { gen: 1 } });
    await expect(h.call('fs-save-patient', [patient('x')])).rejects.toThrow(); // 다시 불러오기 전에는 쓰기를 막는다
    expect((await h.call('fs-load-settings')).theme).toBe('from-backup');

    // 맞추기 전에 끝난 다시 불러오기로는 열지 않는다
    h.reload();
    expect(await gate(h)).toEqual({ gate: 'closed', reloadPending: true });
    const reloadsBefore = h.raw.log.filter((e) => e.type === 'webContents.reload').length;
    expect(await h.call('store-settings-resynced')).toEqual({ ok: true });
    expect((await h.call('store-status')).pendingSettingsResync).toBe(false);
    await new Promise((r) => setImmediate(r));
    // 관찰을 켠 뒤 셸이 직접 다시 불러온다(알리기 전에 시작된 탐색으로 인계가 끊기지 않게)
    expect(h.raw.log.filter((e) => e.type === 'webContents.reload').length).toBe(reloadsBefore + 1);
    // 맞춘 뒤라도 새 탐색 없이 끝난 불러오기(알리기 전에 시작된 것)로는 열지 않는다
    h.wc().emit('did-finish-load');
    expect((await gate(h)).gate).toBe('closed');
    // 하위 프레임 · 같은 문서 안 탐색은 다시 불러오기가 아니다
    h.wc().emit('did-start-navigation', {}, 'about:blank', false, false);
    h.wc().emit('did-start-navigation', {}, 'file:///index.html#x', true, true);
    h.wc().emit('did-finish-load');
    expect((await gate(h)).gate).toBe('closed');
    h.reload();
    expect(await gate(h)).toEqual({ gate: 'open', reloadPending: false });
    await h.call('fs-save-patient', [patient('b-3')]);
    expect(await h.ids()).toEqual(['b-1', 'b-2', 'b-3']);
  });

  it('되돌리기: 직전 상태로 맞바꾸고(지우지 않는다) 같은 맞추기 · 다시 불러오기 뒤에 열린다', async () => {
    const h = await standalone({ open: (files) => [opened(backupFile(files, 'a.wrbackup', [patient('b-1')]))] });
    await h.call('fs-save-all-patients', [[patient('p-1')]]);
    const prep = await h.call('backup-import-prepare', [{ password: PW }]);
    await h.call('backup-import-apply', [{ gen: prep.gen }]);
    expect(await h.call('backup-revert', [{}])).toEqual({ ok: false, reason: 'write_gate' }); // 열리기 전에는 되돌리지 않는다
    expect(await h.call('backup-import-prepare', [{ password: PW }])).toEqual({ ok: false, reason: 'write_gate' }); // 새 가져오기도 창 없이 막는다
    expect(h.raw.log.filter((e) => e.type === 'dialog.showOpenDialog')).toHaveLength(1);
    await h.call('store-settings-resynced');
    h.reload();
    expect(await h.call('backup-revert', [{}])).toEqual({ ok: true });
    expect(await h.ids()).toEqual(['p-1']);
    expect((await h.call('store-status')).previous).toMatchObject({ gen: 2 });
    expect((await gate(h)).gate).toBe('closed');
    await h.call('store-settings-resynced');
    h.reload();
    expect((await gate(h)).gate).toBe('open');
    expect(fs.existsSync(path.join(h.dataDir, 'secure', 'gen-2'))).toBe(true);
  });

  it('직전 상태가 이미 있고 스스로 내려놓을 수 없으면 셸이 묻는다 — 취소하면 그대로, 지우기를 고르면 적용', async () => {
    const h = await standalone({
      dialogResponses: [0, 1],
      open: (files) => [opened(backupFile(files, 'a.wrbackup', [patient('b-1')])), opened(backupFile(files, 'b.wrbackup', [patient('c-1')]))],
    });
    await h.call('fs-save-all-patients', [[patient('p-1')]]);
    await h.call('backup-import-apply', [{ gen: (await h.call('backup-import-prepare', [{ password: PW }])).gen }]);
    await h.call('store-settings-resynced');
    h.reload();
    const prep2 = await h.call('backup-import-prepare', [{ password: PW }]);
    expect(await h.call('backup-import-apply', [{ gen: prep2.gen }])).toEqual({ ok: false, reason: 'user_canceled' });
    expect(await h.ids()).toEqual(['b-1']);
    const asked = h.raw.log.filter((e) => e.type === 'dialog.showMessageBox');
    expect(asked.at(-1).options).toMatchObject({ cancelId: 0, defaultId: 0 });
    expect(await h.call('backup-import-apply', [{ gen: prep2.gen }])).toEqual({ ok: true });
    expect(await h.ids()).toEqual(['c-1']);
    expect((await h.call('store-status')).previous).toMatchObject({ gen: 2 });
  });

  it('취소: 이 실행이 준비한 세대를 지운다 · 적용한 세대는 지우지 않는다', async () => {
    const h = await standalone({ open: (files) => [opened(backupFile(files, 'a.wrbackup', [patient('b-1')]))] });
    const prep = await h.call('backup-import-prepare', [{ password: PW }]);
    expect(await h.call('backup-import-discard', [{ gen: prep.gen }])).toEqual({ ok: true });
    expect(fs.existsSync(path.join(h.dataDir, 'secure', `gen-${prep.gen}`))).toBe(false);
    expect(await h.call('backup-import-discard', [{ gen: 1 }])).toEqual({ ok: false, reason: 'not_owned' });
    expect(await h.call('backup-import-apply', [{ gen: prep.gen }])).toEqual({ ok: false, reason: 'not_prepared' });
  });
});

describe('가져오기를 막는 경우(창을 띄우지 않거나 지금 데이터를 건드리지 않는다)', () => {
  it('비밀번호 틀림 · 형식 아님 · 너무 큼 → 사유 하나씩, 세대를 만들지 않는다', async () => {
    const h = await standalone({
      open: (files) => {
        const big = path.join(files, 'big.wrbackup');
        const fd = fs.openSync(big, 'w'); fs.ftruncateSync(fd, 100 * 1024 * 1024 + 1); fs.closeSync(fd);
        const junk = path.join(files, 'junk.wrbackup');
        fs.writeFileSync(junk, 'not a backup at all, just some text that is long enough to pass length checks');
        return [opened(backupFile(files, 'a.wrbackup', [patient('b-1')])), opened(junk), opened(big)];
      },
    });
    expect(await h.call('backup-import-prepare', [{ password: 'wrong-password' }])).toEqual({ ok: false, reason: 'auth' });
    expect(await h.call('backup-import-prepare', [{ password: PW }])).toEqual({ ok: false, reason: 'not_backup' });
    expect(await h.call('backup-import-prepare', [{ password: PW }])).toEqual({ ok: false, reason: 'too_large' });
    expect(fs.readdirSync(path.join(h.dataDir, 'secure')).filter((n) => /^gen-/.test(n))).toEqual(['gen-1']);
  });

  it('평문 유지 PC · 잘못된 요청 · 취소 · 옛 AI 키 정리 전 → 창 없이(또는 창만) 사유', async () => {
    const plain = await standalone({ encryptionAvailable: () => false, open: [opened('unused')] });
    expect(await plain.call('backup-import-prepare', [{ password: PW }])).toEqual({ ok: false, reason: 'plain_mode' });
    expect(plain.raw.log.filter((e) => e.type === 'dialog.showOpenDialog')).toHaveLength(0);

    const h = await standalone({ open: [{ canceled: true }] });
    expect(await h.call('backup-import-prepare', [{ password: '' }])).toEqual({ ok: false, reason: 'bad_request' });
    expect(await h.call('backup-import-apply', [{ gen: 'x' }])).toEqual({ ok: false, reason: 'bad_request' });
    // localStorage에 옛 키가 남았고 셸 상태는 unset → 키 정리가 끝나지 않았다
    expect(await h.call('backup-import-prepare', [{ password: PW, local: { gemini: 'AIza-test-0000000000000000000000000000' } }])).toEqual({ ok: false, reason: 'key_cleanup_pending' });
    expect(await h.call('backup-revert', [{ local: { gemini: 'AIza-test-0000000000000000000000000000' } }])).toEqual({ ok: false, reason: 'key_cleanup_pending' });
    expect(h.raw.log.filter((e) => e.type === 'dialog.showOpenDialog')).toHaveLength(0);
    expect(await h.call('backup-import-prepare', [{ password: PW }])).toEqual({ ok: false, reason: 'user_canceled' });
    expect(await h.call('backup-revert', [{}])).toEqual({ ok: false, reason: 'no_previous' });
  });
});

describe('미해결을 세대별로 나눈다(멈춤 ② 넘김)', () => {
  const a = { kind: 'saved', id: 'a', reason: 'enc_unreadable' };
  const b = { kind: 'saved', id: 'b', reason: 'orphan_tmp' };

  it('포인터가 가리키는 세대 기준: 주인이 다르면 맡기고 그 세대 것을 꺼낸다 · 같으면 그대로 · 주인을 모르면 지금 목록을 그 세대 것으로', () => {
    const m = { unresolved: [a], unresolvedGen: 1, unresolvedStash: { 'gen-2': [b] } };
    expect(scopeUnresolvedToGen(m, 2)).toEqual({ unresolved: [b], unresolvedGen: 2, unresolvedStash: { 'gen-1': [a] } });
    expect(scopeUnresolvedToGen(m, 1)).toBe(m);
    expect(scopeUnresolvedToGen({ unresolved: [], unresolvedGen: 1, unresolvedStash: { 'gen-1': [a] } }, 2)).toEqual({ unresolved: [], unresolvedGen: 2, unresolvedStash: {} });
    expect(scopeUnresolvedToGen({ unresolved: [a] }, 2)).toEqual({ unresolved: [a], unresolvedGen: 2 });
    expect(scopeUnresolvedToGen({ unresolved: [a], unresolvedGen: 1, unresolvedStash: 'bad' }, 2)).toEqual({ unresolved: [], unresolvedGen: 2, unresolvedStash: { 'gen-1': [a] } });
  });

  it('세대 고르기는 미해결 목록을 먼저 바꾸지 않는다 — 포인터 쓰기가 실패해도 목록을 잃지 않고, 다시 골라 연 뒤에야 나뉜다', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-stash-'));
    tempDirs.push(dir);
    const atomic = createAtomicFile({ fs });
    const state = createStoreState({ atomic, dataDir: dir });
    for (const n of [1, 2]) { fs.mkdirSync(state.paths.genDir(n), { recursive: true }); state.writeActive(n, 1); }
    state.writePointer(defaultPointer({ mode: 'encrypted', phase: 'done', everEncrypted: true, gen: 1 }));
    state.writeMeta({ ...defaultMeta(), unresolved: [a], unresolvedGen: 1 });
    const failing = { ...state, writePointer: () => { throw Object.assign(new Error('disk'), { code: 'EIO' }); } };
    expect(() => chooseGeneration({ state: failing, gen: 2, now: () => 1000, uptimeMs: () => 1, hrMs: () => 1 })).toThrow('disk');
    const m1 = state.readMeta().meta;
    expect(state.readPointer().pointer.gen).toBe(1);
    expect(scopeUnresolvedToGen(m1, 1).unresolved).toEqual([a]); // 다음 열기 — 포인터가 그대로이니 목록도 그대로
    chooseGeneration({ state, gen: 2, now: () => 2000, uptimeMs: () => 1, hrMs: () => 1 }); // 다시 고름(같은 선택)
    const m2 = state.readMeta().meta;
    expect(m2.unresolved).toEqual([a]); // 고르기 자체는 목록을 바꾸지 않는다
    expect(scopeUnresolvedToGen(m2, state.readPointer().pointer.gen)).toMatchObject({ unresolved: [], unresolvedGen: 2, unresolvedStash: { 'gen-1': [a] } });
  });

  it('열 때 포인터 기준으로 나누고(다른 세대의 항목은 보이지 않음), 되돌리면 그 세대의 것이 다시 보인다', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-stash-run-'));
    tempDirs.push(dir);
    const h = await standalone({ dir, open: (files) => [opened(backupFile(files, 'a.wrbackup', [patient('b-1')]))] });
    await h.call('backup-import-apply', [{ gen: (await h.call('backup-import-prepare', [{ password: PW }])).gen }]);
    await h.call('store-settings-resynced');
    h.reload();
    const ghost = { kind: 'saved', id: 'ghost-1', reason: 'orphan_tmp', detail: 'saved/ghost-1.enc.1-2-3.tmp' };
    await new Promise((r) => setTimeout(r, 50)); // 앞 하네스의 주기 작업(창 직후 1회)이 끝난 뒤에 다시 연다 — 한 프로세스에 둘이 도는 것은 시험에서만이다
    // 다시 켠다 — 그 사이 디스크의 메타에는 세대 1의 미해결이 남아 있었다(주인 1)
    const h2 = await standalone({ dir, beforeLoad: (dataDir) => {
      const metaPath = path.join(dataDir, 'store-meta.json');
      const m = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      fs.writeFileSync(metaPath, JSON.stringify({ ...m, unresolved: [ghost], unresolvedGen: 1 }));
    } });
    expect((await h2.call('store-status')).unresolved).toEqual([]);
    expect(JSON.parse(fs.readFileSync(path.join(h2.dataDir, 'store-meta.json'), 'utf8')).unresolvedStash).toEqual({ 'gen-1': [ghost] });
    expect(await h2.call('backup-revert', [{}])).toEqual({ ok: true });
    expect((await h2.call('store-status')).unresolved.map((u) => u.id)).toEqual(['ghost-1']);
  });
});

describe('구간 B 최종 확인 U6 — 막힘 확인이 예외로 끝나지 않는다', () => {
  it('키 저장소를 읽지 못하면 가져오기 · 되돌리기는 던지지 않고 사유(key_store_unreadable)로 — 창을 띄우지 않는다', async () => {
    const h = await standalone({ open: [opened('unused')] });
    fs.writeFileSync(path.join(h.dataDir, 'secure', 'secrets.enc'), '{ not an envelope');
    expect(await h.call('backup-import-prepare', [{ password: PW }])).toEqual({ ok: false, reason: 'key_store_unreadable' });
    expect(await h.call('backup-revert', [{}])).toEqual({ ok: false, reason: 'key_store_unreadable' });
    expect(h.raw.log.filter((e) => e.type === 'dialog.showOpenDialog')).toHaveLength(0);
  });
});
