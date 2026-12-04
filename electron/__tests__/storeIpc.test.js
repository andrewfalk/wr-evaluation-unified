// 독립형 저장소 상태 채널(REFACTORING_ROADMAP Phase 3 P3-24a · P3-24b 연결 — 구간 B 계획 5절 · 10절 · 원칙 8). 채널은 저장소 파사드
// (electron/main/fs/storeRuntime.js가 창을 만들기 전에 준비)를 쓴다. 메인 프로세스를 가짜 electron(scripts/lib/mainHarness.cjs)으로
// 그대로 실행한다. 픽스처는 지어낸 값이다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { loadMain } = require('../../scripts/lib/mainHarness.cjs');

const tempDirs = [];
/** 하네스의 invoke({ value } | { thrown })를 렌더러의 ipcRenderer.invoke처럼 값 또는 거부로 바꾼다. */
function asRenderer(raw) {
  return {
    raw,
    async invoke(channel, args = []) {
      const r = await raw.invoke(channel, args);
      if ('thrown' in r) throw new Error(r.thrown);
      return r.value;
    },
  };
}
async function standalone() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-store-ipc-'));
  tempDirs.push(dir);
  const userDataDir = path.join(dir, 'userData');
  const h = loadMain({ target: 'standalone', userDataDir });
  await h.ready();
  return { ...asRenderer(h), userDataDir };
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const patient = (id) => ({ id, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z', data: { shared: { name: `합성 ${id}` }, modules: {}, activeModules: [] } });
const savedItem = (id, patients = []) => ({ id, name: `저장본 ${id}`, savedAt: '2026-02-01T00:00:00.000Z', patients });

describe('저장소 상태 채널 — 연결된 저장소(P3-24b)', () => {
  it('새 PC(암호화 가능)는 빈 암호화 저장소로 열린다 — 상태·다시 검사', async () => {
    const h = await standalone();
    const status = await h.invoke('store-status');
    expect(status).toMatchObject({ mode: 'encrypted', lockedReason: null, unresolved: [], writable: { gate: 'open', reloadPending: false }, pendingSettingsResync: false, discarded: [] });
    expect(await h.invoke('store-rescan')).toEqual(status);
  });

  it('암호화를 쓸 수 없는 PC는 평문 유지 모드로 연다', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-store-ipc-'));
    tempDirs.push(dir);
    const raw = loadMain({ target: 'standalone', userDataDir: path.join(dir, 'userData'), encryptionAvailable: () => false });
    await raw.ready();
    expect(await asRenderer(raw).invoke('store-status')).toMatchObject({ mode: 'plain' });
  });

  it('개발 실행이 기본 userData를 쓰면(원칙 8) 저장소를 열지 않는다 — 읽기·쓰기 모두 거부, 아무 파일도 만들지 않는다', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-store-ipc-'));
    tempDirs.push(dir);
    const appData = path.join(dir, 'appData');
    const userData = path.join(appData, 'WR-Evaluation-Unified'); // 대소문자만 다른 기본 경로
    const raw = loadMain({ target: 'standalone', userDataDir: userData, appDataDir: appData, isPackaged: false });
    await raw.ready();
    const h = asRenderer(raw);
    expect(await h.invoke('store-status')).toMatchObject({ mode: 'locked', lockedReason: 'dev_default_userdata' });
    await expect(h.invoke('fs-load-items')).rejects.toThrow('STORE_BLOCKED:locked');
    await expect(h.invoke('fs-save-item', [savedItem('item-1')])).rejects.toThrow('STORE_BLOCKED:locked');
    expect(fs.existsSync(path.join(userData, 'wr-eval-data'))).toBe(false);
  });

  it('패키지된 실행은 기본 userData에서도 연다(개발 실행 보호는 패키지되지 않은 실행만)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-store-ipc-'));
    tempDirs.push(dir);
    const appData = path.join(dir, 'appData');
    const raw = loadMain({ target: 'standalone', userDataDir: path.join(appData, 'wr-evaluation-unified'), appDataDir: appData, isPackaged: true });
    await raw.ready();
    expect(await asRenderer(raw).invoke('store-status')).toMatchObject({ mode: 'encrypted' });
  });

  it('주기 작업의 첫 실행이 화면의 첫 호출보다 먼저 돌아도 첫 호출의 밀어 주기는 그대로다(P3-24c-1의 경쟁)', async () => {
    const h = await standalone();
    await new Promise((r) => setTimeout(r, 50)); // 창을 만든 직후의 주기 작업(다음 차례)이 먼저 끝난다
    const pushes = () => h.raw.log.filter((e) => e.type === 'webContents.send' && e.channel === 'store-status-changed');
    expect(pushes()).toEqual([]);
    await h.invoke('fs-load-items');
    expect(pushes()).toHaveLength(1);
  });

  it('상태가 바뀌면 메인 창에 밀어 준다(store-status-changed) — 바뀌지 않으면 다시 보내지 않는다', async () => {
    const h = await standalone();
    const pushes = () => h.raw.log.filter((e) => e.type === 'webContents.send' && e.channel === 'store-status-changed');
    await h.invoke('fs-load-items');
    const n0 = pushes().length;
    await h.invoke('fs-load-items');
    expect(pushes()).toHaveLength(n0); // 같은 상태
    const genDir = path.join(h.userDataDir, 'wr-eval-data', 'secure', 'gen-1', 'saved');
    fs.mkdirSync(genDir, { recursive: true });
    fs.writeFileSync(path.join(genDir, 'broken.enc'), '{ not an envelope');
    await h.invoke('fs-load-items');
    const last = pushes().at(-1);
    expect(pushes()).toHaveLength(n0 + 1);
    expect(last.args[0].unresolved).toEqual([expect.objectContaining({ kind: 'saved', id: 'broken', reason: 'enc_unreadable' })]);
  });

  it('푸는 동작은 사유가 없는 요청을 거부한다 — 보관본 바로 지우기는 지울 것이 없으면 확인 창 없이 알린다', async () => {
    const h = await standalone();
    expect(await h.invoke('store-resolve', [{ kind: 'saved', id: 'x', action: 'discard' }])).toEqual({ ok: false, reason: 'bad_request' });
    expect(await h.invoke('store-delete-archive', [{ keys: [] }])).toMatchObject({ ok: false, reason: 'nothing_to_delete' });
    expect(await h.invoke('store-delete-archive', [{ target: 'plain_pending' }])).toEqual({ ok: false, reason: 'nothing_to_delete' });
    expect(await h.invoke('store-delete-archive', [{ target: 'other' }])).toEqual({ ok: false, reason: 'bad_request' });
    expect(await h.invoke('store-delete-archive', [{ keys: 'x' }])).toEqual({ ok: false, reason: 'bad_request' });
    expect(h.raw.log.filter((e) => e.type === 'dialog.showMessageBox')).toEqual([]);
  });

  it('이관 스냅샷은 한 번에 전부(데이터 전체) — 읽지 못한 항목이 있으면 전체를 막는다', async () => {
    const h = await standalone();
    await h.invoke('fs-save-item', [savedItem('item-1')]);
    expect(await h.invoke('store-migration-snapshot')).toMatchObject({ summary: { savedItemCount: 1, indexedPatientCount: 0, hasAutosave: false } });
    const genDir = path.join(h.userDataDir, 'wr-eval-data', 'secure', 'gen-1', 'saved');
    fs.writeFileSync(path.join(genDir, 'item-2.enc'), '{ not an envelope');
    expect(await h.invoke('store-migration-snapshot')).toMatchObject({ blocked: true, reason: 'store_unresolved', savedItems: [] });
  });
});

