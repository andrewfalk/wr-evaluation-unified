// 독립형 저장소 상태 채널(REFACTORING_ROADMAP Phase 3 P3-24a — 구간 B 계획 5절 · 10절). 새 저장소는 아직 연결하지 않으므로
// 상태는 늘 "옛 방식"이고, 이름 붙여 저장은 옛 저장 헬퍼 위에서 계획의 순서(새 항목 → 되읽기 → 전체 환자 → 옛 id → 자동저장)로
// 한 연산으로 한다. 메인 프로세스를 가짜 electron(scripts/lib/mainHarness.cjs)으로 그대로 실행한다. 픽스처는 지어낸 값이다.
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
  const h = loadMain({ target: 'standalone', userDataDir: path.join(dir, 'userData') });
  await h.ready();
  return asRenderer(h);
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const patient = (id) => ({ id, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z', data: { shared: { name: `합성 ${id}` }, modules: {}, activeModules: [] } });
const savedItem = (id, patients = []) => ({ id, name: `저장본 ${id}`, savedAt: '2026-02-01T00:00:00.000Z', patients });

describe('저장소 상태 채널 — 새 저장소 연결 전(옛 방식)', () => {
  it('상태·다시 검사는 늘 옛 방식(mode legacy)을 보고한다 — 미해결 없음 · 쓰기 열림', async () => {
    const h = await standalone();
    const status = await h.invoke('store-status');
    expect(status).toMatchObject({ mode: 'legacy', lockedReason: null, unresolved: [], writable: { gate: 'open', reloadPending: false }, pendingSettingsResync: false });
    expect(await h.invoke('store-rescan')).toEqual(status);
  });

  it('푸는 동작·보관본 바로 지우기는 대상이 없다 — 아무것도 바꾸지 않는다', async () => {
    const h = await standalone();
    expect(await h.invoke('store-resolve', [{ kind: 'saved', id: 'x', action: 'discard' }])).toEqual({ ok: false, reason: 'not_available' });
    expect(await h.invoke('store-delete-archive', [{ keys: [] }])).toEqual({ ok: false, reason: 'not_available' });
  });

  it('이관 스냅샷은 옛 방식에서 일부만 내주지 않는다 — 빈 값 + blocked', async () => {
    const h = await standalone();
    await h.invoke('fs-save-item', [savedItem('item-1')]);
    expect(await h.invoke('store-migration-snapshot')).toEqual({
      savedItems: [], indexedPatients: [], autoSave: null, customPresets: [],
      summary: { savedItemCount: 0, indexedPatientCount: 0, hasAutosave: false },
      blocked: true, reason: 'store_legacy', items: [],
    });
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
