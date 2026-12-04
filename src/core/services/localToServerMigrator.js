// @ts-nocheck
import { loadAutoSave, loadSavedItems } from '../utils/storage';
import { isRedactedPatientRecord } from './patientRecords';
import { pushPatient } from './patientServerRepository';
import { getMigrationBridge, getStoreBridge } from '../../platform/bridge';
import {
  fetchServerPresets,
  createServerPreset,
  normalizePresetRecord,
  buildPresetIdentity,
} from './presetRepository';

// ---------------------------------------------------------------------------
// Error types — the renderer/UI distinguishes user-canceled vs permission-denied
// vs read-failed so it can show appropriate messaging.
// ---------------------------------------------------------------------------
export class MigrationCanceledError extends Error {
  constructor(message = 'Migration canceled by user') {
    super(message);
    this.name = 'MigrationCanceledError';
  }
}

export class MigrationDeniedError extends Error {
  constructor(reason) {
    super(`Migration denied: ${reason}`);
    this.name = 'MigrationDeniedError';
    this.reason = reason;
  }
}

export class MigrationReadError extends Error {
  constructor(detail) {
    super(`Failed to read local migration data: ${detail}`);
    this.name = 'MigrationReadError';
    this.detail = detail;
  }
}

// 이관 리더 형식(Phase 3 구간 B 10절 — P3-26a). 인트라넷 셸의 읽기 통로가 이보다 낮거나 형식을 밝히지 않으면(옛 셸) 이관을
// 시작하지 않는다 — 셸의 확인 창 · 읽기 · 서버 전송이 모두 일어나지 않는다. 버전 번호는 비교하지 않는다.
export const MIGRATION_READER_FORMAT = 2;

export class MigrationShellOutdatedError extends Error {
  constructor(format) {
    super(`Migration reader format too old: ${format ?? 'none'}`);
    this.name = 'MigrationShellOutdatedError';
    this.format = format ?? null;
  }
}

// 셸이 로컬 저장소를 온전하게 읽지 못해 전체를 막았다(일부만 보내지 않는다).
// reason: 'store_locked' | 'store_migrating' | 'store_unresolved', items: 확인이 필요한 항목(kind·id·reason)
export class MigrationBlockedError extends Error {
  constructor(reason, items, lockedReason) {
    super(`Local store blocked migration: ${reason}`);
    this.name = 'MigrationBlockedError';
    this.reason = reason || 'store_unresolved';
    this.items = Array.isArray(items) ? items : [];
    this.lockedReason = lockedReason ?? null;
  }
}

// ---------------------------------------------------------------------------
// Merge helpers
// Priority (later overrides earlier): savedItems → indexedPatients → autoSave
// "Closer to the current local working state wins."
// ---------------------------------------------------------------------------
function pushIntoMap(byId, list) {
  for (const p of list ?? []) {
    if (p && !isRedactedPatientRecord(p) && p.id) {
      byId.set(p.id, p);
    }
  }
}

export function mergePatientsFromSnapshot(snapshot) {
  const byId = new Map();
  // savedItems: workspace snapshots — lowest priority
  for (const item of snapshot?.savedItems ?? []) {
    pushIntoMap(byId, item?.patients ?? []);
  }
  // indexedPatients: per-patient files listed in index.json — middle priority
  pushIntoMap(byId, snapshot?.indexedPatients);
  // autoSave: current session — highest priority, overrides earlier sources
  pushIntoMap(byId, snapshot?.autoSave?.patients ?? []);
  return Array.from(byId.values());
}

// ---------------------------------------------------------------------------
// Collection — gather all unique local patients and presets.
// Intranet build: when the shell's loadLocalMigrationData IPC exists (getMigrationBridge), use it
// exclusively. No silent fallback — denied/error/blocked must surface. 옛 셸(리더 형식 < 2)이면 부르지 않는다.
// Standalone with the store channel (P3-24a 이후 셸): store-migration-snapshot — 이관 리더와 같은 엄격 읽기로 전체 또는 blocked.
// Legacy standalone / browser: fall back to storage utilities (which themselves prefer
// fs-* IPCs and otherwise read localStorage).
// ---------------------------------------------------------------------------

// PRIVATE — only runMigration() should call this directly.
// Calling collectLocalPatients() and collectLocalPresets() separately would
// invoke the IPC (and show the native confirm dialog) twice.
function throwIfBlocked(snapshot) {
  if (snapshot?.blocked) throw new MigrationBlockedError(snapshot.reason, snapshot.items, snapshot.lockedReason);
}

// 반환: { source: 'intranet' | 'standalone', snapshot } 또는 null(옛 독립형·브라우저 — 저장소 유틸로 모은다)
async function collectLocalSnapshot() {
  const migration = getMigrationBridge();
  if (migration) {
    if (!(typeof migration.readerFormat === 'number' && migration.readerFormat >= MIGRATION_READER_FORMAT)) {
      throw new MigrationShellOutdatedError(migration.readerFormat);
    }
    const snapshot = await migration.loadLocalMigrationData();
    if (snapshot?.denied) {
      if (snapshot.reason === 'user_canceled') throw new MigrationCanceledError();
      throw new MigrationDeniedError(snapshot.reason || 'denied');
    }
    if (snapshot?.error) throw new MigrationReadError(snapshot.error);
    throwIfBlocked(snapshot);
    return { source: 'intranet', snapshot: snapshot ?? {} };
  }

  const store = getStoreBridge();
  if (store) {
    let snapshot;
    try {
      snapshot = await store.migrationSnapshot();
    } catch (err) {
      throw new MigrationReadError(err?.message ?? String(err));
    }
    throwIfBlocked(snapshot);
    return { source: 'standalone', snapshot: snapshot ?? {} };
  }
  return null;
}

