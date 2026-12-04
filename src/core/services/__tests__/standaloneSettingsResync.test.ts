// @vitest-environment jsdom
//
// 세대 전환 뒤 설정 맞추기(REFACTORING_ROADMAP Phase 3 P3-27b): 셸의 설정으로 localStorage 사본을 맞추고 → 알리고 → 다시 불러온다.
// 알리기가 거부되면 다시 불러오지 않는다. 키 값은 지어낸 값이다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resyncSettingsAndReload } from '../standaloneSettingsResync';

const KEY = 'wrEvalUnifiedSettings';
afterEach(() => { localStorage.clear(); });
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null');

describe('resyncSettingsAndReload', () => {
  it('셸의 설정으로 사본을 바꾸고(옛 세대의 칸은 남기지 않는다) 알린 뒤 다시 불러온다 — 정리 전 옛 AI 키 칸은 둔다', async () => {
    localStorage.setItem(KEY, JSON.stringify({ theme: 'old', onlyInOld: true, geminiApiKey: 'x-local-test' }));
    const order: string[] = [];
    const ok = await resyncSettingsAndReload({
      loadShellSettings: async () => { order.push('load'); return { theme: 'restored' }; },
      notifyResynced: async () => { order.push(`notify:${stored().theme}`); return { ok: true }; },
      reload: () => order.push('reload'),
    });
    expect(ok).toBe(true);
    expect(order).toEqual(['load', 'notify:restored', 'reload']);
    expect(stored()).toEqual({ theme: 'restored', geminiApiKey: 'x-local-test' });
  });

  it('복원된 세대에 설정이 없으면 빈 설정으로 맞춘다', async () => {
    localStorage.setItem(KEY, JSON.stringify({ theme: 'old' }));
    const reload = vi.fn();
    await resyncSettingsAndReload({ loadShellSettings: async () => null, notifyResynced: async () => ({ ok: true }), reload });
    expect(stored()).toEqual({});
    expect(reload).toHaveBeenCalledOnce();
  });

  it('셸이 알리기를 거부하면 다시 불러오지 않는다(쓰기는 닫힌 채 — 다음 시작이 다시 한다)', async () => {
    const reload = vi.fn();
    expect(await resyncSettingsAndReload({ loadShellSettings: async () => ({}), notifyResynced: async () => ({ ok: false, reason: 'locked' }), reload })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
