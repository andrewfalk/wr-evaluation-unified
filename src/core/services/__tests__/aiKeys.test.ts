// @vitest-environment jsdom
//
// 독립형 AI 키의 화면 쪽(REFACTORING_ROADMAP Phase 3 P3-25b — 구간 B 계획 7절): 1회 정리 · localStorage 쓰기의 키 칸 보존 · L9 마감.
// 키 값은 지어낸 값이다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepLocalAiKeys, readLocalAiKeys, removeLocalAiKeys, syncLegacyAiKeys } from '../aiKeys';
import { isAllowedModel, DEFAULT_GEMINI_MODEL } from '@wr/contracts/aiModels';
import { DEFAULT_SETTINGS } from '../../utils/data';

const KEY = 'wrEvalUnifiedSettings';
type Win = { electron?: unknown };
const win = window as unknown as Win;
afterEach(() => { delete win.electron; localStorage.clear(); });
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null');

function bridge(adopt: (local: unknown) => unknown) {
  const adoptLegacy = vi.fn(async (local: unknown) => adopt(local));
  win.electron = { aiKeyStatus: vi.fn(), aiKeySet: vi.fn(), aiKeyClear: vi.fn(), aiKeyAdoptLegacy: adoptLegacy };
  return adoptLegacy;
}

describe('1회 정리(syncLegacyAiKeys)', () => {
  it('localStorage의 두 값을 셸에 넘기고, 지워도 된다고 한 키만 뺀다(다른 설정은 그대로)', async () => {
    localStorage.setItem(KEY, JSON.stringify({ theme: 'dark', geminiApiKey: 'g-local', claudeApiKey: 'c-local' }));
    const adopt = bridge(() => ({ ok: true, adopted: [], removable: ['gemini'], leftover: ['claude'] }));
    const r = await syncLegacyAiKeys();
    expect(adopt).toHaveBeenCalledWith({ gemini: 'g-local', claude: 'c-local' });
    expect(r?.leftover).toEqual(['claude']);
    expect(stored()).toEqual({ theme: 'dark', claudeApiKey: 'c-local' });
  });

  it('셸이 실패하면 아무 사본도 지우지 않는다 · 셸이 없으면(웹·인트라넷·옛 셸) 아무것도 하지 않는다', async () => {
    localStorage.setItem(KEY, JSON.stringify({ geminiApiKey: 'g-local' }));
    bridge(() => ({ ok: false, reason: 'locked' }));
    await syncLegacyAiKeys();
    expect(stored()).toEqual({ geminiApiKey: 'g-local' });
    delete win.electron;
    expect(await syncLegacyAiKeys()).toBeNull();
  });

  it('빈 값은 넘기지 않는다', async () => {
    localStorage.setItem(KEY, JSON.stringify({ geminiApiKey: '', claudeApiKey: 'c' }));
    expect(readLocalAiKeys()).toEqual({ claude: 'c' });
  });
});

describe('localStorage 설정 쓰기의 키 칸 보존(정리 전)', () => {
  it('새 설정에 키 칸이 없으면 저장돼 있던 값을 다시 붙인다 · 새 설정에 있으면 그대로', async () => {
    localStorage.setItem(KEY, JSON.stringify({ theme: 'dark', geminiApiKey: 'g-local' }));
    expect(keepLocalAiKeys({ theme: 'light' })).toEqual({ theme: 'light', geminiApiKey: 'g-local' });
    expect(keepLocalAiKeys({ theme: 'light', geminiApiKey: 'g-new' })).toEqual({ theme: 'light', geminiApiKey: 'g-new' });
    await removeLocalAiKeys(['gemini']);
    expect(keepLocalAiKeys({ theme: 'light' })).toEqual({ theme: 'light' });
  });
});

describe('L9 마감 — 모델명', () => {
  it('처음 고르는 모델은 허용 목록을 통과하고, 설정에는 모델 칸이 없다', () => {
    expect(isAllowedModel(DEFAULT_GEMINI_MODEL)).toBe(true);
    expect(Object.keys(DEFAULT_SETTINGS)).not.toContain('model');
    expect(Object.keys(DEFAULT_SETTINGS).filter((k) => /model/i.test(k))).toEqual([]);
  });
});