async function collectFromStorage() {
  const byId = new Map();
  const savedItems = await loadSavedItems();
  for (const item of savedItems) {
    pushIntoMap(byId, item?.patients ?? []);
  }
  const autoSave = await loadAutoSave();
  pushIntoMap(byId, autoSave?.patients ?? []);
  return Array.from(byId.values());
}

export async function collectLocalPatients() {
  const collected = await collectLocalSnapshot();
  if (collected === null) return collectFromStorage(); // 옛 독립형·브라우저
  return mergePatientsFromSnapshot(collected.snapshot);
}

// ---------------------------------------------------------------------------
// Push — send local-only patients to the server via POST + Idempotency-Key.
// Patients that already have a serverId were previously synced and are
// returned in `alreadySynced` without re-posting.
// Returns { migrated, failed, alreadySynced }
// ---------------------------------------------------------------------------
// Stamp the current session user's name into data.shared.doctorName so the
// server's resolveAssignedDoctor can match the patient to the logged-in doctor.
// Standalone patients carry whatever name was typed locally; if that name doesn't
// exactly match any server account the server leaves assigned_doctor_user_id null,
// which makes the patient invisible under scope=mine.
function stampDoctorName(patient, session) {
  const doctorName = session?.user?.name;
  if (!doctorName) return patient;
  return {
    ...patient,
    data: {
      ...patient.data,
      shared: {
        ...(patient.data?.shared ?? {}),
        doctorName,
      },
    },
  };
}

export async function migrateToServer(patients, { session, settings } = {}) {
  const toMigrate   = [];
  const alreadySynced = [];

  for (const p of patients) {
    if (p.sync?.serverId) {
      alreadySynced.push(p);
    } else {
      toMigrate.push(p);
    }
  }

  const results = await Promise.allSettled(
    toMigrate.map(p => pushPatient(stampDoctorName(p, session), { session, settings }))
  );

  const migrated = [];
  const failed   = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      migrated.push(r.value);
    } else {
      failed.push({ patient: toMigrate[i], error: r.reason });
    }
  });

  return { migrated, failed, alreadySynced };
}

// ---------------------------------------------------------------------------
// Preset migration — send local custom presets to the server.
// fetchServerPresets failure is absorbed into the result (does not propagate)
// so a preset-fetch error never hides patient migration results.
// ---------------------------------------------------------------------------
// shouldProceed(선택): 기존 프리셋 조회가 끝난 뒤 올리기 직전에 확인 — false면 취소로 끝낸다(계정 전환 수정 AS-4).
export async function migratePresetsToServer(presets, { session, shouldProceed } = {}) {
  if (!presets || presets.length === 0) {
    return { migrated: 0, skipped: 0, failed: [] };
  }

  let existing;
  try {
    existing = await fetchServerPresets(session);
  } catch (err) {
    return {
      migrated: 0,
      skipped: 0,
      failed: presets.map(p => ({ preset: p, error: err })),
    };
  }

  const seenIdentities = new Set(existing.map(buildPresetIdentity));

  // Deduplicate within the local batch before uploading.
  const toUpload = [];
  for (const raw of presets) {
    const normalized = normalizePresetRecord(raw);
    const identity = buildPresetIdentity(normalized);
    if (seenIdentities.has(identity)) continue;
    seenIdentities.add(identity);
    toUpload.push(normalized);
  }

  const skipped = presets.length - toUpload.length;

  if (shouldProceed && !shouldProceed()) throw new MigrationCanceledError();
  const results = await Promise.allSettled(
    toUpload.map(p => createServerPreset(p, session))
  );

  let migrated = 0;
  const failed = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') migrated++;
    else failed.push({ preset: toUpload[i], error: r.reason });
  });

  return { migrated, skipped, failed };
}

// ---------------------------------------------------------------------------
// Main entry — collect from local sources then push to server.
// Uses collectLocalSnapshot() once so the native confirm dialog appears only
// once even though patients and presets are both migrated.
// May throw MigrationCanceledError / MigrationDeniedError / MigrationReadError /
// MigrationShellOutdatedError / MigrationBlockedError during the collect phase — caller decides how to surface each.
// 모은 환자·프리셋이 모두 0이면 서버를 부르지 않고 { empty: true }로 끝낸다("이관할 데이터가 없습니다" — "완료"와 구분).
// ---------------------------------------------------------------------------
// shouldProceed(선택): 수집(확인창 포함)이 끝난 뒤 서버로 보내기 직전에 확인한다 — false면 취소로 끝낸다(계정 전환 수정 AS-4:
// 확인창을 기다리는 사이 화면이 내려가면 이전 화면의 이관을 보내지 않는다).
export async function runMigration({ session, settings, shouldProceed } = {}) {
  const collected = await collectLocalSnapshot();

  let patients, presets;
  if (collected === null) {
    // 옛 독립형·브라우저: storage fallback, no presets to migrate
    patients = await collectFromStorage();
    presets = [];
  } else {
    patients = mergePatientsFromSnapshot(collected.snapshot);
    // 독립형 길은 예전처럼 프리셋을 보내지 않는다(프리셋은 프리셋 구역에서 따로 가져온다)
    presets = collected.source === 'intranet' && Array.isArray(collected.snapshot.customPresets) ? collected.snapshot.customPresets : [];
  }

  if (shouldProceed && !shouldProceed()) throw new MigrationCanceledError();
  if (patients.length === 0 && presets.length === 0) {
    return { migrated: [], failed: [], alreadySynced: [], presetResult: null, empty: true };
  }

  const [patientResult, presetResult] = await Promise.all([
    migrateToServer(patients, { session, settings }),
    migratePresetsToServer(presets, { session, shouldProceed }),
  ]);

  return { ...patientResult, presetResult };
}
