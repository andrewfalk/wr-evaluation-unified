// @vitest-environment jsdom
//
// 이름 붙여 저장을 셸의 한 연산으로(REFACTORING_ROADMAP Phase 3 P3-24a — 구간 B 계획 5절). 저장소 상태 채널이 있는 독립형 셸이면
// store-save-named 한 번(새 항목 · 전체 환자 · 바꿀 옛 id)만 부르고, 옛 네 채널을 부르지 않는다. 상태 채널이 없는 셸(옛 표면)과
// 웹은 지금 그대로다(storageLoadPaths.characterization T7이 옛 순서를 지킨다). 거부(STORE_BLOCKED)는 부른 쪽으로 그대로 간다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeBridgeStub } from '../../../testing/bridgeStub';
import { savePatientsData } from '../storage';
import { storeBlockedCode, storeBlockedMessage } from '../../storage/storeBlocked';

afterEach(() => { delete window.electron; localStorage.clear(); });

const patient = (id) => ({ id, data: { shared: { name: `합성 ${id}` }, modules: {}, activeModules: [] } });
const OLD = { id: 'old-1', name: '오전 저장', count: 1, savedAt: '2026-01-01T00:00:00.000Z', patients: [patient('p-1')] };

describe('savePatientsData — 독립형 새 셸', () => {
  it('같은 이름을 덮으면 store-save-named 한 번(바꿀 옛 id 포함) — 옛 네 채널은 부르지 않는다', async () => {
    const saveNamed = vi.fn(() => Promise.resolve({ ok: true }));
    window.electron = makeBridgeStub('standalone', { surface: 'current', overrides: { storeSaveNamed: saveNamed } });
    const patients = [patient('p-1'), patient('p-2')];
    const items = await savePatientsData('오전 저장', patients, [OLD]);
    expect(saveNamed).toHaveBeenCalledTimes(1);
    const [payload] = saveNamed.mock.calls[0];
    expect(payload).toMatchObject({ patients, replacesId: 'old-1' });
    expect(payload.item).toMatchObject({ name: '오전 저장', count: 2, patients });
    expect(items).toEqual([payload.item]);
    for (const key of ['fsDeleteItem', 'fsSaveItem', 'fsSaveAllPatients', 'fsClearAutoSave']) expect(window.electron.__callsOf(key), key).toEqual([]);
  });

  it('새 이름이면 바꿀 옛 id가 없다(null)', async () => {
    const saveNamed = vi.fn(() => Promise.resolve({ ok: true }));
    window.electron = makeBridgeStub('standalone', { surface: 'current', overrides: { storeSaveNamed: saveNamed } });
    await savePatientsData('오후 저장', [patient('p-1')], [OLD]);
    expect(saveNamed.mock.calls[0][0].replacesId).toBeNull();
  });

  it('셸이 거부하면(STORE_BLOCKED) 그대로 던진다 — 부른 쪽이 사유별로 알린다', async () => {
    window.electron = makeBridgeStub('standalone', {
      surface: 'current',
      overrides: { storeSaveNamed: () => Promise.reject(new Error("Error invoking remote method 'store-save-named': Error: STORE_BLOCKED:write_gate")) },
    });
    const err = await savePatientsData('오전 저장', [patient('p-1')], [OLD]).catch((e) => e);
    expect(storeBlockedCode(err)).toBe('write_gate');
    expect(storeBlockedMessage('write_gate')).toMatch(/다시 불러온 뒤/);
  });

  it('상태 채널이 없는 독립형 셸(옛 표면)은 지금 순서 그대로', async () => {
    window.electron = makeBridgeStub('standalone');
    await savePatientsData('오전 저장', [patient('p-1')], [OLD]);
    expect(window.electron.__calls.map((c) => c.key)).toEqual(['fsDeleteItem', 'fsSaveItem', 'fsSaveAllPatients', 'fsClearAutoSave']);
  });
});

describe('storeBlockedCode', () => {
  it('IPC가 앞에 붙인 메시지 안에서도 사유를 찾고, 거부가 아니면 null', () => {
    expect(storeBlockedCode(new Error('STORE_BLOCKED:locked'))).toBe('locked');
    expect(storeBlockedCode(new Error("Error invoking remote method 'x': Error: STORE_BLOCKED:unresolved"))).toBe('unresolved');
    expect(storeBlockedCode(new Error('EIO'))).toBeNull();
    expect(storeBlockedCode(undefined)).toBeNull();
  });
});
