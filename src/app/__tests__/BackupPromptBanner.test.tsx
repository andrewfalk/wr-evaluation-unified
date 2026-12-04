// @vitest-environment jsdom
//
// 이전 직후 1회 백업 안내(REFACTORING_ROADMAP Phase 3 P3-28b): [지금 백업] → 비밀번호 창 → 내보내기 · [나중에] → 셸에 "봤음".
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BackupPromptBanner } from '../BackupPromptBanner';

afterEach(() => { cleanup(); });
const backup = () => ({ exportBackup: vi.fn(async () => 'done'), dismissPrompt: vi.fn(async () => ({ ok: true })) });

describe('BackupPromptBanner', () => {
  it('남아 있지 않거나 백업 채널이 없으면 그리지 않는다', () => {
    const { container, rerender } = render(<BackupPromptBanner pending={false} backup={backup()} />);
    expect(container.textContent).toBe('');
    rerender(<BackupPromptBanner pending backup={null} />);
    expect(container.textContent).toBe('');
  });

  it('[나중에]는 셸에 알리고 숨긴다 · [지금 백업]은 비밀번호 창을 거쳐 내보낸다', async () => {
    const b = backup();
    const { container } = render(<BackupPromptBanner pending backup={b} />);
    fireEvent.click(screen.getByRole('button', { name: '지금 백업' }));
    fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: 'backup-test-pw' } });
    fireEvent.change(screen.getByLabelText('비밀번호 다시 입력'), { target: { value: 'backup-test-pw' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: '백업 만들기' }));
    await waitFor(() => expect(b.exportBackup).toHaveBeenCalledWith('backup-test-pw'));
    fireEvent.click(screen.getByRole('button', { name: '나중에' }));
    expect(b.dismissPrompt).toHaveBeenCalled();
    expect(container.textContent).toBe('');
  });
});
