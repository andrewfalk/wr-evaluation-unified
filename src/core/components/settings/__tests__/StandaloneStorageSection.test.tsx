// @vitest-environment jsdom
//
// 설정 창의 독립형 저장 보안 · 백업 구역(REFACTORING_ROADMAP Phase 3 P3-28b). 셸 동작은 가짜(부르는 쪽 명령)로 바꿔 무엇을 부르는지만 본다.
// 비밀번호는 시험용 글자다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StandaloneStorageSection } from '../StandaloneStorageSection';
import type { StandaloneStorageSettings } from '../types';
import type { StoreStatus } from '../../../../platform/bridge';

afterEach(() => { cleanup(); });
const PW = 'backup-test-pw';

function makeStorage(status: Partial<StoreStatus>, gens: Record<string, unknown> = { ok: true, prepared: [], recovery: [] }): StandaloneStorageSettings {
  return {
    status: { mode: 'encrypted', lockedReason: null, unresolved: [], writable: { gate: 'open', reloadPending: false }, ...status } as StoreStatus,
    resolve: vi.fn(async () => ({ ok: true })),
    deleteArchive: vi.fn(async () => ({ ok: true })),
    backup: {
      exportBackup: vi.fn(async () => 'done'),
      importBackup: vi.fn(async () => 'switched'),
      revert: vi.fn(async () => 'switched'),
      discardPrevious: vi.fn(async () => 'done'),
      openPrepared: vi.fn(async () => 'switched'),
      discardGeneration: vi.fn(async () => 'done'),
      recoverItem: vi.fn(async () => 'done'),
      loadGenerations: vi.fn(async () => gens as never),
    },
  };
}

describe('저장 보안', () => {
  it('암호화 상태 · 이전 전 원본과 삭제 예정 · 바로 지우기 · 미해결과 푸는 동작', async () => {
    const storage = makeStorage({
      archive: { archivedAt: 1, autoDisabled: false, deleteAfter: Date.UTC(2026, 11, 20), items: 3, strays: 1 },
      unresolved: [{ kind: 'saved', id: 'item-9', reason: 'enc_unreadable', actions: ['reread', 'discard'] }],
      plainPending: { batches: 2 },
    });
    render(<StandaloneStorageSection storage={storage} />);
    expect(screen.getByText(/Windows 사용자 계정에 묶인 암호화/)).toBeTruthy();
    expect(screen.getByText(/이전 전 평문 원본 4개/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '지금 지우기' }));
    await waitFor(() => expect(storage.deleteArchive).toHaveBeenCalledWith({ target: 'archive' }));
    fireEvent.click(screen.getByRole('button', { name: '지우기' }));
    await waitFor(() => expect(storage.deleteArchive).toHaveBeenCalledWith({ target: 'plain_pending' }));
    expect(screen.getByText('저장 목록 item-9 — 풀지 못함')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '확인하고 버리기' }));
    await waitFor(() => expect(storage.resolve).toHaveBeenCalledWith({ action: 'discard', kind: 'saved', id: 'item-9', reason: 'enc_unreadable', detail: null }));
  });

  it('남은 평문 사본 목록을 읽지 못하면 그렇다고 알린다(없는 것과 구분)', () => {
    render(<StandaloneStorageSection storage={makeStorage({ plainPending: { unreadable: true } })} />);
    expect(screen.getByText(/평문 사본 목록을 읽지 못해/)).toBeTruthy();
  });

  it('평문 유지 PC: 알림, 가져오기 단추 없음(결정 C) · 잠김·옛 방식이면 아무것도 그리지 않음', () => {
    render(<StandaloneStorageSection storage={makeStorage({ mode: 'plain' })} />);
    expect(screen.getByText(/암호화하지 않은 채 저장하고 있습니다/)).toBeTruthy();
    expect(screen.getByText(/가져오기는 지원하지 않습니다/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '백업 만들기' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '백업 가져오기' })).toBeNull();
    cleanup();
    const { container } = render(<StandaloneStorageSection storage={makeStorage({ mode: 'locked' })} />);
    expect(container.textContent).toBe('');
  });
});

