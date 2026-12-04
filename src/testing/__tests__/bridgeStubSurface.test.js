// 스텁의 새 셸 표면(REFACTORING_ROADMAP Phase 3 P3-24a — 구간 B 계획 9절 "테스트 스텁").
// fixtures/currentShellSurface.json은 G10 골든(electron/__tests__/__goldens__/preload-surface.json)과 키·종류가 같아야 한다.
// 옛 표면(legacyShellSurface.json)은 그대로이고, 기본값도 옛 표면이다.
import { describe, expect, it } from 'vitest';
import golden from '../../../electron/__tests__/__goldens__/preload-surface.json';
import current from '../fixtures/currentShellSurface.json';
import { makeBridgeStub } from '../bridgeStub';

/** 골든 한 키의 종류(스텁의 종류 이름) */
function kindOf(entry) {
  if (!entry || typeof entry !== 'object' || !Array.isArray(entry.calls)) return 'value';
  if (entry.returnsUnsubscribe) return 'subscribe';
  return entry.calls[0]?.method === 'send' ? 'send' : 'invoke';
}
const fromGolden = (file) => Object.fromEntries(Object.entries(golden[file]).map(([k, v]) => [k, kindOf(v)]));

const STORE_KEYS = ['storeGetStatus', 'storeRescan', 'storeResolve', 'storeDeleteArchive', 'storeSaveNamed', 'storeMigrationSnapshot', 'onStoreStatusChanged'];

describe('스텁의 새 셸 표면 = preload 골든', () => {
  it('두 타깃의 키와 종류가 골든과 같다', () => {
    expect(current.standalone).toEqual(fromGolden('preload-standalone.js'));
    expect(current.intranet).toEqual(fromGolden('preload-intranet.js'));
  });

  it('current 표면의 독립형 스텁은 저장소 상태 7키를 갖고, 옛 표면(기본)은 갖지 않는다', () => {
    const now = makeBridgeStub('standalone', { surface: 'current' });
    for (const key of STORE_KEYS) expect(typeof now[key], key).toBe('function');
    expect(now.buildTarget).toBe('standalone');
    const old = makeBridgeStub('standalone');
    for (const key of STORE_KEYS) expect(old[key], key).toBeUndefined();
    expect(makeBridgeStub('intranet', { surface: 'current' }).storeGetStatus).toBeUndefined();
  });

  it('current 표면에도 없는 키를 overrides로 주면 오류 · 모르는 표면 이름도 오류', () => {
    expect(() => makeBridgeStub('intranet', { surface: 'current', overrides: { storeGetStatus: () => null } })).toThrow(/not on the intranet shell surface/);
    expect(() => makeBridgeStub('standalone', { surface: 'next' })).toThrow(/unknown surface/);
  });

  it('구독 키는 리스너를 보관하고 __emit으로 흉내 낸다', () => {
    const stub = makeBridgeStub('standalone', { surface: 'current' });
    const got = [];
    const off = stub.onStoreStatusChanged((s) => got.push(s));
    stub.__emit('onStoreStatusChanged', { mode: 'locked' });
    off();
    stub.__emit('onStoreStatusChanged', { mode: 'plain' });
    expect(got).toEqual([{ mode: 'locked' }]);
  });
});
