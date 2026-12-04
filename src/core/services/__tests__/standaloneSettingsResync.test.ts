// @vitest-environment jsdom
//
// 세대 전환 뒤 설정 맞추기(REFACTORING_ROADMAP Phase 3 P3-27b): 셸의 설정으로 localStorage 사본을 맞추고 → 알린다(다시 불러오기는
// 셸이 한다). 키 값은 지어낸 값이다.
import { afterEach, describe, expect, it } from 'vitest';
import { resyncSettings } from '../standaloneSettingsResync';

const KEY = 'wrEvalUnifiedSettings';
afterEach(() => { localStorage.clear(); });
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null');

describe('resyncSettings', () => {
  it('셸의 설정으로 사본을 바꾸고(옛 세대의 칸은 남기지 않는다) 알린다 — 정리 전 옛 AI 키 칸은 둔다', async () => {
    localStorage.setItem(KEY, JSON.stringify({ theme: 'old', onlyInOld: true, geminiApiKey: 'x-local-test' }));
    const order: string[] = [];
    const ok = await resyncSettings({
      loadShellSettings: async () => { order.push('load'); return { theme: 'restored' }; },
      notifyResynced: async () => { order.push(`notify:${stored().theme}`); return { ok: true }; },
    });
    expect(ok).toBe(true);
    expect(order).toEqual(['load', 'notify:restored']);
    expect(stored()).toEqual({ theme: 'restored', geminiApiKey: 'x-local-test' });
  });

  it('복원된 세대에 설정이 없으면 빈 설정으로 맞춘다', async () => {
    localStorage.setItem(KEY, JSON.stringify({ theme: 'old' }));
    expect(await resyncSettings({ loadShellSettings: async () => null, notifyResynced: async () => ({ ok: true }) })).toBe(true);
    expect(stored()).toEqual({});
  });

  it('셸이 알리기를 거부하면 false(쓰기는 닫힌 채 — 화면의 다시 시도 · 다음 시작)', async () => {
    expect(await resyncSettings({ loadShellSettings: async () => ({}), notifyResynced: async () => ({ ok: false, reason: 'locked' }) })).toBe(false);
  });
});