describe('백업', () => {
  it('내보내기: 10자 이상 · 두 번 같게 · 잊으면 복구 불가 확인을 해야 넘긴다', async () => {
    const storage = makeStorage({ lastBackupAt: null });
    render(<StandaloneStorageSection storage={storage} />);
    expect(screen.getByText(/마지막 백업: 없음/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '백업 만들기' }));
    const [pw, again] = [screen.getByLabelText('비밀번호'), screen.getByLabelText('비밀번호 다시 입력')];
    fireEvent.change(pw, { target: { value: '123456789' } });
    expect(screen.getByText('10자 이상으로 정해 주세요.')).toBeTruthy();
    fireEvent.change(again, { target: { value: '123456789' } });
    fireEvent.click(screen.getByRole('checkbox'));
    expect((screen.getAllByRole('button', { name: '백업 만들기' }).at(-1) as HTMLButtonElement).disabled).toBe(true); // 9자는 넘기지 않는다
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.change(pw, { target: { value: PW } });
    fireEvent.change(again, { target: { value: `${PW}x` } });
    expect(screen.getByText('두 비밀번호가 같지 않습니다.')).toBeTruthy();
    fireEvent.change(again, { target: { value: PW } });
    const dialogSubmit = screen.getAllByRole('button', { name: '백업 만들기' }).at(-1) as HTMLButtonElement;
    expect(dialogSubmit.disabled).toBe(true); // 확인 칸 전
    fireEvent.click(screen.getByRole('checkbox'));
    expect(dialogSubmit.disabled).toBe(false);
    fireEvent.click(dialogSubmit);
    await waitFor(() => expect(storage.backup.exportBackup).toHaveBeenCalledWith(PW));
    expect(screen.queryByLabelText('비밀번호')).toBeNull();
  });

  it('가져오기: 비밀번호 한 번 → 넘김 · 직전 상태 되돌리기 · 지우기', async () => {
    const storage = makeStorage({ previous: { gen: 1, at: '2026-12-05T00:00:00.000Z' } });
    render(<StandaloneStorageSection storage={storage} />);
    fireEvent.click(screen.getByRole('button', { name: '백업 가져오기' }));
    fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: 'any' } });
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    await waitFor(() => expect(storage.backup.importBackup).toHaveBeenCalledWith('any'));
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    await waitFor(() => expect(storage.backup.revert).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: '지우기' }));
    await waitFor(() => expect(storage.backup.discardPrevious).toHaveBeenCalled());
  });
});

describe('남은 데이터(결정 L)', () => {
  it('앞선 실행의 준비분은 열기·지우기, 복구 원천은 들일 수 있는 항목만 들이기 · 모두 지우기 — 이번 실행의 준비분은 보이지 않는다', async () => {
    const storage = makeStorage({}, {
      ok: true,
      prepared: [{ gen: 3, fileName: 'old.wrbackup', preparedAt: null, counts: { patients: 2 }, thisRun: false }, { gen: 5, fileName: 'now.wrbackup', preparedAt: null, counts: null, thisRun: true }],
      recovery: [{ gen: 4, listErrors: 0, badNames: 0, items: [
        { kind: 'saved', id: 's-1', state: 'ok', recoverable: true, label: '합성 저장본' },
        { kind: 'index', id: null, state: 'ok', recoverable: false },
        { kind: 'patients', id: 'p-2', state: 'unreadable', recoverable: false },
      ] }],
    });
    render(<StandaloneStorageSection storage={storage} />);
    expect(await screen.findByText(/준비해 둔 가져오기: old.wrbackup/)).toBeTruthy();
    expect(screen.queryByText(/now.wrbackup/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '이 데이터로 열기' }));
    await waitFor(() => expect(storage.backup.openPrepared).toHaveBeenCalledWith({ gen: 3, fileName: 'old.wrbackup', counts: { patients: 2 } }));
    expect(screen.getAllByRole('button', { name: '들이기' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '들이기' }));
    await waitFor(() => expect(storage.backup.recoverItem).toHaveBeenCalledWith(4, 'saved', 's-1'));
    fireEvent.click(screen.getByRole('button', { name: '모두 지우기' }));
    await waitFor(() => expect(storage.backup.discardGeneration).toHaveBeenCalledWith(4));
  });
});
