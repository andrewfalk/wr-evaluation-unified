// @vitest-environment jsdom
//
// 설정 창의 독립형 AI 키 구역(REFACTORING_ROADMAP Phase 3 P3-25b — 구간 B 계획 7절 · 확인받는 것 D): "저장됨"·[바꾸기][지우기],
// 키 값은 보이지 않는다, 옛 키가 남았으면 [그 키로 바꾸기][버리기]. 키 값은 지어낸 값이다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StandaloneAiKeySection } from '../StandaloneAiKeySection';
import type { AiKeyBridge } from '../../../../platform/bridge';

const KEY = 'wrEvalUnifiedSettings';
type Win = { electron?: unknown };
const win = window as unknown as Win;
afterEach(() => { cleanup(); delete win.electron; localStorage.clear(); });

function fake(states: { gemini: string; claude: string }, leftover: string[] = []) {
  const keys = { gemini: { state: states.gemini }, claude: { state: states.claude } };
  const b = {
    status: vi.fn(async () => ({ available: true, mode: 'encrypted', keys })),
    set: vi.fn(async (p: 'gemini' | 'claude') => { keys[p] = { state: 'set' }; return { ok: true }; }),
    clear: vi.fn(async (p: 'gemini' | 'claude') => { keys[p] = { state: 'cleared' }; return { ok: true }; }),
    adoptLegacy: vi.fn(async () => ({ ok: true, adopted: [], keys, removable: [], leftover })),
  };
  // syncLegacyAiKeys는 window.electron의 키 저장소를 쓴다
  win.electron = { aiKeyStatus: b.status, aiKeySet: (r: { provider: 'gemini' | 'claude'; key: string }) => b.set(r.provider), aiKeyClear: (r: { provider: 'gemini' | 'claude' }) => b.clear(r.provider), aiKeyAdoptLegacy: b.adoptLegacy };
  return b;
}

describe('StandaloneAiKeySection', () => {
  it('저장됨 · 저장 안 됨을 보이고 키 값은 보이지 않는다 — 입력해 저장하면 셸에 정한다', async () => {
    const b = fake({ gemini: 'set', claude: 'unset' });
    render(<StandaloneAiKeySection bridge={b as unknown as AiKeyBridge} />);
    expect(await screen.findByText('저장됨')).toBeTruthy();
    expect(screen.getByText('저장 안 됨')).toBeTruthy();
    expect(document.body.innerHTML).not.toContain('test-key');
    fireEvent.click(screen.getByRole('button', { name: '입력' }));
    fireEvent.change(screen.getByLabelText('Claude API Key 입력'), { target: { value: 'test-key-c' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(b.set).toHaveBeenCalledWith('claude', 'test-key-c'));
    await waitFor(() => expect(screen.getAllByText('저장됨')).toHaveLength(2));
  });

  it('키 저장소를 읽지 못하면 [키 저장소 비우기](셸이 묻는다) — 읽히면 그 단추가 없다(P3-28b)', async () => {
    const b = fake({ gemini: 'unset', claude: 'unset' });
    let unreadable = true;
    b.status.mockImplementation(async () => (unreadable ? { available: true, mode: 'encrypted', unreadable: true, reason: 'secrets_missing' } : { available: true, mode: 'encrypted', keys: { gemini: { state: 'unset' }, claude: { state: 'unset' } } }) as never);
    const reset = vi.fn(async () => { unreadable = false; return { ok: true }; });
    render(<StandaloneAiKeySection bridge={{ ...(b as unknown as AiKeyBridge), reset }} />);
    fireEvent.click(await screen.findByRole('button', { name: '키 저장소 비우기' }));
    await waitFor(() => expect(reset).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole('button', { name: '키 저장소 비우기' })).toBeNull());
  });

  it('지우기는 셸의 키를 지우고 localStorage 사본도 바로 뺀다', async () => {
    localStorage.setItem(KEY, JSON.stringify({ theme: 'dark', geminiApiKey: 'old-g' }));
    const b = fake({ gemini: 'set', claude: 'unset' });
    render(<StandaloneAiKeySection bridge={b as unknown as AiKeyBridge} />);
    fireEvent.click(await screen.findByRole('button', { name: '지우기' }));
    await waitFor(() => expect(b.clear).toHaveBeenCalledWith('gemini'));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY) ?? '{}')).toEqual({ theme: 'dark' }));
  });

  it('정해진 키와 다른 옛 키가 남았으면 알리고 — 그 키로 바꾸기는 셸에 정하고 사본은 남긴다(재부팅 확인 뒤 1회 정리가 뺀다) · 버리기는 사본만 뺀다', async () => {
    localStorage.setItem(KEY, JSON.stringify({ geminiApiKey: 'old-g', claudeApiKey: 'old-c' }));
    const b = fake({ gemini: 'set', claude: 'cleared' }, ['gemini', 'claude']);
    render(<StandaloneAiKeySection bridge={b as unknown as AiKeyBridge} />);
    expect(await screen.findByText('예전에 쓰던 Gemini API Key가 이 PC에 남아 있습니다.')).toBeTruthy();
    b.adoptLegacy.mockResolvedValue({ ok: true, adopted: [], keys: {}, removable: [], leftover: ['claude'] } as never);
    fireEvent.click(screen.getAllByRole('button', { name: '그 키로 바꾸기' })[0]);
    await waitFor(() => expect(b.set).toHaveBeenCalledWith('gemini', 'old-g'));
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}')).toEqual({ geminiApiKey: 'old-g', claudeApiKey: 'old-c' }); // 사본은 남는다(#588 검토)
    b.adoptLegacy.mockResolvedValue({ ok: true, adopted: [], keys: {}, removable: [], leftover: [] } as never);
    fireEvent.click(screen.getByRole('button', { name: '버리기' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY) ?? '{}')).toEqual({ geminiApiKey: 'old-g' }));
    expect(b.set).toHaveBeenCalledTimes(1);
  });
});
