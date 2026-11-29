import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  pullPatients,
  fetchPatient,
  pushPatient,
  applyVideoAnalysisJob,
  deletePatientOnServer,
  pushPendingPatients,
  mergeServerPatient,
  mergePushedPatientAck,
  applyPushFailures,
  applyWorkspaceSaveAck,
  mergePulledPatients,
  acquirePatientLock,
  renewPatientLock,
  forcePatientLock,
  peekPatientLock,
  releasePatientLock,
  isLockError,
  isNetworkError,
  computeCommittedFlushOutcomes,
} from '../patientServerRepository.js';
import { setLockToken, clearAllLockTokens } from '../lockTokenStore.js';
import { canEditPatient } from '../../utils/patientOwnership.js';

vi.mock('../../api/client', async () => {
  const actual = await vi.importActual('../../api/client');
  return {
    ...actual,
    requestJson: vi.fn(),
  };
});

import { requestJson } from '../../api/client';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const SESSION = { userId: 'u1', organizationId: 'org1', accessToken: 'tok' };

function makeServerPatient(overrides = {}) {
  return {
    id:    'server-1',
    phase: 'intake',
    data:  { shared: { name: 'Kim', patientNo: 'P001' }, modules: {}, activeModules: [] },
    sync:  { serverId: 'server-1', revision: 1, syncStatus: 'synced', lastSyncedAt: '2024-01-01T00:00:00.000Z' },
    ...overrides,
  };
}

function makeLocalPatient(overrides = {}) {
  return {
    id:    'local-uuid',
    phase: 'intake',
    data:  { shared: { name: 'Kim', patientNo: 'P001' }, modules: {}, activeModules: [] },
    sync:  { serverId: null, revision: 0, syncStatus: 'local-only', lastSyncedAt: null },
    ...overrides,
  };
}

beforeEach(() => {
  requestJson.mockReset();
});

afterEach(() => {
  clearAllLockTokens();
});

// ---------------------------------------------------------------------------
// pullPatients
// ---------------------------------------------------------------------------

describe('pullPatients', () => {
  it('returns mapped items preserving server id', async () => {
    const sp = makeServerPatient();
    requestJson.mockResolvedValue({ items: [sp], total: 1 });

    const result = await pullPatients({ session: SESSION });

    expect(result.total).toBe(1);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].id).toBe('server-1');
    expect(result.items[0].sync.syncStatus).toBe('synced');
  });

  it('falls back total to items.length when total is absent', async () => {
    requestJson.mockResolvedValue({ items: [makeServerPatient(), makeServerPatient({ id: 'server-2' })] });
    const result = await pullPatients({ session: SESSION });
    expect(result.total).toBe(2);
  });

  it('appends non-empty query params to path', async () => {
    requestJson.mockResolvedValue({ items: [], total: 0 });

    await pullPatients({ session: SESSION, params: { q: 'Kim', limit: 50, offset: '' } });

    const [path] = requestJson.mock.calls[0];
    expect(path).toContain('q=Kim');
    expect(path).toContain('limit=50');
    expect(path).not.toContain('offset');   // empty string filtered out
  });

  it('omits query string when params is empty', async () => {
    requestJson.mockResolvedValue({ items: [], total: 0 });
    await pullPatients({ session: SESSION });
    const [path] = requestJson.mock.calls[0];
    expect(path).toBe('/api/patients');
  });

  it('uses the authenticated session base URL before stale settings', async () => {
    requestJson.mockResolvedValue({ items: [], total: 0 });
    const session = { ...SESSION, apiBaseUrl: 'https://session.example' };
    const settings = { apiBaseUrl: 'https://stale-settings.example' };

    await pullPatients({ session, settings });

    expect(requestJson).toHaveBeenCalledWith('/api/patients', expect.objectContaining({
      baseUrl: 'https://session.example',
    }));
  });
});

describe('fetchPatient', () => {
  it('loads a single patient by server id', async () => {
    requestJson.mockResolvedValue(makeServerPatient({ id: 'server-1' }));

    const result = await fetchPatient('server-1', { session: SESSION });

    const [path] = requestJson.mock.calls[0];
    expect(path).toBe('/api/patients/server-1');
    expect(result.id).toBe('server-1');
    expect(result.sync.syncStatus).toBe('synced');
  });
});

// ---------------------------------------------------------------------------
// pushPatient — POST (local-only)
// ---------------------------------------------------------------------------

describe('pushPatient — POST (no serverId)', () => {
  it('throws 400 when patient.id is missing (Idempotency-Key guard)', async () => {
    const patient = makeLocalPatient({ id: undefined });
    await expect(pushPatient(patient, { session: SESSION }))
      .rejects.toMatchObject({ status: 400 });
    expect(requestJson).not.toHaveBeenCalled();
  });

  it('sends POST with Idempotency-Key header and local id in body', async () => {
    const returned = makeServerPatient({ id: 'local-uuid' });
    requestJson.mockResolvedValue(returned);

    const patient = makeLocalPatient();
    await pushPatient(patient, { session: SESSION });

    const [path, opts] = requestJson.mock.calls[0];
    expect(path).toBe('/api/patients');
    expect(opts.method).toBe('POST');
    expect(opts.headers['Idempotency-Key']).toBe('local-uuid');
    expect(opts.body.id).toBe('local-uuid');
    expect(opts.body.data).toEqual(patient.data);
    // PR0-A: 완료 보고 3필드도 함께 실려야 한다(activeModules가 비어 있어 false).
    expect(opts.body.modulesCompleteObserved).toBe(false);
    expect(typeof opts.body.completionClientBuildVersion).toBe('string');
    expect(typeof opts.body.completionClientSchemaVersion).toBe('number');
  });

  it('preserves local id in the returned patient', async () => {
    requestJson.mockResolvedValue(makeServerPatient({ id: 'local-uuid' }));
    const result = await pushPatient(makeLocalPatient(), { session: SESSION });
    expect(result.id).toBe('local-uuid');
    expect(result.sync.syncStatus).toBe('synced');
  });

  it('preserves local meta when the server response omits it', async () => {
    requestJson.mockResolvedValue(makeServerPatient({ id: 'local-uuid' }));
    const meta = {
      organizationId: 'org1',
      ownerUserId:   'u1',
      createdBy:     'u1',
      updatedBy:     'u1',
      authMode:      'intranet',
      source:        'web',
    };

    const result = await pushPatient(makeLocalPatient({ meta }), { session: SESSION });

    expect(result.meta).toEqual(meta);
  });
});

// ---------------------------------------------------------------------------
// pushPatient — PATCH (dirty)
// ---------------------------------------------------------------------------

