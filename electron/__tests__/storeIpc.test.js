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

  it('푸는 동작·보관본 바로 지우기는 아직 연결하지 않았다(P3-24c)', async () => {
    const h = await standalone();
    expect(await h.invoke('store-resolve', [{ kind: 'saved', id: 'x', action: 'discard' }])).toEqual({ ok: false, reason: 'not_available' });
    expect(await h.invoke('store-delete-archive', [{ keys: [] }])).toEqual({ ok: false, reason: 'not_available' });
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