describe('store-save-named — 이름 붙여 저장을 한 연산으로', () => {
  async function seeded() {
    const h = await standalone();
    await h.invoke('fs-save-item', [savedItem('old-1', [patient('p-1')])]);
    await h.invoke('fs-save-autosave', [{ patients: [patient('p-1')], savedAt: '2026-03-01T00:00:00.000Z' }]);
    return h;
  }

  it('새 항목 저장 → 전체 환자 저장 → 옛 id와 자동저장을 지운다', async () => {
    const h = await seeded();
    const res = await h.invoke('store-save-named', [{ item: savedItem('new-1', [patient('p-1'), patient('p-2')]), patients: [patient('p-1'), patient('p-2')], replacesId: 'old-1' }]);
    expect(res).toEqual({ ok: true });
    expect((await h.invoke('fs-load-items')).map((i) => i.id)).toEqual(['new-1']);
    expect((await h.invoke('fs-load-all-patients')).map((p) => p.id)).toEqual(['p-1', 'p-2']);
    expect(await h.invoke('fs-load-autosave')).toBeNull();
  });

  it('바꿀 옛 id가 없으면(새 이름 저장) 옛 항목을 건드리지 않는다', async () => {
    const h = await seeded();
    await h.invoke('store-save-named', [{ item: savedItem('new-1'), patients: [patient('p-1')] }]);
    expect((await h.invoke('fs-load-items')).map((i) => i.id).sort()).toEqual(['new-1', 'old-1']);
  });

  it('id가 규칙 밖이면 맨 앞에서 거부하고 아무것도 쓰지 않는다', async () => {
    for (const payload of [
      { item: savedItem('bad id'), patients: [] },
      { item: savedItem('new-1'), patients: [patient('bad/id')] },
      { item: savedItem('new-1'), patients: [], replacesId: '../x' },
    ]) {
      const h = await seeded();
      await expect(h.invoke('store-save-named', [payload])).rejects.toThrow(/Invalid id/);
      expect((await h.invoke('fs-load-items')).map((i) => i.id)).toEqual(['old-1']);
      expect(await h.invoke('fs-load-autosave')).not.toBeNull();
    }
  });

  it('전체 환자 저장이 도중에 실패하면 옛 항목과 자동저장이 남는다(새 항목이 먼저 저장돼 있다)', async () => {
    const h = await seeded();
    const broken = patient('p-2');
    broken.self = broken; // 글자로 바꿀 수 없는 값 — 환자 파일 쓰기가 실패한다
    await expect(h.invoke('store-save-named', [{ item: savedItem('new-1'), patients: [patient('p-1'), broken], replacesId: 'old-1' }])).rejects.toThrow();
    expect((await h.invoke('fs-load-items')).map((i) => i.id).sort()).toEqual(['new-1', 'old-1']);
    expect(await h.invoke('fs-load-autosave')).not.toBeNull();
  });
});

