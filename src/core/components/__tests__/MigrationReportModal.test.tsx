// @vitest-environment jsdom
//
// 이관 결과 창의 새 문구(Phase 3 구간 B 10절, P3-26b): 옛 셸 · 셸이 막음(사유별) · 모은 데이터 없음("완료"와 구분).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MigrationReportModal } from '../MigrationReportModal';
import { MigrationBlockedError, MigrationShellOutdatedError } from '../../services/localToServerMigrator';

afterEach(() => { cleanup(); });

function renderModal(status: string, result: unknown) {
  return render(
    <MigrationReportModal
      status={status}
      result={result}
      onStart={vi.fn()}
      onRetry={vi.fn()}
      onReset={vi.fn()}
      onClose={vi.fn()}
      onPresetsImported={vi.fn()}
      session={null}
    />,
  );
}

describe('MigrationReportModal — 이관 리더 형식 2의 결과', () => {
  it('모은 데이터 없음: "이관할 데이터가 없습니다" + 독립형 확인 안내 — 완료 문구·건수 줄은 없다', () => {
    renderModal('done', { migrated: [], failed: [], alreadySynced: [], presetResult: null, empty: true });
    expect(screen.getByText('이관할 데이터가 없습니다.')).toBeTruthy();
    expect(screen.getByText(/독립형 프로그램을 한 번 실행해 데이터가 있는지 확인/)).toBeTruthy();
    expect(screen.queryByText(/마이그레이션이 완료되었습니다/)).toBeNull();
    expect(screen.queryByText('서버 등록 완료')).toBeNull();
  });

  it('건수가 있으면 예전 완료 화면 그대로', () => {
    renderModal('done', { migrated: [{ id: 'p1' }], failed: [], alreadySynced: [], presetResult: null });
    expect(screen.getByText(/마이그레이션이 완료되었습니다/)).toBeTruthy();
    expect(screen.queryByText('이관할 데이터가 없습니다.')).toBeNull();
  });

  it('옛 셸: 설치본 업데이트 안내', () => {
    renderModal('error', { error: new MigrationShellOutdatedError(null) });
    expect(screen.getByText(/설치본을 업데이트한 뒤 다시 시도/)).toBeTruthy();
  });

  it.each([
    [new MigrationBlockedError('store_locked', [], 'store_busy'), /독립형 프로그램을 닫은 뒤/],
    [new MigrationBlockedError('store_locked', [], 'key_changed'), /잠김 화면의 안내를 따른 뒤/],
    [new MigrationBlockedError('store_migrating', []), /전환을 마친 뒤/],
    [new MigrationBlockedError('store_unresolved', [{ kind: 'saved', id: 'a', reason: 'x' }, { kind: 'saved', id: 'b', reason: 'x' }]), /확인이 필요한 로컬 항목이 2개 있어 서버로 보내지 않았습니다/],
  ])('막힘: 사유별 문구 (%#)', (error, text) => {
    renderModal('error', { error });
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('U1: 확인이 필요한 항목으로 막히면 어떤 파일 때문인지(종류 · 이름 · 사유)와 옛 독립형 PC 안내가 보인다', () => {
    const items = [
      { kind: 'saved', id: null, reason: 'bad_name', detail: 'a b.json' },
      { kind: 'patients', id: 'p-1', reason: 'source_unreadable', detail: 'EACCES' },
      { kind: 'patients', id: null, reason: 'orphan_tmp', detail: 'p-1.json.1-2-3.tmp' },
    ];
    renderModal('error', { error: new MigrationBlockedError('store_unresolved', items) });
    expect(screen.getByText('저장 목록 a b.json — 이름 규칙에 맞지 않음')).toBeTruthy();
    expect(screen.getByText('환자 p-1 — 읽지 못함 (EACCES)')).toBeTruthy();
    expect(screen.getByText('환자 p-1.json.1-2-3.tmp — 쓰다 끊긴 임시 파일')).toBeTruthy();
    expect(screen.getByText(/예전 독립형만 설치된 PC라면 새 독립형 설치본을 한 번 실행해/)).toBeTruthy();
  });

  it('U1: 항목이 많으면 20줄까지 보이고 나머지는 개수만', () => {
    const items = Array.from({ length: 23 }, (_, i) => ({ kind: 'saved', id: `item-${i}`, reason: 'source_unreadable' }));
    renderModal('error', { error: new MigrationBlockedError('store_unresolved', items) });
    expect(screen.getByText('외 3개')).toBeTruthy();
    expect(screen.queryByText('저장 목록 item-20 — 읽지 못함')).toBeNull();
  });

  it('잠김 · 이전 중 막힘에는 항목 목록이 없다', () => {
    renderModal('error', { error: new MigrationBlockedError('store_locked', [{ kind: 'store', reason: 'x' }], 'key_changed') });
    expect(screen.queryByRole('list')).toBeNull();
  });
});
