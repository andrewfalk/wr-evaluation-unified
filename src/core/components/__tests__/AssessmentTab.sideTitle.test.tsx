// @vitest-environment jsdom
//
// C10 P2-93a — 종합소견의 "평가" 구분 제목(척추·경추처럼 좌우가 없는 상병, SideAssessment의 label)은 정의되지 않은
// `var(--primary)`를 써서 색이 적용되지 않고 상속색으로 그려졌다. 강조색 토큰 `var(--accent)`로 바꿨다.
// 좌·우 제목은 그대로 `--color-right`·`--color-left`다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AssessmentTab } from '../AssessmentTab.jsx';

afterEach(cleanup);
Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});

function diag(id: string, code: string, name: string, side: string) {
  return {
    id, code, name, side,
    confirmedRight: '', assessmentRight: '', reasonRight: [], reasonRightOther: '',
    confirmedLeft: '', assessmentLeft: '', reasonLeft: [], reasonLeftOther: '',
    klgRight: '', klgLeft: '', ellmanRight: '', ellmanLeft: '',
  };
}

function sideTitles(diagnoses: ReturnType<typeof diag>[], activeModules: string[]) {
  const { container } = render(
    <AssessmentTab
      diagnoses={diagnoses}
      onDiagnosisUpdate={vi.fn()}
      onDiagnosesReplace={vi.fn()}
      returnConsiderations=""
      onReturnChange={vi.fn()}
      activeModules={activeModules}
      reportOptions={{ groupAssessmentResults: false }}
      onReportOptionsChange={vi.fn()}
      canMutate={true}
    />,
  );
  return [...container.querySelectorAll<HTMLElement>('h4.assessment-side-title')]
    .map((el) => [el.textContent?.replace('▶', '').trim(), el.getAttribute('style')]);
}

describe('AssessmentTab — 평가 구분 제목 색(P2-93a)', () => {
  it('척추·경추 상병의 "평가" 제목은 강조색 토큰을 쓴다', () => {
    const titles = sideTitles(
      [diag('s1', 'M51.1', '요추 추간판 장애', 'none'), diag('c1', 'M48.02', '경추 척추관 협착', 'none')],
      ['spine', 'cervical'],
    );
    expect(titles).toEqual([
      ['평가', 'color: var(--accent);'],
      ['평가', 'color: var(--accent);'],
    ]);
  });

  it('좌·우 제목은 그대로 좌우 색 토큰이다', () => {
    const titles = sideTitles([diag('k1', 'M17.0', '무릎 관절증', 'both')], ['knee']);
    expect(titles).toEqual([
      ['우측', 'color: var(--color-right);'],
      ['좌측', 'color: var(--color-left);'],
    ]);
  });
});
