// @vitest-environment jsdom
// 새로고침 함수(게이트 D P2-98a) — 부를 때 window.location을 읽고, 테스트는 바꿔 끼울 수 있다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reloadPage, setReloadImplementation } from '../reload';

afterEach(() => {
  setReloadImplementation(null);
  vi.restoreAllMocks();
});

describe('reloadPage', () => {
  it('바꿔 끼운 함수가 없으면 부르는 시점의 window.location.reload를 부른다', () => {
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    reloadPage();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('바꿔 끼운 함수가 있으면 그것만 부르고, null로 되돌린다', () => {
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    const injected = vi.fn();
    setReloadImplementation(injected);
    reloadPage();
    expect(injected).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    setReloadImplementation(null);
    reloadPage();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
