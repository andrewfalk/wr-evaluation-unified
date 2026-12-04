// @vitest-environment jsdom
//
// 설정 창의 독립형 구역 prop(REFACTORING_ROADMAP Phase 3 P3-28b): standaloneStorage가 있을 때만 저장 보안 · 백업 구역을 그린다.
// 없으면 지금 화면 그대로다(특성화 골든 SettingsModal.characterization이 그대로인 것으로도 확인한다).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { SettingsModal } from '../SettingsModal';
import type { StandaloneStorageSettings } from '../settings/types';

afterEach(() => { cleanup(); });
const SETTINGS = { theme: 'light', fontSize: 'medium', autoSaveInterval: 30, integrationMode: 'local', apiBaseUrl: '' };

describe('SettingsModal — 독립형 구역', () => {
  it('standaloneStorage가 있으면 저장 보안 · 백업, 없으면 그리지 않는다', () => {
    const storage: StandaloneStorageSettings = {
      status: { mode: 'encrypted', lockedReason: null, unresolved: [], writable: { gate: 'open', reloadPending: false } },
      resolve: vi.fn(), deleteArchive: vi.fn(),
      backup: {
        exportBackup: vi.fn(), importBackup: vi.fn(), revert: vi.fn(), discardPrevious: vi.fn(), openPrepared: vi.fn(),
        discardGeneration: vi.fn(), recoverItem: vi.fn(), loadGenerations: vi.fn(async () => ({ ok: true as const, prepared: [], recovery: [] })),
      },
    };
    render(<SettingsModal settings={SETTINGS} session={null} integrationStatus={null} onSave={vi.fn()} onClose={vi.fn()} standaloneStorage={storage} />);
    expect(screen.getByText('저장 보안')).toBeTruthy();
    expect(screen.getByText('백업')).toBeTruthy();
    cleanup();
    render(<SettingsModal settings={SETTINGS} session={null} integrationStatus={null} onSave={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByText('저장 보안')).toBeNull();
    expect(screen.queryByText('백업')).toBeNull();
  });
});
