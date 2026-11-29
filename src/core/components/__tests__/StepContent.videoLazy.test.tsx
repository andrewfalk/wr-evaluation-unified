// @vitest-environment jsdom
// 영상 분석 단계의 지연 로딩 배선(REFACTORING_ROADMAP Phase 2 P2-95a) — StepContent가 영상 단계를 동적 import로 받아
// 단계 자리의 Suspense 안에 그리는지 확인한다(App 스모크는 영상 기능을 꺼 두어 이 배선을 지나가지 않는다).
// 영상 화면 자체는 무거운 서버·영상 목이 필요해 이름 있는 export만 같은 스텁으로 바꾼다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { StepContent } from '../StepContent.jsx';

vi.mock('../VideoAnalysisStep', () => ({
  VideoAnalysisStep: ({ fixtureMode, activeModules }: { fixtureMode?: boolean; activeModules?: string[] }) => (
    <p>영상 단계 스텁 fixture={String(fixtureMode)} modules={(activeModules ?? []).join(',')}</p>
  ),
}));

afterEach(cleanup);

const activePatient = { data: { shared: {}, modules: {} } };
// StepContent는 JS라 모든 prop이 필수로 추론된다 — 이 단계가 읽는 것만 넘긴다.
const stepProps = (p: Partial<ComponentProps<typeof StepContent>>) => p as ComponentProps<typeof StepContent>;

describe('StepContent — 영상 분석 단계 지연 로딩', () => {
  it('처음에는 단계 자리에 불러오는 중 안내를, 청크를 받으면 영상 단계를 props 그대로 그린다', async () => {
    const { container } = render(
      <StepContent {...stepProps({
        currentStep: { id: 'videoAnalysis' },
        activePatient,
        activeModules: ['knee', 'spine'],
        videoAnalysisFixtureMode: true,
        canMutate: true,
      })} />,
    );
    const shell = container.querySelector('.step-content-shell');
    expect(shell?.textContent).toBe('영상 분석 화면을 불러오는 중…');

    const step = await screen.findByText('영상 단계 스텁 fixture=true modules=knee,spine');
    expect(shell?.contains(step)).toBe(true);
    expect(screen.queryByText('영상 분석 화면을 불러오는 중…')).toBeNull();
  });
});