describe('fs 채널 입력 검사(P3-24b 검토)', () => {
  it('전체 저장에 배열이 아닌 값(null · 객체 · 인자 없음)을 주면 거부하고 목록을 그대로 둔다', async () => {
    const h = await standalone();
    await h.invoke('fs-save-all-patients', [[patient('p-1'), patient('p-2')]]);
    for (const args of [[null], [{ not: 'array' }], []]) {
      await expect(h.invoke('fs-save-all-patients', args), JSON.stringify(args)).rejects.toThrow(/array/);
      expect((await h.invoke('fs-load-all-patients')).map((p) => p.id)).toEqual(['p-1', 'p-2']);
    }
  });
});

describe('저장소 상태 채널은 독립형 전용', () => {
  it('인트라넷 셸에는 등록되지 않는다', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-store-ipc-'));
    tempDirs.push(dir);
    const h = loadMain({ target: 'intranet', userDataDir: path.join(dir, 'userData') });
    await h.ready();
    for (const ch of ['store-status', 'store-rescan', 'store-resolve', 'store-delete-archive', 'store-save-named', 'store-migration-snapshot']) {
      await expect(h.invoke(ch), ch).rejects.toThrow(/핸들러가 없다/);
    }
  });
});

describe('보관본 바로 지우기 · 다시 시도 · 저장소 잠금 넘겨받기(P3-24c-1)', () => {
  const { writeLegacyFixture } = require('../../scripts/lib/storeFixture.cjs');
  async function at(userDataDir, o = {}) {
    const h = loadMain({ target: 'standalone', userDataDir, ...o });
    await h.ready();
    return { ...asRenderer(h), userDataDir };
  }
  function newUserData() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-store-ipc-'));
    tempDirs.push(dir);
    return path.join(dir, 'userData');
  }
  const archiveFiles = (ud) => {
    const out = [];
    const walk = (d) => { for (const n of fs.readdirSync(d)) { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) walk(p); else if (n !== 'manifest.json') out.push(p); } };
    walk(path.join(ud, 'wr-eval-data', 'plain-archive'));
    return out;
  };
  /** 이전한 암호화본을 쓴 지 이틀 지난 것으로(바로 지우기의 "쓴 지 하루" 조건) */
  const ageCopies = (ud) => {
    const p = path.join(ud, 'wr-eval-data', 'store-meta.json');
    const m = JSON.parse(fs.readFileSync(p, 'utf8'));
    for (const r of Object.values(m.durability)) r.wallAt -= 2 * 24 * 60 * 60 * 1000;
    fs.writeFileSync(p, JSON.stringify(m));
  };

  it('이전 전 원본: 확인 창에서 취소하면 그대로, 계속하면 암호화본이 있는 것만 지운다', async () => {
    const ud = newUserData();
    writeLegacyFixture(path.join(ud, 'wr-eval-data'), { patients: 2, items: 1 });
    const first = await at(ud);
    expect(await first.invoke('store-status')).toMatchObject({ mode: 'encrypted' });
    const n = archiveFiles(ud).length;
    expect(n).toBeGreaterThan(0);
    // 쓴 지 하루가 지나지 않은 사본뿐이면 지울 것이 없다
    expect(await first.invoke('store-delete-archive', [{}])).toMatchObject({ ok: false, reason: 'nothing_to_delete' });
    ageCopies(ud);
    const cancel = await at(ud, { dialogResponses: [0] });
    // 보관 삭제 직전에 정합 검사를 한다(4절) — 이전 뒤 새로 생긴 평문이 미해결로 올라온다
    fs.writeFileSync(path.join(ud, 'wr-eval-data', 'saved', 'item-z.json'), JSON.stringify(savedItem('item-z')));
    expect(await cancel.invoke('store-delete-archive', [{}])).toEqual({ ok: false, reason: 'user_canceled' });
    expect((await cancel.invoke('store-status')).unresolved).toEqual([expect.objectContaining({ kind: 'saved', id: 'item-z', reason: 'stray_plain' })]);
    const [box] = cancel.raw.log.filter((e) => e.type === 'dialog.showMessageBox');
    expect(box.options).toMatchObject({ buttons: ['취소', '계속'], cancelId: 0, defaultId: 0 });
    expect(box.options.message).toContain(`${n}개`);
    expect(archiveFiles(ud)).toHaveLength(n);
    const go = await at(ud, { dialogResponses: [1] });
    const r = await go.invoke('store-delete-archive', [{}]);
    expect(r).toMatchObject({ ok: true });
    expect(r.deleted).toHaveLength(n);
    expect(archiveFiles(ud)).toHaveLength(0);
    expect((await go.invoke('store-status')).archive.items).toBe(0);
  });

  it('다시 읽기(열린 저장소): 이전 뒤 새로 생긴 평문을 정합 검사로 찾아 미해결로 올린다', async () => {
    const ud = newUserData();
    const h = await at(ud);
    fs.mkdirSync(path.join(ud, 'wr-eval-data', 'saved'), { recursive: true });
    fs.writeFileSync(path.join(ud, 'wr-eval-data', 'saved', 'item-z.json'), JSON.stringify(savedItem('item-z')));
    expect((await h.invoke('store-rescan')).unresolved).toEqual([expect.objectContaining({ kind: 'saved', id: 'item-z', reason: 'stray_plain' })]);
    expect(h.raw.log.filter((e) => e.type === 'webContents.reload')).toEqual([]);
  });

  it('확인 창이 떠 있는 사이 근거가 바뀐 보관본은 계속을 골라도 지우지 않는다(창이 닫힌 뒤 다시 판정 — 5절)', async () => {
    const ud = newUserData();
    writeLegacyFixture(path.join(ud, 'wr-eval-data'), { patients: 2, items: 1 });
    await at(ud);
    const n = archiveFiles(ud).length;
    ageCopies(ud);
    const enc = path.join(ud, 'wr-eval-data', 'secure', 'gen-1', 'saved', 'item-1.enc');
    const h = await at(ud, { dialogResponses: [() => { fs.writeFileSync(enc, '{ not an envelope'); return 1; }] });
    const r = await h.invoke('store-delete-archive', [{}]);
    expect(r.ok).toBe(true);
    expect(r.deleted).toHaveLength(n - 1);
    expect(r.kept).toEqual(expect.arrayContaining([expect.objectContaining({ key: expect.stringMatching(/saved\/item-1\.json$/), reason: 'current_unreadable' })]));
    expect(archiveFiles(ud).map((p) => path.basename(p))).toEqual(['item-1.json']);
  });

  it('관리 밖 평문 지연 삭제함: 다시 검사하면 상태에 보이고, 확인 창에서 계속하면 지운다', async () => {
    const ud = newUserData();
    const h = await at(ud, { dialogResponses: [0, 1] });
    fs.mkdirSync(path.join(ud, 'wr-eval-data', 'pending-delete', 'b1', 'saved'), { recursive: true });
    fs.writeFileSync(path.join(ud, 'wr-eval-data', 'pending-delete', 'b1', 'saved', 'x.json'), '{}');
    expect((await h.invoke('store-rescan')).plainPending).toEqual({ batches: 1 });
    expect(await h.invoke('store-delete-archive', [{ target: 'plain_pending' }])).toEqual({ ok: false, reason: 'user_canceled' });
    expect(fs.readdirSync(path.join(ud, 'wr-eval-data', 'pending-delete'))).toEqual(['b1']);
    expect(await h.invoke('store-delete-archive', [{ target: 'plain_pending' }])).toEqual({ ok: true, deleted: ['b1'], kept: [] });
    expect(fs.readdirSync(path.join(ud, 'wr-eval-data', 'pending-delete'))).toEqual([]);
  });

  it('다시 시도: 잠김이 지나가면 저장소를 다시 열고 창을 다시 불러온다 — 아직 잠겼으면 다시 불러오지 않는다', async () => {
    const ud = newUserData();
    const lock = path.join(ud, 'wr-eval-data', 'store.lock');
    fs.mkdirSync(path.dirname(lock), { recursive: true });
    fs.writeFileSync(lock, `${process.ppid}:other`); // 살아 있는 다른 프로세스(개발 실행 — 단일 실행 잠금 없음)
    const h = await at(ud);
    expect(await h.invoke('store-status')).toMatchObject({ mode: 'locked', lockedReason: 'store_busy' });
    expect(await h.invoke('store-rescan')).toMatchObject({ mode: 'locked', lockedReason: 'store_busy' });
    const reloads = () => h.raw.log.filter((e) => e.type === 'webContents.reload');
    expect(reloads()).toEqual([]);
    fs.rmSync(lock);
    expect(await h.invoke('store-rescan')).toMatchObject({ mode: 'encrypted' });
    expect(reloads()).toHaveLength(1);
    expect(await h.invoke('fs-load-items')).toEqual([]);
  });

  it('패키지된 실행(단일 실행 잠금을 쥠)은 살아 있는 다른 pid의 잠금 가운데 패키지된 실행이 쓴 것만 넘겨받아 연다(위험 16)', async () => {
    const ud = newUserData();
    const lock = path.join(ud, 'wr-eval-data', 'store.lock');
    fs.mkdirSync(path.dirname(lock), { recursive: true });
    fs.writeFileSync(lock, `${process.ppid}:p:other`);
    const h = await at(ud, { isPackaged: true });
    expect(await h.invoke('store-status')).toMatchObject({ mode: 'encrypted' });
    expect(fs.existsSync(lock)).toBe(false); // 넘겨받고 준비가 끝나면 놓는다

    // 살아 있는 개발 실행이 쓴 잠금은 넘겨받지 않는다(같은 --user-data-dir를 쓰는 개발 실행 — P3-24c-1 검토)
    const ud2 = newUserData();
    const lock2 = path.join(ud2, 'wr-eval-data', 'store.lock');
    fs.mkdirSync(path.dirname(lock2), { recursive: true });
    fs.writeFileSync(lock2, `${process.ppid}:d:other`);
    const h2 = await at(ud2, { isPackaged: true });
    expect(await h2.invoke('store-status')).toMatchObject({ mode: 'locked', lockedReason: 'store_busy' });

  });
});

