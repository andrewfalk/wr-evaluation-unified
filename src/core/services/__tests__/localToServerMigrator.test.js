import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  collectLocalPatients,
  migrateToServer,
  mergePatientsFromSnapshot,
  migratePresetsToServer,
  runMigration,
  MigrationCanceledError,
  MigrationDeniedError,
  MigrationReadError,
  MigrationShellOutdatedError,
  MigrationBlockedError,
} from '../localToServerMigrator';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------
vi.mock('../../utils/storage', () => ({
  loadSavedItems: vi.fn(),
  loadAutoSave:   vi.fn(),
}));

vi.mock('../patientServerRepository.js', () => ({
  pushPatient: vi.fn(),
}));

vi.mock('../presetRepository.js', () => ({
  fetchServerPresets:  vi.fn(),
  createServerPreset:  vi.fn(),
  normalizePresetRecord: vi.fn(p => ({ ...p, category: p.category || '미분류', description: p.description || '' })),
  buildPresetIdentity:   vi.fn(p => [p.jobName, p.category || '미분류', p.description || ''].join('|||')),
}));

import { loadAutoSave, loadSavedItems } from '../../utils/storage';
import { pushPatient } from '../patientServerRepository.js';
import { fetchServerPresets, createServerPreset } from '../presetRepository.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
function makePatient(id, overrides = {}) {
  return {
    id,
    createdAt: '2024-01-01T00:00:00.000Z',
    phase: 'intake',
    data: { shared: { name: `P-${id}` }, modules: {}, activeModules: [] },
    ...overrides,
  };
}

const SESSION  = { apiBaseUrl: 'https://intranet.test' };
const SETTINGS = {};