describe('pushPatient — PATCH (has serverId)', () => {
  it('sends PATCH to /api/patients/:serverId with If-Match header', async () => {
    requestJson.mockResolvedValue(makeServerPatient({ id: 'server-1' }));

    const patient = makeLocalPatient({
      id:   'local-uuid',
      sync: { serverId: 'server-1', revision: 3, syncStatus: 'dirty', lastSyncedAt: null },
    });
    await pushPatient(patient, { session: SESSION });

    const [path, opts] = requestJson.mock.calls[0];
    expect(path).toBe('/api/patients/server-1');
    expect(opts.method).toBe('PATCH');
    expect(opts.headers['If-Match']).toBe('3');
    // PR0-A: PATCH도 POST와 동일하게 완료 보고 3필드를 실어보낸다.
    expect(opts.body.modulesCompleteObserved).toBe(false);
    expect(typeof opts.body.completionClientBuildVersion).toBe('string');
    expect(typeof opts.body.completionClientSchemaVersion).toBe('number');
  });

  it('preserves local id even though server id differs', async () => {
    requestJson.mockResolvedValue(makeServerPatient({ id: 'server-1' }));

    const patient = makeLocalPatient({
      id:   'local-uuid',
      sync: { serverId: 'server-1', revision: 1, syncStatus: 'dirty', lastSyncedAt: null },
    });
    const result = await pushPatient(patient, { session: SESSION });

    expect(result.id).toBe('local-uuid');
    expect(result.sync.serverId).toBe('server-1');
  });

  it.each([
    ['undefined', undefined],
    ['null',      null],
    ['0',         0],
    ['-1',        -1],
    ['NaN',       NaN],
    ['1.5',       1.5],
  ])('throws 400 when revision is %s (If-Match guard)', async (_label, rev) => {
    const patient = makeLocalPatient({
      sync: { serverId: 'server-1', revision: rev, syncStatus: 'dirty', lastSyncedAt: null },
    });
    await expect(pushPatient(patient, { session: SESSION }))
      .rejects.toMatchObject({ status: 400 });
    expect(requestJson).not.toHaveBeenCalled();
  });

  it('rethrows 409 conflict without modification', async () => {
    const err = new Error('Conflict');
    err.status = 409;
    err.data   = { code: 'CONFLICT', currentRevision: 5 };
    requestJson.mockRejectedValue(err);

    const patient = makeLocalPatient({
      sync: { serverId: 'server-1', revision: 3, syncStatus: 'dirty', lastSyncedAt: null },
    });
    await expect(pushPatient(patient, { session: SESSION }))
      .rejects.toMatchObject({ status: 409 });
  });
});

// ---------------------------------------------------------------------------
// applyVideoAnalysisJob — POST /api/video-analysis/jobs/:jobId/apply
// ---------------------------------------------------------------------------

describe('applyVideoAnalysisJob', () => {
  it('computes the completion report from computedData, not the pre-apply patient', async () => {
    requestJson.mockResolvedValue({ patient: makeServerPatient({ id: 'server-1' }) });

    const patient = makeLocalPatient({
      id: 'local-uuid',
      sync: { serverId: 'server-1', revision: 2, syncStatus: 'synced', lastSyncedAt: null },
    });
    // computedData가 patient.data와 다른 activeModules를 가질 수 있다(§video apply가 만든
    // 새 data) — 완료 여부는 이 값 기준이어야 한다.
    const computedData = { shared: { name: 'Kim' }, modules: {}, activeModules: [] };

    await applyVideoAnalysisJob('job-1', patient, computedData, {
      appliedInputsHash: 'hash-1', appliedInputsCount: 1, sourceAnalysisJobIds: ['src-1'],
      session: SESSION,
    });

    const [path, opts] = requestJson.mock.calls[0];
    expect(path).toBe('/api/video-analysis/jobs/job-1/apply');
    expect(opts.body.data).toBe(computedData);
    expect(opts.body.modulesCompleteObserved).toBe(false);
    expect(typeof opts.body.completionClientBuildVersion).toBe('string');
    expect(typeof opts.body.completionClientSchemaVersion).toBe('number');
  });
});

// ---------------------------------------------------------------------------
// deletePatientOnServer
// ---------------------------------------------------------------------------

