// @vitest-environment jsdom
// lazyWithReload의 "창이 아닌 자리"용 실패 안내(REFACTORING_ROADMAP Phase 2 P2-95a) — 작업 단계 자리에 그리는 지연 화면(영상 분석)은
// 청크를 못 받으면 화면 전체를 덮는 창 대신 그 자리에 안내와 새로고침 버튼을 그린다. 기본(창) 안내는 lazyWithReload.test.jsx.
import { StrictMode, Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CHUNK_LOAD_FAILED_MESSAGE, lazyWithReload } from '../lazyWithReload';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function stubReload() {
  const reload = vi.fn();
  vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
  return reload;
}

const renderInPlace = (Lazy: ReturnType<typeof lazyWithReload<object>>) => render(
  <StrictMode>
    <section data-testid="slot">
      <Suspense fallback={<p>불러오는 중</p>}><Lazy /></Suspense>
    </section>
  </StrictMode>,
);

describe('lazyWithReload — placement: inline', () => {
  it('청크 로드가 실패하면 창이 아니라 그 자리에 안내와 새로고침 버튼을 그린다', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const Lazy = lazyWithReload<object>(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')), { placement: 'inline' });
    const { container } = renderInPlace(Lazy);

    const notice = await screen.findByRole('alert', { name: '화면을 불러오지 못함' });
    expect(notice.textContent).toContain(CHUNK_LOAD_FAILED_MESSAGE);
    expect(screen.getByTestId('slot').contains(notice)).toBe(true);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(container.querySelector('.modal-overlay')).toBeNull();
    expect(screen.queryByRole('button', { name: '닫기' })).toBeNull();

    const button = screen.getByRole('button', { name: '새로고침' });
    expect(button.hasAttribute('data-readonly-allow')).toBe(true);
    const reload = stubReload();
    fireEvent.click(button);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('실패한 뒤 다시 열어도(다시 마운트) 같은 안내를 그리고 청크를 다시 부르지 않는다', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const load = vi.fn(() => Promise.reject(new Error('offline')));
    const Lazy = lazyWithReload<object>(load, { placement: 'inline' });

    const first = renderInPlace(Lazy);
    expect(await screen.findByRole('alert', { name: '화면을 불러오지 못함' })).toBeTruthy();
    first.unmount();
    expect(screen.queryByRole('alert')).toBeNull();

    renderInPlace(Lazy);
    expect(await screen.findByRole('alert', { name: '화면을 불러오지 못함' })).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('성공하면 그 컴포넌트를 그대로 렌더한다(props 전달)', async () => {
    const Lazy = lazyWithReload<{ label: string }>(async () => ({ default: ({ label }: { label: string }) => <p>화면 {label}</p> }), { placement: 'inline' });
    render(<Suspense fallback={null}><Lazy label="ok" /></Suspense>);
    expect(await screen.findByText('화면 ok')).toBeTruthy();
  });
});