describe('푸는 동작 채널(store-resolve — P3-24c-2)', () => {
  async function at(o = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-store-ipc-'));
    tempDirs.push(dir);
    const userDataDir = path.join(dir, 'userData');
    const h = loadMain({ target: 'standalone', userDataDir, ...o });
    await h.ready();
    return { ...asRenderer(h), userDataDir, data: path.join(userDataDir, 'wr-eval-data') };
  }
  /** 이전 뒤 새로 생긴 평문 하나를 미해결로 올린다 */
  async function withStray(h) {
    fs.mkdirSync(path.join(h.data, 'saved'), { recursive: true });
    fs.writeFileSync(path.join(h.data, 'saved', 'item-z.json'), JSON.stringify(savedItem('item-z')));
    const [u] = (await h.invoke('store-rescan')).unresolved;
    expect(u).toMatchObject({ kind: 'saved', id: 'item-z', reason: 'stray_plain', actions: ['import', 'import_as_copy', 'discard'] });
    return u;
  }
  const req = (u, action) => ({ action, kind: u.kind, id: u.id, reason: u.reason, detail: u.detail ?? null });
  const boxes = (h) => h.raw.log.filter((e) => e.type === 'dialog.showMessageBox');
  const reloads = (h) => h.raw.log.filter((e) => e.type === 'webContents.reload');

  it('잘못된 요청 · 지금 목록에 없는 항목 · 표에 없는 동작은 확인 창 없이 거부한다', async () => {
    const h = await at();
    expect(await h.invoke('store-resolve', [null])).toEqual({ ok: false, reason: 'bad_request' });
    expect(await h.invoke('store-resolve', [{ action: 'wipe', kind: 'saved', reason: 'stray_plain' }])).toEqual({ ok: false, reason: 'bad_request' });
    expect(await h.invoke('store-resolve', [{ action: 'discard', kind: 'saved', id: 'nope', reason: 'stray_plain' }])).toEqual({ ok: false, reason: 'not_found' });
    const u = await withStray(h);
    expect(await h.invoke('store-resolve', [{ ...req(u, 'discard'), detail: 'x' }])).toEqual({ ok: false, reason: 'not_found' });
    expect(await h.invoke('store-resolve', [req(u, 'reread')])).toEqual({ ok: false, reason: 'not_allowed' });
    expect(boxes(h)).toEqual([]);
  });

  it('확인 창에서 취소하면 그대로, 계속하면 풀고 창을 다시 불러온다', async () => {
    const h = await at({ dialogResponses: [0, 1] });
    const u = await withStray(h);
    expect(await h.invoke('store-resolve', [req(u, 'import')])).toEqual({ ok: false, reason: 'user_canceled' });
    expect(boxes(h)[0].options).toMatchObject({ title: '새로 생긴 데이터 들이기', message: '저장 항목 item-z을(를) 지금 데이터에 들입니다.', buttons: ['취소', '계속'], cancelId: 0 });
    expect((await h.invoke('store-status')).unresolved).toHaveLength(1);
    expect(reloads(h)).toEqual([]);
    expect(await h.invoke('store-resolve', [req(u, 'import')])).toMatchObject({ ok: true, action: 'import' });
    expect(reloads(h)).toHaveLength(1);
    expect((await h.invoke('store-status')).unresolved).toEqual([]);
    expect((await h.invoke('fs-load-items')).map((i) => i.id)).toEqual(['item-z']);
  });

  it('확인 창이 떠 있는 사이 원천이 사라지면 계속을 골라도 하지 않는다(창이 닫힌 뒤 다시 검사)', async () => {
    let data;
    const h = await at({ dialogResponses: [() => { fs.rmSync(path.join(data, 'saved', 'item-z.json')); return 1; }] });
    data = h.data;
    const u = await withStray(h);
    // 들이기로 본다(버리기는 원천이 없으면 미해결만 내린다 — 멈춤 ② T2)
    expect(await h.invoke('store-resolve', [req(u, 'import')])).toEqual({ ok: false, reason: 'source_missing' });
    expect(reloads(h)).toEqual([]);
  });

  it('다시 읽기는 확인 창 없이 읽지 못한 항목을 다시 읽는다', async () => {
    const h = await at();
    await h.invoke('fs-save-item', [savedItem('item-1')]);
    const file = path.join(h.data, 'secure', 'gen-1', 'saved', 'item-1.enc');
    const good = fs.readFileSync(file);
    fs.writeFileSync(file, '{ not an envelope');
    await h.invoke('fs-load-items');
    const [u] = (await h.invoke('store-status')).unresolved;
    expect(u).toMatchObject({ reason: 'enc_unreadable', actions: ['reread', 'discard'] });
    fs.writeFileSync(file, good);
    const r = await h.invoke('store-resolve', [req(u, 'reread')]);
    expect(r).toMatchObject({ ok: true, action: 'reread', status: { unresolved: [] } });
    expect(boxes(h)).toEqual([]);
  });
});