describe('deletePatientOnServer', () => {
  it('sends DELETE with revision in query param', async () => {
    requestJson.mockResolvedValue(null);

    await deletePatientOnServer('server-1', 4, { session: SESSION });

    const [path, opts] = requestJson.mock.calls[0];
    expect(path).toBe('/api/patients/server-1?revision=4');
    expect(opts.method).toBe('DELETE');
  });

  it('throws 400 when serverId is missing', async () => {
    await expect(deletePatientOnServer(null, 1, { session: SESSION }))
      .rejects.toMatchObject({ status: 400 });
    expect(requestJson).not.toHaveBeenCalled();
  });

  it.each([
    ['undefined', undefined],
    ['null',      null],
    ['0',         0],
    ['-1',        -1],
    ['NaN',       NaN],
    ['1.5',       1.5],
  ])('throws 400 when revision is %s', async (_label, rev) => {
    await expect(deletePatientOnServer('server-1', rev, { session: SESSION }))
      .rejects.toMatchObject({ status: 400 });
    expect(requestJson).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// pushPendingPatients
// ---------------------------------------------------------------------------

describe('pushPendingPatients', () => {
  it('syncs local-only and dirty, skips synced and conflict', async () => {
    const patients = [
      makeLocalPatient({ id: 'p1', sync: { syncStatus: 'local-only', serverId: null,     revision: 0, lastSyncedAt: null } }),
      makeLocalPatient({ id: 'p2', sync: { syncStatus: 'dirty',      serverId: 's2',     revision: 1, lastSyncedAt: null } }),
      makeLocalPatient({ id: 'p3', sync: { syncStatus: 'synced',     serverId: 's3',     revision: 1, lastSyncedAt: '...' } }),
      makeLocalPatient({ id: 'p4', sync: { syncStatus: 'conflict',   serverId: 's4',     revision: 1, lastSyncedAt: null } }),
    ];
    requestJson
      .mockResolvedValueOnce(makeServerPatient({ id: 'p1' }))
      .mockResolvedValueOnce(makeServerPatient({ id: 'p2' }));

    const { synced, failed } = await pushPendingPatients(patients, { session: SESSION });

    expect(synced).toHaveLength(2);
    expect(failed).toHaveLength(0);
    expect(requestJson).toHaveBeenCalledTimes(2);
  });

  it('collects individual failures without throwing', async () => {
    const err = new Error('Network error');
    requestJson.mockRejectedValue(err);

    const patients = [makeLocalPatient({ id: 'p1' })];
    const { synced, failed } = await pushPendingPatients(patients, { session: SESSION });

    expect(synced).toHaveLength(0);
    expect(failed).toHaveLength(1);
    expect(failed[0].patient.id).toBe('p1');
    expect(failed[0].error).toBe(err);
    expect(failed[0].kind).toBe('error');
  });

  it('marks 409 failures as conflict kind', async () => {
    const err = new Error('Conflict');
    err.status = 409;
    requestJson.mockRejectedValue(err);

    const patients = [makeLocalPatient({
      id: 'p1',
      sync: { syncStatus: 'dirty', serverId: 's1', revision: 1, lastSyncedAt: null },
    })];
    const { synced, failed } = await pushPendingPatients(patients, { session: SESSION });

    expect(synced).toHaveLength(0);
    expect(failed).toHaveLength(1);
    expect(failed[0].kind).toBe('conflict');
  });

  it('marks 423 failures as lock kind', async () => {
    const err = new Error('Locked');
    err.status = 423;
    err.data = { code: 'LOCK_HELD', holder: { holderName: 'Dr. Lee' } };
    requestJson.mockRejectedValue(err);

    const patients = [makeLocalPatient({
      id: 'p1',
      sync: { syncStatus: 'dirty', serverId: 's1', revision: 1, lastSyncedAt: null },
    })];
    const { failed } = await pushPendingPatients(patients, { session: SESSION });

    expect(failed).toHaveLength(1);
    expect(failed[0].kind).toBe('lock');
  });

  it('marks fetch-level TypeError (no HTTP response) as offline kind', async () => {
    requestJson.mockRejectedValue(new TypeError('Failed to fetch'));

    const patients = [makeLocalPatient({ id: 'p1' })];
    const { failed } = await pushPendingPatients(patients, { session: SESSION });

    expect(failed).toHaveLength(1);
    expect(failed[0].kind).toBe('offline');
  });

  it('reads the stored lease token for the pushed patient and sends it as X-Lock-Token', async () => {
    setLockToken('p1', 'lease-abc');
    requestJson.mockResolvedValueOnce(makeServerPatient({ id: 'p1' }));

    const patients = [makeLocalPatient({
      id: 'p1',
      sync: { syncStatus: 'dirty', serverId: 's1', revision: 1, lastSyncedAt: null },
    })];
    await pushPendingPatients(patients, { session: SESSION });

    const [, opts] = requestJson.mock.calls[0];
    expect(opts.headers['X-Lock-Token']).toBe('lease-abc');
  });

  it('omits X-Lock-Token entirely when no token is stored for that patient', async () => {
    requestJson.mockResolvedValueOnce(makeServerPatient({ id: 'p1' }));

    const patients = [makeLocalPatient({
      id: 'p1',
      sync: { syncStatus: 'dirty', serverId: 's1', revision: 1, lastSyncedAt: null },
    })];
    await pushPendingPatients(patients, { session: SESSION });

    const [, opts] = requestJson.mock.calls[0];
    expect(opts.headers).not.toHaveProperty('X-Lock-Token');
  });

  it('returns empty results for an all-synced list', async () => {
    const patients = [
      makeLocalPatient({ sync: { syncStatus: 'synced', serverId: 's1', revision: 1, lastSyncedAt: '...' } }),
    ];
    const { synced, failed } = await pushPendingPatients(patients, { session: SESSION });
    expect(synced).toHaveLength(0);
    expect(failed).toHaveLength(0);
    expect(requestJson).not.toHaveBeenCalled();
  });

  it('returns synced entries as { patient, serverPatient } pairs preserving the pushed snapshot', async () => {
    const pushed = makeLocalPatient({ id: 'p1' });
    const ack = makeServerPatient({ id: 'p1' });
    requestJson.mockResolvedValueOnce(ack);

    const { synced } = await pushPendingPatients([pushed], { session: SESSION });

    expect(synced).toHaveLength(1);
    expect(synced[0].patient).toBe(pushed);
    expect(synced[0].serverPatient).toEqual(expect.objectContaining({ id: 'p1' }));
  });

  it('skips redacted workspace snapshot stubs', async () => {
    const patients = [
      { id: 'redacted-1', redacted: true },
      makeLocalPatient({ id: 'p1' }),
    ];
    requestJson.mockResolvedValueOnce(makeServerPatient({ id: 'p1' }));

    const { synced, failed } = await pushPendingPatients(patients, { session: SESSION });

    expect(synced).toHaveLength(1);
    expect(failed).toHaveLength(0);
    expect(requestJson).toHaveBeenCalledTimes(1);
  });

  // 방어적 이중 확인: usePatientSync가 호출 전에 이미 syncPaused 환자를 걸러내지만("저장하지
  // 않고 이동"), 이 함수 자체도 그 불변조건을 스스로 지켜야 한다 — 호출부가 실수로 걸러내지
  // 않은 채 넘겨도 paused 환자가 조용히 push되면 안 된다.
  it('skips a syncPaused patient even though its syncStatus is still dirty', async () => {
    const patients = [
      makeLocalPatient({ id: 'paused', sync: { syncStatus: 'dirty', serverId: 's1', revision: 1, syncPaused: true, lastSyncedAt: null } }),
      makeLocalPatient({ id: 'p1' }),
    ];
    requestJson.mockResolvedValueOnce(makeServerPatient({ id: 'p1' }));

    const { synced, failed } = await pushPendingPatients(patients, { session: SESSION });

    expect(synced).toHaveLength(1);
    expect(synced[0].patient.id).toBe('p1');
    expect(failed).toHaveLength(0);
    expect(requestJson).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// mergeServerPatient
// ---------------------------------------------------------------------------

describe('mergeServerPatient', () => {
  it('appends patient not present in local list', () => {
    const result = mergeServerPatient([], makeServerPatient());
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('server-1');
  });

  it('replaces synced patient matched by id, preserving local id', () => {
    const local = makeLocalPatient({ id: 'server-1', sync: { serverId: 'server-1', revision: 1, syncStatus: 'synced', lastSyncedAt: null } });
    const sp    = makeServerPatient({ sync: { serverId: 'server-1', revision: 2, syncStatus: 'synced', lastSyncedAt: '2024-06-01T00:00:00Z' } });

    const result = mergeServerPatient([local], sp);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('server-1');
    expect(result[0].sync.revision).toBe(2);
    expect(result[0].sync.syncStatus).toBe('synced');
  });

  it('matches synced patient by sync.serverId and preserves distinct local id', () => {
    const local = makeLocalPatient({ id: 'local-uuid', sync: { serverId: 'server-1', revision: 1, syncStatus: 'synced', lastSyncedAt: null } });
    const sp    = makeServerPatient({ id: 'server-1', sync: { serverId: 'server-1', revision: 2, syncStatus: 'synced', lastSyncedAt: '...' } });

    const result = mergeServerPatient([local], sp);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('local-uuid');
    expect(result[0].sync.revision).toBe(2);
  });

  it('preserves local meta when replacing a synced patient with a server response', () => {
    const meta = {
      organizationId: 'org1',
      ownerUserId:   'u1',
      createdBy:     'u1',
      updatedBy:     'u1',
      authMode:      'intranet',
      source:        'web',
    };
    const local = makeLocalPatient({
      id:   'local-uuid',
      meta,
      sync: { serverId: 'server-1', revision: 1, syncStatus: 'synced', lastSyncedAt: null },
    });
    const sp = makeServerPatient({
      id:   'server-1',
      sync: { serverId: 'server-1', revision: 2, syncStatus: 'synced', lastSyncedAt: '...' },
    });

    const result = mergeServerPatient([local], sp);

    expect(result[0].meta).toEqual(meta);
  });

  it('preserves dirty local data and marks conflict when pulled server revision is newer', () => {
    const local = makeLocalPatient({ id: 'local-uuid', sync: { serverId: 'server-1', revision: 1, syncStatus: 'dirty', lastSyncedAt: null } });
    const dirtyData = { shared: { name: 'Local Edit', patientNo: 'P001' }, modules: {}, activeModules: [] };
    const sp = makeServerPatient({
      id: 'server-1',
      data: { shared: { name: 'Server Edit', patientNo: 'P001' }, modules: {}, activeModules: [] },
      sync: { serverId: 'server-1', revision: 2, syncStatus: 'synced', lastSyncedAt: '...' },
    });

    const result = mergeServerPatient([{ ...local, data: dirtyData }], sp);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('local-uuid');
    expect(result[0].data).toEqual(dirtyData);
    expect(result[0].sync.syncStatus).toBe('conflict');
    expect(result[0].sync.conflict.serverRevision).toBe(2);
    expect(result[0].sync.conflict.serverPatient.data.shared.name).toBe('Server Edit');
  });

  it('preserves dirty local data without conflict when pulled revision is not newer', () => {
    const local = makeLocalPatient({ id: 'local-uuid', sync: { serverId: 'server-1', revision: 2, syncStatus: 'dirty', lastSyncedAt: null } });
    const sp    = makeServerPatient({ id: 'server-1', sync: { serverId: 'server-1', revision: 2, syncStatus: 'synced', lastSyncedAt: '...' } });

    const result = mergeServerPatient([local], sp);

    expect(result[0]).toBe(local);
    expect(result[0].sync.syncStatus).toBe('dirty');
  });

  it('preserves existing delete conflict intent when pull attaches the server version', () => {
    const local = makeLocalPatient({
      id: 'local-uuid',
      sync: {
        serverId: 'server-1',
        revision: 1,
        syncStatus: 'conflict',
        lastSyncedAt: null,
        conflict: { kind: 'delete', serverRevision: 2 },
      },
    });
    const sp = makeServerPatient({
      id: 'server-1',
      data: { shared: { name: 'Server Still Exists', patientNo: 'P001' }, modules: {}, activeModules: [] },
      sync: { serverId: 'server-1', revision: 2, syncStatus: 'synced', lastSyncedAt: '...' },
    });

    const result = mergeServerPatient([local], sp);

    expect(result[0].sync.syncStatus).toBe('conflict');
    expect(result[0].sync.conflict.kind).toBe('delete');
    expect(result[0].sync.conflict.serverPatient.data.shared.name).toBe('Server Still Exists');
  });

  it('does not mutate the original array', () => {
    const original = [makeLocalPatient()];
    const before   = original[0];
    mergeServerPatient(original, makeServerPatient());
    expect(original[0]).toBe(before);
  });
});

describe('mergePushedPatientAck', () => {
  it('keeps newer local dirty edits when a stale push acknowledgement returns', () => {
    const local = makeLocalPatient({
      id: 'local-uuid',
      data: { shared: { name: 'Local Later Edit', patientNo: 'P001' }, modules: {}, activeModules: [] },
      sync: { serverId: 'local-uuid', revision: 1, syncStatus: 'dirty', lastSyncedAt: null },
    });
    const ack = makeServerPatient({
      id: 'local-uuid',
      data: { shared: { name: 'Earlier Pushed Edit', patientNo: 'P001' }, modules: {}, activeModules: [] },
      sync: { serverId: 'local-uuid', revision: 2, syncStatus: 'synced', lastSyncedAt: '2024-06-01T00:00:00Z' },
    });

    const result = mergePushedPatientAck([local], ack);

    expect(result).toHaveLength(1);
    expect(result[0].data.shared.name).toBe('Local Later Edit');
    expect(result[0].sync.syncStatus).toBe('dirty');
    expect(result[0].sync.revision).toBe(2);
    expect(result[0].sync.conflict).toBeUndefined();
  });

  it('preserves server warnings while keeping newer local dirty edits', () => {
    const local = makeLocalPatient({
      id: 'local-uuid',
      data: { shared: { name: 'New Name', patientNo: 'P001' }, modules: {}, activeModules: [] },
      sync: { serverId: 'local-uuid', revision: 1, syncStatus: 'dirty', lastSyncedAt: null },
    });
    const warning = {
      code: 'PATIENT_NAME_MISMATCH',
      message: 'Name differs',
      existingName: 'Old Name',
      incomingName: 'New Name',
    };
    const ack = makeServerPatient({
      id: 'local-uuid',
      sync: {
        serverId: 'local-uuid',
        revision: 2,
        syncStatus: 'synced',
        lastSyncedAt: '2024-06-01T00:00:00Z',
        warnings: [warning],
      },
    });

    const result = mergePushedPatientAck([local], ack);

    expect(result[0].sync.syncStatus).toBe('dirty');
    expect(result[0].sync.revision).toBe(2);
    expect(result[0].sync.warnings).toEqual([warning]);
  });

  it('applies the server acknowledgement when the local patient is still pending but not dirty', () => {
    const local = makeLocalPatient({
      id: 'local-uuid',
      sync: { serverId: null, revision: 0, syncStatus: 'local-only', lastSyncedAt: null },
    });
    const ack = makeServerPatient({
      id: 'local-uuid',
      sync: { serverId: 'local-uuid', revision: 1, syncStatus: 'synced', lastSyncedAt: '2024-06-01T00:00:00Z' },
    });

    const result = mergePushedPatientAck([local], ack);

    expect(result[0].sync.syncStatus).toBe('synced');
    expect(result[0].sync.revision).toBe(1);
  });

  it('converges dirty to synced when the local reference is identical to the pushed snapshot', () => {
    const local = makeLocalPatient({
      id: 'local-uuid',
      data: { shared: { name: 'Kim', patientNo: 'P001', doctorName: '' }, modules: {}, activeModules: [] },
      sync: { serverId: 'local-uuid', revision: 1, syncStatus: 'dirty', lastSyncedAt: null },
    });
    const ack = makeServerPatient({
      id: 'local-uuid',
      data: { shared: { name: 'Kim', patientNo: 'P001', doctorName: 'Dr. Echo' }, modules: {}, activeModules: [] },
      sync: { serverId: 'local-uuid', revision: 2, syncStatus: 'synced', lastSyncedAt: '2024-06-01T00:00:00Z' },
    });

    const result = mergePushedPatientAck([local], ack, local);

    expect(result[0].sync.syncStatus).toBe('synced');
    expect(result[0].sync.revision).toBe(2);
    // Server echo applied: doctorName resolved by server lands locally.
    expect(result[0].data.shared.doctorName).toBe('Dr. Echo');
    // Local id is preserved even when server returns its own id.
    expect(result[0].id).toBe('local-uuid');
  });

  it('converges dirty to synced when local and pushed snapshot share updatedAt', () => {
    const updatedAt = '2024-06-01T00:00:00.000Z';
    const pushed = makeLocalPatient({
      id: 'local-uuid',
      updatedAt,
      sync: { serverId: 'local-uuid', revision: 1, syncStatus: 'dirty', lastSyncedAt: null },
    });
    // Different object, same updatedAt — represents the same logical edit.
    const local = { ...pushed };
    const ack = makeServerPatient({
      id: 'local-uuid',
      sync: { serverId: 'local-uuid', revision: 2, syncStatus: 'synced', lastSyncedAt: '2024-06-01T00:00:01Z' },
    });

    const result = mergePushedPatientAck([local], ack, pushed);

    expect(result[0].sync.syncStatus).toBe('synced');
    expect(result[0].sync.revision).toBe(2);
  });

  it('keeps dirty when local was edited during the push (updatedAt differs)', () => {
    const pushed = makeLocalPatient({
      id: 'local-uuid',
      updatedAt: '2024-06-01T00:00:00.000Z',
      data: { shared: { name: 'Pushed Name', patientNo: 'P001' }, modules: {}, activeModules: [] },
      sync: { serverId: 'local-uuid', revision: 1, syncStatus: 'dirty', lastSyncedAt: null },
    });
    const local = {
      ...pushed,
      updatedAt: '2024-06-01T00:00:05.000Z',
      data: { shared: { name: 'Later Edit', patientNo: 'P001' }, modules: {}, activeModules: [] },
    };
    const ack = makeServerPatient({
      id: 'local-uuid',
      sync: { serverId: 'local-uuid', revision: 2, syncStatus: 'synced', lastSyncedAt: '2024-06-01T00:00:02Z' },
    });

    const result = mergePushedPatientAck([local], ack, pushed);

    expect(result[0].sync.syncStatus).toBe('dirty');
    expect(result[0].sync.revision).toBe(2);
    // Local data preserved — the user's later edit survives.
    expect(result[0].data.shared.name).toBe('Later Edit');
  });

  it('keeps dirty as a safe fallback when pushedPatient is omitted', () => {
    const local = makeLocalPatient({
      id: 'local-uuid',
      sync: { serverId: 'local-uuid', revision: 1, syncStatus: 'dirty', lastSyncedAt: null },
    });
    const ack = makeServerPatient({
      id: 'local-uuid',
      sync: { serverId: 'local-uuid', revision: 2, syncStatus: 'synced', lastSyncedAt: '2024-06-01T00:00:00Z' },
    });

    const result = mergePushedPatientAck([local], ack /* pushedPatient omitted */);

    expect(result[0].sync.syncStatus).toBe('dirty');
    expect(result[0].sync.revision).toBe(2);
  });

  it('keeps dirty when both updatedAt are undefined and references differ', () => {
    const pushed = makeLocalPatient({
      id: 'local-uuid',
      sync: { serverId: 'local-uuid', revision: 1, syncStatus: 'dirty', lastSyncedAt: null },
    });
    const local = { ...pushed }; // different reference, no updatedAt on either
    const ack = makeServerPatient({
      id: 'local-uuid',
      sync: { serverId: 'local-uuid', revision: 2, syncStatus: 'synced', lastSyncedAt: '2024-06-01T00:00:00Z' },
    });

    const result = mergePushedPatientAck([local], ack, pushed);

    expect(result[0].sync.syncStatus).toBe('dirty');
  });
});

// ---------------------------------------------------------------------------
// mergePulledPatients
// ---------------------------------------------------------------------------

describe('mergePulledPatients', () => {
  it('applies all pulled patients sequentially', () => {
    const local = makeLocalPatient({ id: 'local-uuid', sync: { serverId: 's1', revision: 1, syncStatus: 'synced', lastSyncedAt: null } });
    const sp1   = makeServerPatient({ id: 's1', sync: { serverId: 's1', revision: 2, syncStatus: 'synced', lastSyncedAt: '...' } });
    const sp2   = makeServerPatient({ id: 's2', sync: { serverId: 's2', revision: 1, syncStatus: 'synced', lastSyncedAt: '...' } });

    const result = mergePulledPatients([local], [sp1, sp2]);

    expect(result).toHaveLength(2);
    expect(result[0].id).toBe('local-uuid');
    expect(result[0].sync.revision).toBe(2);
    expect(result[1].id).toBe('s2');
  });

  it('returns unchanged list for empty pull', () => {
    const local  = [makeLocalPatient()];
    const result = mergePulledPatients(local, []);
    expect(result).toEqual(local);
  });
});

// ---------------------------------------------------------------------------
// 환자 단위 편집 락 — acquire/renew/force/peek/release 클라이언트 함수
// ---------------------------------------------------------------------------

describe('acquirePatientLock', () => {
  it('POSTs to /:id/lock with clientInstanceId, no X-Lock-Token header', async () => {
    requestJson.mockResolvedValue({ leaseToken: 'tok', expiresAt: '2024-01-01T00:00:00Z', ttlMs: 100000 });

    await acquirePatientLock('server-1', 'client-a', { session: SESSION });

    const [path, opts] = requestJson.mock.calls[0];
    expect(path).toBe('/api/patients/server-1/lock');
    expect(opts.method).toBe('POST');
    expect(opts.body).toEqual({ clientInstanceId: 'client-a' });
    expect(opts.headers?.['X-Lock-Token']).toBeUndefined();
  });

  it('propagates 423 with holder info on conflict', async () => {
    const err = new Error('Locked');
    err.status = 423;
    err.data = { code: 'LOCK_HELD', holder: { holderName: 'Dr. Lee' } };
    requestJson.mockRejectedValue(err);

    await expect(acquirePatientLock('server-1', 'client-a', { session: SESSION }))
      .rejects.toMatchObject({ status: 423, data: { code: 'LOCK_HELD' } });
  });
});

describe('renewPatientLock', () => {
  it('POSTs with X-Lock-Token header and empty body, no clientInstanceId', async () => {
    requestJson.mockResolvedValue({ expiresAt: '2024-01-01T00:01:40Z', ttlMs: 100000 });

    await renewPatientLock('server-1', 'lease-abc', { session: SESSION });

    const [path, opts] = requestJson.mock.calls[0];
    expect(path).toBe('/api/patients/server-1/lock');
    expect(opts.headers['X-Lock-Token']).toBe('lease-abc');
    expect(opts.body).toEqual({});
  });
});

describe('forcePatientLock', () => {
  it('POSTs to /:id/lock?force=true and always resolves', async () => {
    requestJson.mockResolvedValue({ leaseToken: 'new-tok', expiresAt: '2024-01-01T00:01:40Z', ttlMs: 100000 });

    const result = await forcePatientLock('server-1', 'client-a', { session: SESSION });

    const [path] = requestJson.mock.calls[0];
    expect(path).toBe('/api/patients/server-1/lock?force=true');
    expect(result.leaseToken).toBe('new-tok');
  });
});

describe('peekPatientLock', () => {
  it('GETs /:id/lock and unwraps the { lock } envelope', async () => {
    requestJson.mockResolvedValue({ lock: { holderName: 'Dr. Kim', acquiredAt: 'x', expiresAt: 'y' } });

    const result = await peekPatientLock('server-1', { session: SESSION });

    const [path, opts] = requestJson.mock.calls[0];
    expect(path).toBe('/api/patients/server-1/lock');
    expect(opts.method ?? 'GET').toBe('GET');
    expect(result.holderName).toBe('Dr. Kim');
  });

  it('returns null when nobody holds the lock', async () => {
    requestJson.mockResolvedValue({ lock: null });
    const result = await peekPatientLock('server-1', { session: SESSION });
    expect(result).toBeNull();
  });
});

describe('releasePatientLock', () => {
  it('DELETEs with X-Lock-Token header', async () => {
    requestJson.mockResolvedValue(null);

    await releasePatientLock('server-1', 'lease-abc', { session: SESSION });

    const [path, opts] = requestJson.mock.calls[0];
    expect(path).toBe('/api/patients/server-1/lock');
    expect(opts.method).toBe('DELETE');
    expect(opts.headers['X-Lock-Token']).toBe('lease-abc');
  });

  it('is a no-op (does not call the server) when no token is given', async () => {
    await releasePatientLock('server-1', null, { session: SESSION });
    expect(requestJson).not.toHaveBeenCalled();
  });
});

describe('isLockError', () => {
  it('is true only for status 423', () => {
    expect(isLockError({ status: 423 })).toBe(true);
    expect(isLockError({ status: 409 })).toBe(false);
    expect(isLockError(null)).toBe(false);
  });
});

describe('isNetworkError', () => {
  it('is true for a fetch-level TypeError without a status', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
  });

  it('is false for a TypeError that already carries an HTTP status (defensive)', () => {
    const err = new TypeError('weird');
    err.status = 500;
    expect(isNetworkError(err)).toBe(false);
  });

  it('is false for a plain Error without a status (unclassified, not necessarily offline)', () => {
    expect(isNetworkError(new Error('something else'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// computeCommittedFlushOutcomes
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// applyWorkspaceSaveAck — 워크스페이스 저장 응답(HF1)을 로컬 환자 상태에 반영
// ---------------------------------------------------------------------------
describe('applyWorkspaceSaveAck', () => {
  const ID = '11111111-1111-1111-1111-111111111111';

  function localPatient(syncOverrides = {}, patientOverrides = {}) {
    return {
      id: ID,
      updatedAt: '2024-01-01T00:00:00.000Z',
      data: { shared: { name: 'Kim' }, modules: {}, activeModules: [] },
      sync: { serverId: null, revision: 0, syncStatus: 'local-only', lastSyncedAt: null, ...syncOverrides },
      ...patientOverrides,
    };
  }

  it('저장 중 편집이 없으면 synced로 바꾸고 서버가 확정한 revision/serverId를 싣는다', () => {
    const sent = localPatient();
    const next = applyWorkspaceSaveAck([sent], [sent], { saved: [{ id: ID, revision: 1 }] });
    expect(next[0].sync).toMatchObject({ serverId: ID, revision: 1, syncStatus: 'synced' });
    expect(next[0].sync.lastSyncedAt).toEqual(expect.any(String));
  });

  it('synced 환자가 저장 중 편집됐으면 데이터를 보존하고 dirty로 남기며 revision만 올린다', () => {
    const sent = localPatient({ serverId: ID, revision: 2, syncStatus: 'synced' });
    const edited = { ...sent, updatedAt: '2024-01-01T00:00:05.000Z', data: { ...sent.data, shared: { name: 'Kim 수정' } } };
    const next = applyWorkspaceSaveAck([edited], [sent], { saved: [{ id: ID, revision: 3 }] });
    expect(next[0].data.shared.name).toBe('Kim 수정');
    expect(next[0].sync).toMatchObject({ serverId: ID, revision: 3, syncStatus: 'dirty' });
  });

  it('local-only 환자가 저장 중 편집돼도 변경분을 잃지 않는다 — serverId/revision만 채우고 dirty(다음 푸시는 PATCH)', () => {
    const sent = localPatient();
    const edited = { ...sent, updatedAt: '2024-01-01T00:00:09.000Z', data: { ...sent.data, shared: { name: 'Kim 저장 중 편집' } } };
    const next = applyWorkspaceSaveAck([edited], [sent], { saved: [{ id: ID, revision: 1 }] });
    expect(next[0].data.shared.name).toBe('Kim 저장 중 편집');
    expect(next[0].sync).toMatchObject({ serverId: ID, revision: 1, syncStatus: 'dirty' });
  });

  it('보낸 스냅샷을 알 수 없으면(편집 여부 판정 불가) 보수적으로 dirty', () => {
    const next = applyWorkspaceSaveAck([localPatient()], [], { saved: [{ id: ID, revision: 1 }] });
    expect(next[0].sync.syncStatus).toBe('dirty');
  });

  it('해결 전 충돌 상태 환자는 saved 응답으로 덮어쓰지 않는다', () => {
    const conflicted = localPatient({ serverId: ID, revision: 1, syncStatus: 'conflict', conflict: { kind: 'push' } });
    const next = applyWorkspaceSaveAck([conflicted], [conflicted], { saved: [{ id: ID, revision: 2 }] });
    expect(next[0]).toBe(conflicted);
  });

  it('conflicts는 PATCH 409와 같은 모양의 sync.conflict로 표시된다(ConflictResolveModal 재사용)', () => {
    const local = localPatient({ serverId: ID, revision: 1, syncStatus: 'synced' });
    const next = applyWorkspaceSaveAck([local], [local], { conflicts: [{ id: ID, serverRevision: 5 }] });
    expect(next[0].sync.syncStatus).toBe('conflict');
    expect(next[0].sync.conflict).toMatchObject({ kind: 'push', code: 'CONFLICT', serverRevision: 5 });
  });

  it('lockedByOther는 kind: lock 충돌로 표시되고 holder를 싣는다', () => {
    const local = localPatient({ serverId: ID, revision: 1, syncStatus: 'dirty' });
    const holder = { holderName: 'Dr. Lee', acquiredAt: 'a', expiresAt: 'b' };
    const next = applyWorkspaceSaveAck([local], [local], { lockedByOther: [{ id: ID, holder }] });
    expect(next[0].sync.syncStatus).toBe('conflict');
    expect(next[0].sync.conflict).toMatchObject({ kind: 'lock', code: 'LOCK_HELD', holder });
  });

  it('skipped 환자와 목록에 없는 id는 상태를 바꾸지 않는다', () => {
    const local = localPatient({ serverId: ID, revision: 1, syncStatus: 'synced' });
    const next = applyWorkspaceSaveAck([local], [local], {
      skipped: [{ id: ID, reason: 'not_assigned' }],
      saved: [{ id: 'unknown-id', revision: 9 }],
      conflicts: [{ id: 'unknown-id', serverRevision: 9 }],
    });
    expect(next[0]).toBe(local);
  });

  it('ack가 없으면(로컬 저장·구서버) 환자 배열을 그대로 돌려준다', () => {
    const patients = [localPatient()];
    expect(applyWorkspaceSaveAck(patients, patients, null)).toBe(patients);
    expect(applyWorkspaceSaveAck(patients, patients, undefined)).toBe(patients);
  });

  describe('담당의 반영 — 저장 직후에도 본인 환자를 편집할 수 있어야 한다', () => {
    const session = { mode: 'intranet', user: { id: 'doc-1', role: 'doctor' } };
    const created = () => localPatient({}, { meta: { createdBy: 'doc-1' } });

    it('saved 응답의 담당의를 환자에 싣는다(저장 전 true → 저장 후에도 true)', () => {
      const sent = created();
      expect(canEditPatient(sent, session)).toBe(true); // local-only + 본인 생성 임시 허용
      const next = applyWorkspaceSaveAck([sent], [sent], {
        saved: [{ id: ID, revision: 1, assignedDoctorUserId: 'doc-1' }],
      });
      expect(next[0].assignedDoctorUserId).toBe('doc-1');
      expect(next[0].sync.syncStatus).toBe('synced');
      expect(canEditPatient(next[0], session)).toBe(true);
    });

    it('서버가 담당의 없음(null)으로 확정한 환자는 읽기 전용이 된다 — 서버 PATCH 규칙과 같다', () => {
      const sent = created();
      const next = applyWorkspaceSaveAck([sent], [sent], {
        saved: [{ id: ID, revision: 1, assignedDoctorUserId: null }],
      });
      expect(next[0].assignedDoctorUserId).toBeNull();
      expect(canEditPatient(next[0], session)).toBe(false);
    });

    it('응답에 담당의 필드가 없으면(구서버) 기존 값을 건드리지 않는다', () => {
      const sent = { ...created(), assignedDoctorUserId: 'doc-9' };
      const next = applyWorkspaceSaveAck([sent], [sent], { saved: [{ id: ID, revision: 1 }] });
      expect(next[0].assignedDoctorUserId).toBe('doc-9');
    });
  });

  describe('오래된 응답 무시 — 요청 이후 서버 revision이 움직인 환자', () => {
    const synced = revision => localPatient({ serverId: ID, revision, syncStatus: 'synced' });

    it('늦게 도착한 saved 응답은 revision을 거꾸로 돌리지 않는다', () => {
      const sent = synced(2);
      const advanced = synced(4); // 그 사이 자동 PATCH가 두 번 성공
      const next = applyWorkspaceSaveAck([advanced], [sent], { saved: [{ id: ID, revision: 3 }] });
      expect(next[0]).toBe(advanced);
      expect(next[0].sync.revision).toBe(4);
    });

    it('이미 앞선 revision이면 늦은 conflicts 응답이 최신 환자를 다시 충돌로 만들지 않는다', () => {
      const sent = synced(2);
      const advanced = synced(3); // 자동 PATCH가 revision 3으로 성공
      const next = applyWorkspaceSaveAck([advanced], [sent], { conflicts: [{ id: ID, serverRevision: 3 }] });
      expect(next[0]).toBe(advanced);
      expect(next[0].sync.syncStatus).toBe('synced');
    });

    it('이미 앞선 revision이면 늦은 lockedByOther 응답도 무시한다', () => {
      const sent = synced(2);
      const advanced = synced(3);
      const next = applyWorkspaceSaveAck([advanced], [sent], {
        lockedByOther: [{ id: ID, holder: { holderName: 'Dr. Lee' } }],
      });
      expect(next[0]).toBe(advanced);
    });

    it('revision이 그대로면(요청 이후 변화 없음) 충돌 응답은 정상 적용된다', () => {
      const sent = synced(2);
      const next = applyWorkspaceSaveAck([sent], [sent], { conflicts: [{ id: ID, serverRevision: 5 }] });
      expect(next[0].sync.syncStatus).toBe('conflict');
    });
  });

  describe('자동 PATCH ↔ 워크스페이스 저장이 겹칠 때 — 응답이 어느 순서로 와도 서버와 같은 상태로 수렴', () => {
    // 자동 PATCH와 워크스페이스 저장이 같은 환자에 대해 둘 다 revision 1을 기대하고 나간다. 서버에서는 하나만 성공한다.
    const base = () => localPatient({ serverId: ID, revision: 1, syncStatus: 'dirty' });
    const edited = p => ({ ...p, updatedAt: '2024-01-01T00:00:05.000Z' });
    const patchEcho = revision => ({
      id: ID,
      assignedDoctorUserId: 'doc-1',
      data: { shared: { name: 'Kim' }, modules: {}, activeModules: [] },
      sync: { serverId: ID, revision, syncStatus: 'synced', lastSyncedAt: '2024-01-01T00:00:10.000Z' },
    });
    const patchConflict = currentRevision => [{
      kind: 'conflict', patient: { id: ID }, error: { data: { code: 'CONFLICT', currentRevision } },
    }];

    it('PATCH가 서버에서 먼저 성공(rev 2)했는데 워크스페이스 충돌 응답이 PATCH 성공 응답보다 먼저 도착해도, 최종은 충돌 없는 rev 2', () => {
      const sentByPatch = base();
      let state = applyWorkspaceSaveAck([sentByPatch], [base()], { conflicts: [{ id: ID, serverRevision: 2 }] });
      expect(state[0].sync.syncStatus).toBe('conflict'); // 잠정 표시

      state = mergePushedPatientAck(state, patchEcho(2), sentByPatch);

      expect(state[0].sync).toMatchObject({ revision: 2, syncStatus: 'synced' });
      expect(state[0].sync.conflict).toBeUndefined();
    });

    it('같은 순서에서 그 사이 더 편집했다면 데이터를 보존하고 dirty로 남긴다(충돌만 해소)', () => {
      const sentByPatch = base();
      let state = applyWorkspaceSaveAck([edited(sentByPatch)], [base()], { conflicts: [{ id: ID, serverRevision: 2 }] });

      state = mergePushedPatientAck(state, patchEcho(2), sentByPatch);

      expect(state[0].updatedAt).toBe('2024-01-01T00:00:05.000Z'); // 편집 보존
      expect(state[0].sync).toMatchObject({ revision: 2, syncStatus: 'dirty' });
      expect(state[0].sync.conflict).toBeUndefined();
    });

    it('워크스페이스 저장이 서버에서 먼저 성공(rev 2)했는데 PATCH 충돌 응답이 저장 응답보다 먼저 도착해도, 최종은 충돌 없는 rev 2', () => {
      const sent = base();
      let state = applyPushFailures([sent], patchConflict(2));
      expect(state[0].sync.syncStatus).toBe('conflict'); // 잠정 표시

      state = applyWorkspaceSaveAck(state, [sent], { saved: [{ id: ID, revision: 2, assignedDoctorUserId: 'doc-1' }] });

      expect(state[0].sync).toMatchObject({ revision: 2, syncStatus: 'synced' });
      expect(state[0].sync.conflict).toBeUndefined();
    });

    it('같은 순서에서 PATCH가 담았던 편집이 더 있었다면 dirty로 남아 다음 저장이 rev 2 위에서 재시도한다', () => {
      const sent = base();
      let state = applyPushFailures([edited(sent)], patchConflict(2));

      state = applyWorkspaceSaveAck(state, [sent], { saved: [{ id: ID, revision: 2 }] });

      expect(state[0].sync).toMatchObject({ revision: 2, syncStatus: 'dirty' });
      expect(state[0].sync.conflict).toBeUndefined();
    });

    it('워크스페이스 저장 응답이 먼저 반영된 뒤 늦은 PATCH 충돌 응답이 와도 충돌로 표시하지 않는다', () => {
      const sent = base();
      let state = applyWorkspaceSaveAck([edited(sent)], [sent], { saved: [{ id: ID, revision: 2 }] });
      expect(state[0].sync).toMatchObject({ revision: 2, syncStatus: 'dirty' });

      state = applyPushFailures(state, patchConflict(2));

      expect(state[0].sync).toMatchObject({ revision: 2, syncStatus: 'dirty' });
      expect(state[0].sync.conflict).toBeUndefined();
    });

    it('보고된 서버 revision이 더 크면(그 뒤에 다른 사람이 썼다) PATCH 성공 응답이 와도 진짜 충돌로 남는다', () => {
      const sent = base();
      let state = applyWorkspaceSaveAck([sent], [sent], { conflicts: [{ id: ID, serverRevision: 5 }] });

      state = mergePushedPatientAck(state, patchEcho(3), sent);

      expect(state[0].sync.syncStatus).toBe('conflict');
      expect(state[0].sync.conflict.serverRevision).toBe(5);
    });

    it('저장 응답의 revision이 충돌이 보고한 revision보다 작으면 충돌로 남는다', () => {
      const sent = base();
      let state = applyPushFailures([sent], patchConflict(5));

      state = applyWorkspaceSaveAck(state, [sent], { saved: [{ id: ID, revision: 3 }] });

      expect(state[0].sync.syncStatus).toBe('conflict');
      expect(state[0].sync.revision).toBe(1);
    });

    describe('저장 성공이 저장 충돌이 아닌 충돌을 지우면 안 된다 — 삭제 충돌 등은 사용자가 해결해야 한다', () => {
      // 같은 revision 숫자(2)를 보고하더라도 종류가 다르면 보존돼야 한다.
      const NON_SAVE_CONFLICTS = [
        ['삭제 충돌', { kind: 'delete', code: 'CONFLICT', message: 'Revision mismatch', serverRevision: 2 }],
        ['원격 삭제', { kind: 'remote-delete', code: 'PATIENT_NOT_FOUND', serverRevision: 2 }],
        ['pull 충돌', { kind: 'pull', code: null, serverRevision: 2 }],
        ['락', { kind: 'lock', code: 'LOCK_HELD', serverRevision: 2 }],
        ['신원 충돌', { kind: 'push', code: 'PATIENT_IDENTITY_CONFLICT', serverRevision: 2 }],
      ];
      const conflicted = conflict => localPatient({ serverId: ID, revision: 1, syncStatus: 'conflict', conflict });

      it.each(NON_SAVE_CONFLICTS)('자동 PATCH 성공 응답이 [%s] 상태를 지우지 않는다', (_name, conflict) => {
        const local = conflicted(conflict);
        const next = mergePushedPatientAck([local], patchEcho(2), base());
        expect(next[0]).toBe(local);
        expect(next[0].sync).toMatchObject({ syncStatus: 'conflict', revision: 1 });
        expect(next[0].sync.conflict.kind).toBe(conflict.kind);
      });

      it.each(NON_SAVE_CONFLICTS)('워크스페이스 저장 성공 응답이 [%s] 상태를 지우지 않는다', (_name, conflict) => {
        const local = conflicted(conflict);
        const next = applyWorkspaceSaveAck([local], [base()], { saved: [{ id: ID, revision: 2 }] });
        expect(next[0]).toBe(local);
        expect(next[0].sync.conflict.kind).toBe(conflict.kind);
      });

      it('이미 표시된 삭제 충돌을 늦게 온 PATCH 충돌·워크스페이스 충돌 응답이 다른 충돌로 덮어쓰지 않는다', () => {
        const local = conflicted({ kind: 'delete', code: 'CONFLICT', serverRevision: 2 });
        const byPatch = applyPushFailures([local], patchConflict(3));
        expect(byPatch[0]).toBe(local);
        const byWorkspace = applyWorkspaceSaveAck([local], [base()], { conflicts: [{ id: ID, serverRevision: 3 }] });
        expect(byWorkspace[0].sync.conflict.kind).toBe('delete');
      });

      it('저장 충돌(push + CONFLICT)은 여전히 자동 해제된다 — 범위를 좁혀도 기존 수렴 동작은 유지', () => {
        const local = conflicted({ kind: 'push', code: 'CONFLICT', serverRevision: 2 });
        const next = mergePushedPatientAck([local], patchEcho(2), base());
        expect(next[0].sync).toMatchObject({ revision: 2, syncStatus: 'synced' });
        expect(next[0].sync.conflict).toBeUndefined();
      });
    });

    it('서버 revision을 알 수 없는 일반 PATCH 충돌(동시 수정)과 락 거절은 그대로 충돌로 표시된다', () => {
      const sent = base();
      const noRevision = applyPushFailures([sent], patchConflict(null));
      expect(noRevision[0].sync.syncStatus).toBe('conflict');

      const locked = applyPushFailures([sent], [{
        kind: 'lock', patient: { id: ID }, error: { data: { code: 'LOCK_HELD', holder: { holderName: 'Dr. Lee' } } },
      }]);
      expect(locked[0].sync.conflict).toMatchObject({ kind: 'lock' });
    });
  });

  it('sync.serverId로도 매칭한다(로컬 id와 서버 id가 다른 환자)', () => {
    const SERVER_ID = '22222222-2222-2222-2222-222222222222';
    const sent = localPatient({ serverId: SERVER_ID, revision: 1, syncStatus: 'synced' });
    const next = applyWorkspaceSaveAck([sent], [sent], { saved: [{ id: SERVER_ID, revision: 2 }] });
    expect(next[0].id).toBe(ID);
    expect(next[0].sync.revision).toBe(2);
  });
});

describe('computeCommittedFlushOutcomes', () => {
  it('reads the already-committed syncStatus for a synced pair rather than re-comparing', () => {
    const pushed = makeLocalPatient({ id: 'p1' });
    // Committed state is a *different* object (server ACK replaced it) — must not be treated
    // as "changed" just because of that. mergePushedPatientAck already decided 'synced'.
    const committed = { ...pushed, updatedAt: 'server-set', sync: { syncStatus: 'synced', revision: 2 } };

    const outcomes = computeCommittedFlushOutcomes([committed], { synced: [{ patient: pushed }], failed: [] });

    expect(outcomes.get('p1')).toBe('synced');
  });

  it('maps a committed dirty status (edited during push) to still-dirty', () => {
    const pushed = makeLocalPatient({ id: 'p1' });
    const committed = { ...pushed, sync: { syncStatus: 'dirty', revision: 2 } };

    const outcomes = computeCommittedFlushOutcomes([committed], { synced: [{ patient: pushed }], failed: [] });

    expect(outcomes.get('p1')).toBe('still-dirty');
  });

  it('maps a committed conflict status to conflict', () => {
    const pushed = makeLocalPatient({ id: 'p1' });
    const committed = { ...pushed, sync: { syncStatus: 'conflict', revision: 2 } };

    const outcomes = computeCommittedFlushOutcomes([committed], { synced: [{ patient: pushed }], failed: [] });

    expect(outcomes.get('p1')).toBe('conflict');
  });

  it('falls back to error when the committed patient cannot be found (e.g. deleted mid-flight)', () => {
    const pushed = makeLocalPatient({ id: 'gone' });

    const outcomes = computeCommittedFlushOutcomes([], { synced: [{ patient: pushed }], failed: [] });

    expect(outcomes.get('gone')).toBe('error');
  });

  it('maps failed entries by kind: conflict/permission/lock/offline/other', () => {
    const outcomes = computeCommittedFlushOutcomes([], {
      synced: [],
      failed: [
        { patient: { id: 'a' }, kind: 'conflict' },
        { patient: { id: 'b' }, kind: 'permission' },
        { patient: { id: 'c' }, kind: 'lock' },
        { patient: { id: 'd' }, kind: 'offline' },
        { patient: { id: 'e' }, kind: 'error' },
      ],
    });

    expect(outcomes.get('a')).toBe('conflict');
    expect(outcomes.get('b')).toBe('permission');
    expect(outcomes.get('c')).toBe('lock-lost');
    expect(outcomes.get('d')).toBe('offline');
    expect(outcomes.get('e')).toBe('error');
  });
});
