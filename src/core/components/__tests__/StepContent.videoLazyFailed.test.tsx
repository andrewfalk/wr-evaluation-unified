// @vitest-environment jsdom
// 영상 분석 단계의 청크를 못 받았을 때(REFACTORING_ROADMAP Phase 2 P2-95a) — 화면을 덮는 창이 아니라 단계 자리에 안내를 그리고,
// 읽기 전용 환자(단계 안의 클릭을 캡처 단계에서 막는다)에서도 새로고침 버튼은 눌린다(data-readonly-allow).
// React.lazy는 결과를 모듈 수준에서 기억하므로 성공 경로(StepContent.videoLazy.test.tsx)와 파일을 나눈다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CHUNK_LOAD_FAILED_MESSAGE } from '../lazyWithReload';
import type { ComponentProps } from 'react';
import { StepContent } from '../StepContent.jsx';

vi.mock('../VideoAnalysisStep', () => {
  throw new TypeError('Failed to fetch dynamically imported module');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const activePatient = { data: { shared: {}, modules: {} } };
// StepContent는 JS라 모든 prop이 필수로 추론된다 — 이 단계가 읽는 것만 넘긴다.
const stepProps = (p: Partial<ComponentProps<typeof StepContent>>) => p as ComponentProps<typeof StepContent>;

describe('StepContent — 영상 분석 단계 청크 실패', () => {
  it('읽기 전용 환자에서도 단계 자리의 새로고침 버튼이 눌린다', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = render(
      <StepContent {...stepProps({ currentStep: { id: 'videoAnalysis' }, activePatient, canMutate: false })} />,
    );

    const notice = await screen.findByRole('alert', { name: '화면을 불러오지 못함' });
    expect(notice.textContent).toContain(CHUNK_LOAD_FAILED_MESSAGE);
    const shell = container.querySelector('.step-content-shell.read-only-content');
    expect(shell?.contains(notice)).toBe(true);
    expect(container.querySelector('.modal-overlay')).toBeNull();

    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    fireEvent.click(screen.getByRole('button', { name: '새로고침' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