describe('잠김 단위의 푸는 동작 채널(store-resolve — P3-24c-3)', () => {
  const { writeLegacyFixture } = require('../../scripts/lib/storeFixture.cjs');
  async function lockedAt(o = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-store-ipc-'));
    tempDirs.push(dir);
    const userDataDir = path.join(dir, 'userData');
    const data = path.join(userDataDir, 'wr-eval-data');
    writeLegacyFixture(data, { patients: 1, items: 1 });
    const first = loadMain({ target: 'standalone', userDataDir });
    await first.ready(); // 이전(보관 원본이 생긴다)
    fs.writeFileSync(path.join(data, 'store-pointer.json'), '{ broken');
    const h = loadMain({ target: 'standalone', userDataDir, ...o });
    await h.ready();
    return { ...asRenderer(h), data };
  }
  const boxes = (h) => h.raw.log.filter((e) => e.type === 'dialog.showMessageBox');
  const reloads = (h) => h.raw.log.filter((e) => e.type === 'webContents.reload');

  it('떼어 두고 새로 시작: 취소하면 그대로 · 보관 원본으로 다시 시작하면 다시 이전하고 창을 다시 불러온다', async () => {
    const h = await lockedAt({ dialogResponses: [0, 1] });
    expect(await h.invoke('store-status')).toMatchObject({ mode: 'locked', lockedReason: 'state_unreadable', lockActions: ['retry', 'detach'], lockHasArchive: true });
    expect(await h.invoke('store-resolve', [{ action: 'detach' }])).toEqual({ ok: false, reason: 'user_canceled' });
    expect(boxes(h)[0].options).toMatchObject({ title: '떼어 두고 새로 시작', buttons: ['취소', '이전 전 원본으로 다시 시작', '빈 저장소로 시작'], cancelId: 0 });
    expect(reloads(h)).toEqual([]);
    const r = await h.invoke('store-resolve', [{ action: 'detach' }]);
    expect(r).toMatchObject({ ok: true, action: 'detach' });
    expect(r.restored).toBeGreaterThan(0);
    expect(reloads(h)).toHaveLength(1);
    expect(await h.invoke('store-status')).toMatchObject({ mode: 'encrypted' });
    expect((await h.invoke('fs-load-items')).map((i) => i.id)).toEqual(['item-1']);
  });

  it('빈 저장소로 시작을 고르면 원본을 되살리지 않는다 · 잠기지 않았으면 · 쓸 수 없는 동작이면 창 없이 거부', async () => {
    const h = await lockedAt({ dialogResponses: [2] });
    expect(await h.invoke('store-resolve', [{ action: 'choose_generation', gen: 1 }])).toEqual({ ok: false, reason: 'not_allowed' });
    const r = await h.invoke('store-resolve', [{ action: 'detach' }]);
    expect(r).toMatchObject({ ok: true, restored: 0 });
    expect(await h.invoke('fs-load-items')).toEqual([]);
    expect(await h.invoke('store-resolve', [{ action: 'detach' }])).toEqual({ ok: false, reason: 'not_locked' });
    expect(boxes(h)).toHaveLength(1);
  });
});

