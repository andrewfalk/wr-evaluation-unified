// @vitest-environment jsdom
// 통계 화면의 지연 로딩 배선(REFACTORING_ROADMAP Phase 2 P2-95a) — ScreenRouter가 통계 화면을 동적 import로 받아 Suspense 안에
// 그리는지 확인한다(App 스모크는 통계 기능을 꺼 두어 이 배선을 지나가지 않는다). 통계 화면 자체는 서버 목이 필요해 스텁으로 바꾼다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { StatisticsWorkbenchProps } from '../../../core/components/statistics/StatisticsWorkbench';
import { WorkspaceProvider } from '../../providers/WorkspaceContext';
import type { WorkspaceValue } from '../../workspace/workspaceValue';
import { ScreenRouter } from '../ScreenRouter';

vi.mock('../../../core/components/statistics/StatisticsWorkbench', () => ({
  StatisticsWorkbench: ({ statsAvailable, configRefreshing, onClose }: StatisticsWorkbenchProps) => (
    <button type="button" onClick={onClose}>통계 스텁 available={String(statsAvailable)} refreshing={String(configRefreshing)}</button>
  ),
}));

afterEach(cleanup);

describe('ScreenRouter — 통계 화면 지연 로딩', () => {
  it('처음에는 불러오는 중 화면을, 청크를 받으면 통계 화면을 props 그대로 그린다', async () => {
    const handleCloseStatistics = vi.fn();
    const ws = {
      session: null, serverConfig: null, statsAvailable: true, refetchConfig: vi.fn(),
      statsConfigRefreshing: false, statsConfigRefreshError: '', handleCloseStatistics,
    } as unknown as WorkspaceValue;
    const { container } = render(<WorkspaceProvider value={ws}><ScreenRouter screen="statistics" /></WorkspaceProvider>);

    expect(container.querySelector('.app-boot-overlay .app-boot-box')?.textContent).toBe('통계 화면을 불러오는 중입니다…');

    fireEvent.click(await screen.findByRole('button', { name: '통계 스텁 available=true refreshing=false' }));
    expect(handleCloseStatistics).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.app-boot-overlay')).toBeNull();
  });
});
