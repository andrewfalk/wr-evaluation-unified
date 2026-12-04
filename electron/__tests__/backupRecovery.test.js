// 적용되지 않은 세대(앞선 실행이 남긴 준비분 · 복구 원천)의 목록 · 열기 · 지우기 · 항목 하나씩 들이기(Phase 3 구간 B 계획 1절 · 5절,
// P3-27b-3 · 멈춤 ② 넘김). 메인 프로세스를 가짜 electron(scripts/lib/mainHarness.cjs)으로 그대로 실행한다. 픽스처는 지어낸 값이다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { loadMain } = require('../../scripts/lib/mainHarness.cjs');
const { encodeBackup } = require('../main/backup/backupFormat.js');

const PW = 'backup-test-pw'; // 시험용
const FAST = { logN: 14, r: 1, p: 1 };
const tempDirs = [];
afterEach(() => { for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

const patient = (id, name = `합성 ${id}`) => ({ id, data: { shared: { name }, modules: {}, activeModules: [] } });
function backupFile(dir, name) {
  const file = path.join(dir, name);
  const ps = [patient('b-1', '백업환자'), patient('b-2')];
  fs.writeFileSync(file, encodeBackup({
    password: PW, kdf: FAST,
    entries: [
      { kind: 'saved', id: 'bs-1', value: { id: 'bs-1', name: '백업 저장본', patients: [ps[0]] } },
      ...ps.map((p) => ({ kind: 'patients', id: p.id, value: p })),
      { kind: 'index', value: ps.map((p) => ({ id: p.id })) },
      { kind: 'autosave', value: { patients: [ps[1]] } },
    ],
  }));
  return file;
}

async function open(dir, o = {}) {
  const userDataDir = path.join(dir, 'userData');
  const files = path.join(dir, 'files');
  fs.mkdirSync(files, { recursive: true });
  const raw = loadMain({ target: 'standalone', userDataDir, openDialogResults: (o.open ?? []).map((f) => ({ canceled: false, filePaths: [f(files)] })), dialogResponses: o.dialogResponses ?? [] });
  await raw.ready();
  await new Promise((r) => setTimeout(r, 30)); // 창 직후 주기 작업 1회가 끝난 뒤(같은 프로세스에 하네스가 둘 돌 때 앞 것이 늦게 쓰지 않게 — 시험에서만)
  const call = async (channel, args = []) => {
    const r = await raw.invoke(channel, args, raw.trustedEvent());
    if ('thrown' in r) throw new Error(r.thrown);
    return r.value;
  };
  const savedIds = async () => (await call('fs-load-items')).map((i) => i.id).sort();
  return { raw, call, savedIds, dataDir: path.join(userDataDir, 'wr-eval-data'), files };
}
const newDir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-backup-rec-')); tempDirs.push(d); return d; };

/** 앞선 실행이 가져오기를 준비만 하고 끝났다(세대 2 · PREPARED) */
async function leftPrepared(dir) {
  const h = await open(dir, { open: [(files) => backupFile(files, 'a.wrbackup')] });
  await h.call('fs-save-item', [{ id: 'mine-1', name: '지금 저장본', savedAt: '2026-02-01T00:00:00.000Z', patients: [] }]);
  const prep = await h.call('backup-import-prepare', [{ password: PW }]);
  expect(prep).toMatchObject({ ok: true, gen: 2 });
  return h;
}

describe('backup-generations', () => {
  it('앞선 실행의 준비분은 "준비분"으로 보이고 그대로 열 수 있다', async () => {
    const dir = newDir();
    await leftPrepared(dir);
    const h = await open(dir);
    const inv = await h.call('backup-generations');
    expect(inv).toMatchObject({ ok: true, prepared: [{ gen: 2, fileName: 'a.wrbackup', thisRun: false, counts: { saved: 1, patients: 2 } }], recovery: [] });
    expect(await h.call('backup-import-apply', [{ gen: 2 }])).toEqual({ ok: true });
    expect(await h.savedIds()).toEqual(['bs-1']);
  });

  it('준비 목록과 맞지 않으면 "복구 원천" — 항목의 상태와 이름을 보이고, 정본으로는 열지 않는다', async () => {
    const dir = newDir();
    const h0 = await leftPrepared(dir);
    const gen2 = path.join(h0.dataDir, 'secure', 'gen-2');
    fs.rmSync(path.join(gen2, 'PREPARED'));
    const pDir = path.join(gen2, 'patients');
    fs.writeFileSync(path.join(pDir, fs.readdirSync(pDir).sort()[1]), 'not an envelope'); // b-2를 읽지 못하게
    const h = await open(dir);
    const inv = await h.call('backup-generations');
    expect(inv.prepared).toEqual([]);
    expect(inv.recovery).toHaveLength(1);
    const items = Object.fromEntries(inv.recovery[0].items.map((i) => [`${i.kind}/${i.id}`, i]));
    expect(items['saved/bs-1']).toMatchObject({ state: 'ok', recoverable: true, label: '백업 저장본' });
    expect(items['patients/b-1']).toMatchObject({ state: 'ok', recoverable: true, label: '백업환자' });
    expect(items['patients/b-2']).toMatchObject({ state: 'unreadable', recoverable: false });
    expect(items['index/null']).toMatchObject({ state: 'ok', recoverable: false });
    expect(items['autosave/null']).toMatchObject({ recoverable: true });
    expect(await h.call('backup-import-apply', [{ gen: 2 }])).toEqual({ ok: false, reason: 'not_prepared' });
  });
});

describe('backup-recover-item — 지금 데이터에 새 항목으로(있는 것을 바꾸지 않는다)', () => {
  it('저장 목록 · 환자 · 자동저장을 새 저장 목록으로 들이고, 원천과 지금 항목은 그대로 둔다', async () => {
    const dir = newDir();
    const h0 = await leftPrepared(dir);
    fs.rmSync(path.join(h0.dataDir, 'secure', 'gen-2', 'PREPARED'));
    const h = await open(dir);
    const before = await h.savedIds();
    const srcBefore = fs.readdirSync(path.join(h.dataDir, 'secure', 'gen-2', 'saved'));
    const a = await h.call('backup-recover-item', [{ gen: 2, kind: 'saved', id: 'bs-1' }]);
    const b = await h.call('backup-recover-item', [{ gen: 2, kind: 'patients', id: 'b-1' }]);
    const c = await h.call('backup-recover-item', [{ gen: 2, kind: 'autosave' }]);
    for (const r of [a, b, c]) expect(r).toMatchObject({ ok: true, added: expect.stringMatching(/^recovered-/) });
    const items = await h.call('fs-load-items');
    expect(items.map((i) => i.id).sort()).toEqual([...before, a.added, b.added, c.added].sort());
    const byId = Object.fromEntries(items.map((i) => [i.id, i]));
    expect(byId[a.added].name).toMatch(/^백업 저장본 \(복구 /);
    expect(byId[b.added]).toMatchObject({ name: expect.stringMatching(/^환자 백업환자 \(복구 /), patients: [patient('b-1', '백업환자')] });
    expect(byId[c.added].patients).toEqual([patient('b-2')]);
    expect(byId['mine-1'].name).toBe('지금 저장본');
    expect(fs.readdirSync(path.join(h.dataDir, 'secure', 'gen-2', 'saved'))).toEqual(srcBefore);
  });

  it('들일 수 없는 경우: 목록·설정 종류 · 읽지 못한 항목 · 가리키는 세대 · 잘못된 요청', async () => {
    const dir = newDir();
    const h0 = await leftPrepared(dir);
    const gen2 = path.join(h0.dataDir, 'secure', 'gen-2');
    fs.rmSync(path.join(gen2, 'PREPARED'));
    const pDir = path.join(gen2, 'patients');
    fs.writeFileSync(path.join(pDir, fs.readdirSync(pDir).sort()[1]), 'not an envelope');
    const h = await open(dir);
    expect(await h.call('backup-recover-item', [{ gen: 2, kind: 'index' }])).toEqual({ ok: false, reason: 'not_recoverable' });
    expect(await h.call('backup-recover-item', [{ gen: 2, kind: 'patients', id: 'b-2' }])).toEqual({ ok: false, reason: 'source_unreadable' });
    expect(await h.call('backup-recover-item', [{ gen: 1, kind: 'saved', id: 'mine-1' }])).toEqual({ ok: false, reason: 'not_unapplied' });
    expect(await h.call('backup-recover-item', [{ gen: '2', kind: 'saved' }])).toEqual({ ok: false, reason: 'bad_request' });
    expect(await h.savedIds()).toEqual(['mine-1']);
  });
});

describe('backup-recover-item — 쓰기를 막는 상태', () => {
  /** 세대 2를 복구 원천으로 남긴 폴더 */
  async function withRecoverySource(openFiles = []) {
    const dir = newDir();
    const h0 = await leftPrepared(dir);
    fs.rmSync(path.join(h0.dataDir, 'secure', 'gen-2', 'PREPARED'));
    const h = await open(dir, { open: openFiles });
    return { h, srcBefore: fs.readdirSync(path.join(h.dataDir, 'secure', 'gen-2', 'saved')) };
  }

  it('미해결이 있으면 들이지 않는다(지금 목록과 원천은 그대로)', async () => {
    const { h, srcBefore } = await withRecoverySource();
    require('../main/fs/storeRuntime.js').getStoreFacade()._addUnresolved([{ kind: 'saved', id: 'other', reason: 'orphan_tmp', detail: 'x' }]);
    expect(await h.call('backup-recover-item', [{ gen: 2, kind: 'saved', id: 'bs-1' }])).toEqual({ ok: false, reason: 'unresolved' });
    expect(await h.savedIds()).toEqual(['mine-1']);
    expect(fs.readdirSync(path.join(h.dataDir, 'secure', 'gen-2', 'saved'))).toEqual(srcBefore);
  });

  it('세대 전환 뒤 쓰기가 열리기 전에는 들이지 않는다', async () => {
    const { h, srcBefore } = await withRecoverySource([(files) => backupFile(files, 'b.wrbackup')]);
    const prep = await h.call('backup-import-prepare', [{ password: PW }]);
    expect(prep).toMatchObject({ ok: true, gen: 3 });
    expect(await h.call('backup-import-apply', [{ gen: 3 }])).toEqual({ ok: true });
    const before = await h.savedIds();
    expect(await h.call('backup-recover-item', [{ gen: 2, kind: 'saved', id: 'bs-1' }])).toEqual({ ok: false, reason: 'write_gate' });
    expect(await h.savedIds()).toEqual(before);
    expect(fs.readdirSync(path.join(h.dataDir, 'secure', 'gen-2', 'saved'))).toEqual(srcBefore);
  });
});

describe('backup-generation-discard', () => {
  it('셸이 묻는다 — 취소하면 그대로, 지우기를 고르면 그 세대만 지운다 · 가리키는 세대는 아니다', async () => {
    const dir = newDir();
    await leftPrepared(dir);
    const h = await open(dir, { dialogResponses: [0, 1] });
    expect(await h.call('backup-generation-discard', [{ gen: 2 }])).toEqual({ ok: false, reason: 'user_canceled' });
    expect(fs.existsSync(path.join(h.dataDir, 'secure', 'gen-2'))).toBe(true);
    const asked = h.raw.log.filter((e) => e.type === 'dialog.showMessageBox');
    expect(asked[0].options).toMatchObject({ cancelId: 0, defaultId: 0 });
    expect(await h.call('backup-generation-discard', [{ gen: 2 }])).toEqual({ ok: true });
    expect(fs.existsSync(path.join(h.dataDir, 'secure', 'gen-2'))).toBe(false);
    expect(await h.call('backup-generation-discard', [{ gen: 1 }])).toEqual({ ok: false, reason: 'not_unapplied' });
    expect(fs.existsSync(path.join(h.dataDir, 'secure', 'gen-1'))).toBe(true);
    expect(await h.savedIds()).toEqual(['mine-1']);
  });

  it('저장소가 직접도 막는다: 가리키는 세대 · 직전 상태 · ACTIVE가 있는 세대는 지우지 않는다', async () => {
    const dir = newDir();
    const h = await leftPrepared(dir);
    await h.call('backup-import-apply', [{ gen: 2 }]); // 세대 2가 지금, 1이 직전
    const runtime = require('../main/fs/storeRuntime.js');
    const facade = runtime.getStoreFacade();
    expect(facade.mode).toBe('encrypted'); // 하네스와 같은 저장소 인스턴스를 보고 있다
    for (const n of [1, 2]) expect(() => facade.gens.discardUnapplied(n)).toThrow(expect.objectContaining({ blockCode: 'not_unapplied' }));
    // 포인터를 쓴 뒤 ACTIVE를 쓰기 전에 끊긴 모양(가리키지만 ACTIVE 없음)도 지우지 않는다
    fs.rmSync(path.join(h.dataDir, 'secure', 'gen-1', 'ACTIVE'));
    expect(() => facade.gens.discardUnapplied(1)).toThrow(expect.objectContaining({ blockCode: 'not_unapplied' }));
    fs.mkdirSync(path.join(h.dataDir, 'secure', 'gen-3'), { recursive: true });
    fs.writeFileSync(path.join(h.dataDir, 'secure', 'gen-3', 'ACTIVE'), JSON.stringify({ gen: 3, at: 1 }));
    expect(() => facade.gens.discardUnapplied(3)).toThrow(expect.objectContaining({ blockCode: 'not_unapplied' }));
    for (const n of [1, 2, 3]) expect(fs.existsSync(path.join(h.dataDir, 'secure', `gen-${n}`))).toBe(true);
  });
});