describe('AI API 키 저장소 채널(P3-25a)', () => {
  it('상태 · 정하기 · 지우기 · 옛 키 들이기 — 돌려주는 값에 키가 없다 · 잘못된 요청은 사유로', async () => {
    const h = await standalone();
    expect(await h.invoke('ai-key-status')).toEqual({ available: true, mode: 'encrypted', keys: { gemini: { state: 'unset' }, claude: { state: 'unset' } } });
    const set = await h.invoke('ai-key-set', [{ provider: 'gemini', key: 'test-key-one' }]);
    expect(set).toEqual({ ok: true, status: { available: true, mode: 'encrypted', keys: { gemini: { state: 'set' }, claude: { state: 'unset' } } } });
    expect(JSON.stringify(set)).not.toContain('test-key-one');
    // gemini는 정해진 키와 다른 값이 남음(leftover) · claude는 방금 들임(재부팅 확인 전이라 아직 지우지 않음 — P3-25b)
    expect(await h.invoke('ai-key-adopt-legacy', [{ gemini: 'local-g', claude: 'local-c' }])).toEqual({ ok: true, adopted: ['claude'], keys: { gemini: { state: 'set' }, claude: { state: 'set' } }, removable: [], leftover: ['gemini'] });
    expect((await h.invoke('ai-key-clear', [{ provider: 'claude' }])).status.keys.claude).toEqual({ state: 'cleared' });
    expect(await h.invoke('ai-key-set', [{ provider: 'gemini', key: 'has space' }])).toEqual({ ok: false, reason: 'bad_key' });
    expect(await h.invoke('ai-key-set', [{ provider: 'other', key: 'k' }])).toEqual({ ok: false, reason: 'bad_provider' });
    expect(await h.invoke('ai-key-set', ['x'])).toEqual({ ok: false, reason: 'bad_request' });
    expect(await h.invoke('ai-key-adopt-legacy', [[1]])).toEqual({ ok: false, reason: 'bad_request' });
    expect(fs.readFileSync(path.join(h.userDataDir, 'wr-eval-data', 'secure', 'secrets.enc'), 'utf8')).not.toContain('test-key-one');
  });
});