beforeEach(() => {
  vi.resetAllMocks();
  loadSavedItems.mockResolvedValue([]);
  loadAutoSave.mockResolvedValue(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// collectLocalPatients
// ---------------------------------------------------------------------------
describe('collectLocalPatients', () => {
  it('returns empty array when storage is empty', async () => {
    expect(await collectLocalPatients()).toEqual([]);
  });

  it('returns patients from saved items', async () => {
    const p1 = makePatient('p1');
    loadSavedItems.mockResolvedValue([
      { id: 'ws1', name: 'WS', patients: [p1] },
    ]);
    const result = await collectLocalPatients();
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('p1');
  });

  it('returns patients from autosave', async () => {
    const p1 = makePatient('p1');
    loadAutoSave.mockResolvedValue({ patients: [p1] });
    const result = await collectLocalPatients();
    expect(result).toHaveLength(1);
  });

  it('deduplicates patients across saved items by id', async () => {
    const p1 = makePatient('p1');
    loadSavedItems.mockResolvedValue([
      { id: 'ws1', patients: [p1] },
      { id: 'ws2', patients: [p1] },
    ]);
    const result = await collectLocalPatients();
    expect(result).toHaveLength(1);
  });

  it('autosave version takes priority over saved-item version for same id', async () => {
    const old = makePatient('p1', { phase: 'intake' });
    const fresh = makePatient('p1', { phase: 'evaluation' });
    loadSavedItems.mockResolvedValue([{ id: 'ws1', patients: [old] }]);
    loadAutoSave.mockResolvedValue({ patients: [fresh] });

    const result = await collectLocalPatients();
    expect(result).toHaveLength(1);
    expect(result[0].phase).toBe('evaluation');
  });

  it('skips redacted stubs', async () => {
    loadSavedItems.mockResolvedValue([
      { id: 'ws1', patients: [{ id: 'p1', redacted: true }] },
    ]);
    loadAutoSave.mockResolvedValue({ patients: [{ redacted: true }] });
    expect(await collectLocalPatients()).toHaveLength(0);
  });

  it('skips entries without id', async () => {
    loadSavedItems.mockResolvedValue([
      { id: 'ws1', patients: [{ phase: 'intake' }] },
    ]);
    loadAutoSave.mockResolvedValue({ patients: [{ phase: 'intake' }] });
    expect(await collectLocalPatients()).toHaveLength(0);
  });

  it('collects patients from multiple saved items without duplication', async () => {
    const p1 = makePatient('p1');
    const p2 = makePatient('p2');
    const p3 = makePatient('p3');
    loadSavedItems.mockResolvedValue([
      { id: 'ws1', patients: [p1, p2] },
      { id: 'ws2', patients: [p2, p3] },
    ]);
    const result = await collectLocalPatients();
    expect(result).toHaveLength(3);
    expect(result.map(p => p.id).sort()).toEqual(['p1', 'p2', 'p3']);
  });
});

// ---------------------------------------------------------------------------
// collectLocalPatients — intranet snapshot path (window.electron.loadLocalMigrationData)
// ---------------------------------------------------------------------------
describe('collectLocalPatients — intranet snapshot path', () => {
  function stubElectron(loader) {
    vi.stubGlobal('window', { electron: { loadLocalMigrationData: loader, migrationReaderFormat: 2 } });
  }

  it('uses snapshot exclusively when the IPC API is present', async () => {
    const snap = {
      savedItems: [{ id: 'ws1', patients: [makePatient('p1')] }],
      indexedPatients: [makePatient('p2')],
      autoSave: { patients: [makePatient('p3')] },
    };
    stubElectron(vi.fn().mockResolvedValue(snap));

    const result = await collectLocalPatients();
    expect(result.map(p => p.id).sort()).toEqual(['p1', 'p2', 'p3']);
    // Storage fallback must not be touched
    expect(loadSavedItems).not.toHaveBeenCalled();
    expect(loadAutoSave).not.toHaveBeenCalled();
  });

  it('throws MigrationDeniedError on snapshot.denied with reason', async () => {
    stubElectron(vi.fn().mockResolvedValue({ denied: true, reason: 'not_authenticated' }));
    await expect(collectLocalPatients()).rejects.toBeInstanceOf(MigrationDeniedError);
  });

  it('attaches the reason to the thrown MigrationDeniedError', async () => {
    stubElectron(vi.fn().mockResolvedValue({ denied: true, reason: 'origin_not_allowed' }));
    await expect(collectLocalPatients()).rejects.toMatchObject({
      name: 'MigrationDeniedError',
      reason: 'origin_not_allowed',
    });
  });

  it('throws MigrationCanceledError (not Denied) when reason is user_canceled', async () => {
    stubElectron(vi.fn().mockResolvedValue({ denied: true, reason: 'user_canceled' }));
    await expect(collectLocalPatients()).rejects.toBeInstanceOf(MigrationCanceledError);
  });

  it('throws MigrationReadError when snapshot.error is set', async () => {
    stubElectron(vi.fn().mockResolvedValue({ error: 'EACCES: permission denied' }));
    await expect(collectLocalPatients()).rejects.toBeInstanceOf(MigrationReadError);
  });

  it('returns empty array (not error) when snapshot is empty', async () => {
    stubElectron(vi.fn().mockResolvedValue({
      savedItems: [], indexedPatients: [], autoSave: null,
    }));
    expect(await collectLocalPatients()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// mergePatientsFromSnapshot
// ---------------------------------------------------------------------------
describe('mergePatientsFromSnapshot', () => {
  it('merges patients from all three sources by id', () => {
    const snap = {
      savedItems: [{ id: 'ws1', patients: [makePatient('p1'), makePatient('p2')] }],
      indexedPatients: [makePatient('p3')],
      autoSave: { patients: [makePatient('p4')] },
    };
    const result = mergePatientsFromSnapshot(snap);
    expect(result.map(p => p.id).sort()).toEqual(['p1', 'p2', 'p3', 'p4']);
  });

  it('autoSave > indexedPatients > savedItems for the same id', () => {
    const snap = {
      savedItems: [{ id: 'ws1', patients: [makePatient('p1', { phase: 'saved' })] }],
      indexedPatients: [makePatient('p1', { phase: 'indexed' })],
      autoSave: { patients: [makePatient('p1', { phase: 'autosave' })] },
    };
    const result = mergePatientsFromSnapshot(snap);
    expect(result).toHaveLength(1);
    expect(result[0].phase).toBe('autosave');
  });

  it('indexedPatients overrides savedItems when autoSave does not include the id', () => {
    const snap = {
      savedItems: [{ id: 'ws1', patients: [makePatient('p1', { phase: 'saved' })] }],
      indexedPatients: [makePatient('p1', { phase: 'indexed' })],
      autoSave: null,
    };
    const result = mergePatientsFromSnapshot(snap);
    expect(result[0].phase).toBe('indexed');
  });

  it('skips redacted records and entries without id', () => {
    const snap = {
      savedItems: [{ id: 'ws1', patients: [{ id: 'p1', redacted: true }, { phase: 'no-id' }] }],
      indexedPatients: [{ id: 'p2', redacted: true }],
      autoSave: { patients: [makePatient('p3')] },
    };
    const result = mergePatientsFromSnapshot(snap);
    expect(result.map(p => p.id)).toEqual(['p3']);
  });

  it('handles a fully empty snapshot gracefully', () => {
    expect(mergePatientsFromSnapshot({})).toEqual([]);
    expect(mergePatientsFromSnapshot({ savedItems: [], indexedPatients: [], autoSave: null })).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// migrateToServer
// ---------------------------------------------------------------------------
describe('migrateToServer', () => {
  it('returns empty arrays for empty input', async () => {
    const result = await migrateToServer([], { session: SESSION, settings: SETTINGS });
    expect(result).toEqual({ migrated: [], failed: [], alreadySynced: [] });
    expect(pushPatient).not.toHaveBeenCalled();
  });

  it('skips patients that already have a serverId', async () => {
    const synced = makePatient('p1', { sync: { serverId: 'srv-1', revision: 1, syncStatus: 'synced' } });
    const result = await migrateToServer([synced], { session: SESSION });
    expect(pushPatient).not.toHaveBeenCalled();
    expect(result.alreadySynced).toHaveLength(1);
    expect(result.migrated).toHaveLength(0);
    expect(result.failed).toHaveLength(0);
  });

  it('pushes patients without a serverId and returns them in migrated', async () => {
    const local = makePatient('p1');
    const synced = { ...local, sync: { serverId: 'srv-p1', revision: 1, syncStatus: 'synced' } };
    pushPatient.mockResolvedValue(synced);

    const result = await migrateToServer([local], { session: SESSION });

    expect(pushPatient).toHaveBeenCalledOnce();
    expect(pushPatient).toHaveBeenCalledWith(local, { session: SESSION, settings: undefined });
    expect(result.migrated).toHaveLength(1);
    expect(result.migrated[0].sync.serverId).toBe('srv-p1');
    expect(result.failed).toHaveLength(0);
  });

  it('records push failures in failed without throwing', async () => {
    const local = makePatient('p1');
    const err = Object.assign(new Error('Network error'), { status: 503 });
    pushPatient.mockRejectedValue(err);

    const result = await migrateToServer([local], { session: SESSION });

    expect(result.migrated).toHaveLength(0);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0].patient.id).toBe('p1');
    expect(result.failed[0].error.status).toBe(503);
  });

  it('handles mixed success and failure across patients', async () => {
    const p1 = makePatient('p1');
    const p2 = makePatient('p2');
    const syncedP1 = { ...p1, sync: { serverId: 'srv-p1', revision: 1, syncStatus: 'synced' } };
    pushPatient
      .mockResolvedValueOnce(syncedP1)
      .mockRejectedValueOnce(Object.assign(new Error('fail'), { status: 500 }));

    const result = await migrateToServer([p1, p2], { session: SESSION });

    expect(result.migrated).toHaveLength(1);
    expect(result.failed).toHaveLength(1);
    expect(result.alreadySynced).toHaveLength(0);
  });

  it('is idempotent: re-running with already-synced patients skips them', async () => {
    const synced = makePatient('p1', {
      sync: { serverId: 'srv-p1', revision: 1, syncStatus: 'synced' },
    });
    const result = await migrateToServer([synced], { session: SESSION });

    expect(pushPatient).not.toHaveBeenCalled();
    expect(result.alreadySynced).toHaveLength(1);
  });

  it('stamps session user name into doctorName so server assigns to the logged-in doctor', async () => {
    const sessionWithUser = { ...SESSION, user: { id: 'u1', name: '김의사', role: 'doctor' } };
    const local = makePatient('p1', { data: { shared: { name: 'P-1', doctorName: '구형이름' }, modules: {}, activeModules: [] } });
    const synced = { ...local, sync: { serverId: 'srv-p1', revision: 1, syncStatus: 'synced' } };
    pushPatient.mockResolvedValue(synced);

    await migrateToServer([local], { session: sessionWithUser });

    const pushedPatient = pushPatient.mock.calls[0][0];
    expect(pushedPatient.data.shared.doctorName).toBe('김의사');
  });

  it('does not modify the patient when session has no user name', async () => {
    const local = makePatient('p1', { data: { shared: { name: 'P-1', doctorName: '구형이름' }, modules: {}, activeModules: [] } });
    const synced = { ...local, sync: { serverId: 'srv-p1', revision: 1, syncStatus: 'synced' } };
    pushPatient.mockResolvedValue(synced);

    await migrateToServer([local], { session: SESSION });

    const pushedPatient = pushPatient.mock.calls[0][0];
    expect(pushedPatient.data.shared.doctorName).toBe('구형이름');
  });
});

// ---------------------------------------------------------------------------
// runMigration
// ---------------------------------------------------------------------------
describe('runMigration', () => {
  beforeEach(() => {
    fetchServerPresets.mockResolvedValue([]);
    createServerPreset.mockResolvedValue({});
  });

  it('collects from storage and migrates in one call', async () => {
    const p1 = makePatient('p1');
    const syncedP1 = { ...p1, sync: { serverId: 'srv-1', revision: 1, syncStatus: 'synced' } };
    loadAutoSave.mockResolvedValue({ patients: [p1] });
    pushPatient.mockResolvedValue(syncedP1);

    const result = await runMigration({ session: SESSION });

    expect(pushPatient).toHaveBeenCalledOnce();
    expect(result.migrated).toHaveLength(1);
    expect(result.failed).toHaveLength(0);
    expect(result.alreadySynced).toHaveLength(0);
    expect(result.presetResult).toEqual({ migrated: 0, skipped: 0, failed: [] });
  });

  it('모은 환자·프리셋이 0이면 서버를 부르지 않고 empty로 끝낸다("완료"와 구분 — P3-26b)', async () => {
    const result = await runMigration({ session: SESSION });
    expect(result).toEqual({ migrated: [], failed: [], alreadySynced: [], presetResult: null, empty: true });
    expect(pushPatient).not.toHaveBeenCalled();
    expect(fetchServerPresets).not.toHaveBeenCalled();
  });

  it('calls IPC only once when intranet snapshot is available', async () => {
    const ipcMock = vi.fn().mockResolvedValue({
      savedItems: [], indexedPatients: [], autoSave: null, customPresets: [],
    });
    vi.stubGlobal('window', { electron: { loadLocalMigrationData: ipcMock, migrationReaderFormat: 2 } });

    await runMigration({ session: SESSION });

    expect(ipcMock).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it('migrates presets from snapshot alongside patients', async () => {
    const preset = { jobName: '용접공', category: '제조업', description: '', modules: {} };
    const ipcMock = vi.fn().mockResolvedValue({
      savedItems: [], indexedPatients: [], autoSave: null,
      customPresets: [preset],
    });
    vi.stubGlobal('window', { electron: { loadLocalMigrationData: ipcMock, migrationReaderFormat: 2 } });
    createServerPreset.mockResolvedValue({ id: 'srv-p1', ...preset });

    const result = await runMigration({ session: SESSION });

    expect(result.presetResult.migrated).toBe(1);
    expect(result.presetResult.skipped).toBe(0);
    expect(result.presetResult.failed).toHaveLength(0);
    vi.unstubAllGlobals();
  });
});

// ---------------------------------------------------------------------------
// 옛 셸 판정 · 막힘 · 독립형 저장소 길(Phase 3 구간 B 10절, P3-26b)
// ---------------------------------------------------------------------------
describe('runMigration — 옛 셸 판정 · 막힘 · 독립형 저장소 길', () => {
  beforeEach(() => {
    fetchServerPresets.mockResolvedValue([]);
    createServerPreset.mockResolvedValue({});
  });

  it.each([
    ['형식 키 없음', undefined],
    ['형식 1', 1],
    ['형식이 숫자가 아님', '2'],
  ])('인트라넷 셸의 읽기 통로가 있는데 %s → 셸을 부르지 않고(확인 창·읽기 없음) 서버도 부르지 않는다', async (_label, format) => {
    const ipcMock = vi.fn().mockResolvedValue({ savedItems: [], indexedPatients: [makePatient('p1')], autoSave: null, customPresets: [] });
    vi.stubGlobal('window', { electron: { loadLocalMigrationData: ipcMock, ...(format === undefined ? {} : { migrationReaderFormat: format }) } });
    await expect(runMigration({ session: SESSION })).rejects.toBeInstanceOf(MigrationShellOutdatedError);
    expect(ipcMock).not.toHaveBeenCalled();
    expect(pushPatient).not.toHaveBeenCalled();
    expect(fetchServerPresets).not.toHaveBeenCalled();
  });

  it('인트라넷 셸이 blocked를 돌려주면 사유·항목을 담아 던지고 서버를 부르지 않는다(일부만 보내지 않는다)', async () => {
    const ipcMock = vi.fn().mockResolvedValue({
      savedItems: [], indexedPatients: [makePatient('p1')], autoSave: null, customPresets: [{ jobName: 'x' }],
      blocked: true, reason: 'store_unresolved', items: [{ kind: 'patients', id: 'p-2', reason: 'listed_missing' }],
    });
    vi.stubGlobal('window', { electron: { loadLocalMigrationData: ipcMock, migrationReaderFormat: 2 } });
    await expect(runMigration({ session: SESSION })).rejects.toMatchObject({
      name: 'MigrationBlockedError', reason: 'store_unresolved', items: [{ kind: 'patients', id: 'p-2', reason: 'listed_missing' }],
    });
    expect(pushPatient).not.toHaveBeenCalled();
    expect(createServerPreset).not.toHaveBeenCalled();
  });

  it('잠김 사유(store_busy)를 넘긴다', async () => {
    const ipcMock = vi.fn().mockResolvedValue({ blocked: true, reason: 'store_locked', lockedReason: 'store_busy', items: [] });
    vi.stubGlobal('window', { electron: { loadLocalMigrationData: ipcMock, migrationReaderFormat: 2 } });
    await expect(runMigration({ session: SESSION })).rejects.toMatchObject({ name: 'MigrationBlockedError', reason: 'store_locked', lockedReason: 'store_busy' });
  });

  /** 독립형 저장소 채널 일곱 키(getStoreBridge) */
  function stubStandaloneStore(migrationSnapshot) {
    vi.stubGlobal('window', { electron: {
      storeGetStatus: vi.fn(), storeRescan: vi.fn(), storeResolve: vi.fn(), storeDeleteArchive: vi.fn(), storeSaveNamed: vi.fn(),
      storeMigrationSnapshot: migrationSnapshot, onStoreStatusChanged: vi.fn(),
    } });
  }

  it('독립형(저장소 채널): store-migration-snapshot으로 모으고 일반 읽기는 쓰지 않는다 — 프리셋은 예전처럼 보내지 않는다', async () => {
    const p1 = makePatient('p1');
    const snap = vi.fn().mockResolvedValue({ savedItems: [], indexedPatients: [p1], autoSave: null, customPresets: [{ jobName: 'x' }] });
    stubStandaloneStore(snap);
    pushPatient.mockResolvedValue({ ...p1, sync: { serverId: 'srv-1' } });
    const result = await runMigration({ session: SESSION });
    expect(snap).toHaveBeenCalledOnce();
    expect(loadSavedItems).not.toHaveBeenCalled();
    expect(loadAutoSave).not.toHaveBeenCalled();
    expect(result.migrated).toHaveLength(1);
    expect(createServerPreset).not.toHaveBeenCalled();
  });

  it('독립형(저장소 채널)이 blocked면 서버를 부르지 않는다', async () => {
    stubStandaloneStore(vi.fn().mockResolvedValue({ savedItems: [], indexedPatients: [makePatient('p1')], autoSave: null, customPresets: [], blocked: true, reason: 'store_locked', items: [] }));
    await expect(runMigration({ session: SESSION })).rejects.toBeInstanceOf(MigrationBlockedError);
    expect(pushPatient).not.toHaveBeenCalled();
  });

  it('독립형(저장소 채널)이 거부되면 읽기 실패로 던진다', async () => {
    stubStandaloneStore(vi.fn().mockRejectedValue(new Error('STORE_BLOCKED')));
    await expect(runMigration({ session: SESSION })).rejects.toBeInstanceOf(MigrationReadError);
    expect(pushPatient).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// migratePresetsToServer
// ---------------------------------------------------------------------------
describe('migratePresetsToServer', () => {
  beforeEach(() => {
    fetchServerPresets.mockResolvedValue([]);
    createServerPreset.mockResolvedValue({});
  });

  it('returns zeros for empty preset list', async () => {
    const result = await migratePresetsToServer([], { session: SESSION });
    expect(result).toEqual({ migrated: 0, skipped: 0, failed: [] });
    expect(fetchServerPresets).not.toHaveBeenCalled();
  });

  it('uploads new presets and returns migrated count', async () => {
    const preset = { jobName: '용접공', category: '제조업', description: '', modules: {} };
    createServerPreset.mockResolvedValue({ id: 'srv-1', ...preset });

    const result = await migratePresetsToServer([preset], { session: SESSION });

    expect(createServerPreset).toHaveBeenCalledOnce();
    expect(result.migrated).toBe(1);
    expect(result.skipped).toBe(0);
    expect(result.failed).toHaveLength(0);
  });

  it('skips presets already on the server', async () => {
    const existing = { jobName: '용접공', category: '미분류', description: '' };
    fetchServerPresets.mockResolvedValue([existing]);

    const result = await migratePresetsToServer([existing], { session: SESSION });

    expect(createServerPreset).not.toHaveBeenCalled();
    expect(result.migrated).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it('deduplicates within the local batch', async () => {
    const preset = { jobName: '용접공', category: '제조업', description: '', modules: {} };

    const result = await migratePresetsToServer([preset, preset], { session: SESSION });

    expect(createServerPreset).toHaveBeenCalledOnce();
    expect(result.migrated).toBe(1);
    expect(result.skipped).toBe(1);
  });

  it('collects POST failures without throwing', async () => {
    const preset = { jobName: '용접공', category: '제조업', description: '', modules: {} };
    createServerPreset.mockRejectedValue(new Error('server error'));

    const result = await migratePresetsToServer([preset], { session: SESSION });

    expect(result.migrated).toBe(0);
    expect(result.failed).toHaveLength(1);
  });

  it('absorbs fetchServerPresets failure into result without throwing', async () => {
    const preset = { jobName: '용접공', category: '제조업', description: '', modules: {} };
    fetchServerPresets.mockRejectedValue(new Error('network error'));

    const result = await migratePresetsToServer([preset], { session: SESSION });

    expect(result.migrated).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.failed).toHaveLength(1);
    expect(createServerPreset).not.toHaveBeenCalled();
  });
});
