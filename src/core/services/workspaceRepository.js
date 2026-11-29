// @ts-nocheck
import {
  clearAutoSave,
  deleteSavedItem,
  hasDuplicateName,
  loadAutoSave,
  loadSavedItems,
  loadSettings,
  loadSettingsAsync,
  migrateToFileStorage,
  saveAutoSave,
  savePatientsData,
  saveSettings,
} from '../utils/storage';
import {
  clearRemoteAutoSave,
  deleteRemoteWorkspace,
  loadRemoteWorkspaces,
  saveRemoteWorkspace,
} from './intranetWorkspaceRepository';
import {
  markFallbackIntegrationStatus,
  markLocalIntegrationStatus,
  markRemoteIntegrationStatus,
} from './integrationStatus';
import { ensurePatientRecords } from './patientRecords';
import { isIntranetWorkspaceMode } from '../utils/workspaceAutosavePolicy';

import { isIntranetContext } from '../../platform/dataMode';
import { isLocalDataStale, isLocalDataStaleError } from '../storage/localDataGate';
import { markLocalWorkspaceItems as markLocalItems } from './localWorkspaceItems';
// This repository keeps the current local/Electron implementation,
// while giving us a single seam to replace with intranet APIs later.
function shouldUseRemoteRepository({ session, settings } = {}) {
  return isIntranetContext({ session, settings });
}

// Errors that indicate "endpoint not implemented yet" — safe to fall back to local.
// Auth failures (401/403), server errors (500/502), and contract violations are
// intentionally excluded so they surface to the user rather than silently degrading.
function isFallbackEligibleError(error) {
  return !error?.status || error.status === 404 || error.status === 405 || error.status === 501;
}

// 서버 실패 뒤의 로컬 폴백이 낡은 탭이라 거부되면(폴백 전 검사 뒤 잠금을 기다리는 사이 세대가 바뀐 경우 포함) 원래 서버 오류를
// 그대로 던진다(게이트 D 규칙 8).
async function fallbackOrRemoteError(remoteError, runLocal) {
  try {
    return await runLocal();
  } catch (error) {
    if (remoteError && isLocalDataStaleError(error)) throw remoteError;
    throw error;
  }
}

function shouldFallbackToLocal(error, options = {}) {
  // In remote mode: require both explicit server permission AND an eligible error type.
  // localFallbackAllowed=true with a 401/500 still surfaces the error — preventing
  // auth failures and contract violations from being silently hidden in local storage.
  if (shouldUseRemoteRepository(options)) {
    return options?.serverConfig?.localFallbackAllowed === true
      && isFallbackEligibleError(error);
  }
  return isFallbackEligibleError(error);
}

export async function loadSavedWorkspaces(options = {}) {
  if (shouldUseRemoteRepository(options)) {
    try {
      const items = await loadRemoteWorkspaces(options);
      markRemoteIntegrationStatus({ ...options, source: 'workspace-load' });
      return items;
    } catch (error) {
      markFallbackIntegrationStatus(error, { ...options, source: 'workspace-load' });
      if (!shouldFallbackToLocal(error, options)) throw error;
      console.warn('[workspaceRepository] Falling back to local workspace storage:', error.message);
    }
  } else {
    markLocalIntegrationStatus({ ...options, source: 'workspace-load' });
  }

  // storage.loadSavedItems가 이미 형식 마이그레이션을 했다 — 여기서는 레코드 메타만(P-8, P2-20).
  const items = await loadSavedItems();
  return markLocalItems(items.map(item => ({
    ...item,
    patients: ensurePatientRecords(item.patients || [], options),
  })));
}

export async function saveWorkspaceSnapshot({ id, name, patients, savedItems, ...options }) {
  let remoteError = null;
  if (shouldUseRemoteRepository(options)) {
    try {
      const result = await saveRemoteWorkspace({ id, name, patients, ...options });
      markRemoteIntegrationStatus({ ...options, source: 'workspace-save' });
      return result;
    } catch (error) {
      markFallbackIntegrationStatus(error, { ...options, source: 'workspace-save' });
      if (!shouldFallbackToLocal(error, options) || isLocalDataStale()) throw error; // 낡은 탭은 폴백하지 않는다(게이트 D)
      remoteError = error;
      console.warn('[workspaceRepository] Falling back to local workspace save:', error.message);
    }
  } else {
    markLocalIntegrationStatus({ ...options, source: 'workspace-save' });
  }

  // 로컬 저장은 환자별 서버 결과가 없다(ack: null).
  const items = await fallbackOrRemoteError(remoteError, () => savePatientsData(name, patients, savedItems));
  return { items: markLocalItems(items), ack: null };
}

export async function deleteWorkspaceSnapshot({ id, savedItems, ...options }) {
  let remoteError = null;
  if (shouldUseRemoteRepository(options)) {
    try {
      const items = await deleteRemoteWorkspace({ id, ...options });
      markRemoteIntegrationStatus({ ...options, source: 'workspace-delete' });
      return items;
    } catch (error) {
      markFallbackIntegrationStatus(error, { ...options, source: 'workspace-delete' });
      if (!shouldFallbackToLocal(error, options) || isLocalDataStale()) throw error;
      remoteError = error;
      console.warn('[workspaceRepository] Falling back to local workspace delete:', error.message);
    }
  } else {
    markLocalIntegrationStatus({ ...options, source: 'workspace-delete' });
  }

  return markLocalItems(await fallbackOrRemoteError(remoteError, () => deleteSavedItem(id, savedItems)));
}

export function hasDuplicateWorkspaceName(name, savedItems) {
  return hasDuplicateName(name, savedItems);
}

// 인트라넷 문맥이면 자동저장을 쓰지 않는다(null). 원격 자동저장 분기는 위 판정과 같은 술어(isIntranetContext)라 도달할 수
// 없어서 지웠다(P2-20, 동작 불변 — 계획 flagged 목록 3 "기록용").
export async function loadAutoSavedWorkspace(options = {}) {
  if (isIntranetWorkspaceMode(options)) return null;
  markLocalIntegrationStatus({ ...options, source: 'autosave-load' });

  // storage.loadAutoSave가 이미 형식 마이그레이션을 했다 — 여기서는 레코드 메타만(P-8, P2-20).
  const saved = await loadAutoSave();
  if (!saved?.patients) return saved;
  return {
    ...saved,
    patients: ensurePatientRecords(saved.patients, options),
  };
}

export async function saveAutoSavedWorkspace({ patients, ...options }) {
  if (isIntranetWorkspaceMode(options)) return null;
  markLocalIntegrationStatus({ ...options, source: 'autosave-save' });

  return saveAutoSave(patients);
}

export async function clearAutoSavedWorkspace(options = {}) {
  if (shouldUseRemoteRepository(options)) {
    try {
      const result = await clearRemoteAutoSave(options);
      markRemoteIntegrationStatus({ ...options, source: 'autosave-clear' });
      return result;
    } catch (error) {
      markFallbackIntegrationStatus(error, { ...options, source: 'autosave-clear' });
      if (!shouldFallbackToLocal(error, options)) throw error;
      console.warn('[workspaceRepository] Falling back to local autosave clear:', error.message);
    }
  } else {
    markLocalIntegrationStatus({ ...options, source: 'autosave-clear' });
  }

  return clearAutoSave();
}

export function loadAppSettings(defaults) {
  return loadSettings(defaults);
}

export async function loadAppSettingsAsync(defaults) {
  return loadSettingsAsync(defaults);
}

export async function saveAppSettings(settings) {
  return saveSettings(settings);
}

export async function migrateWorkspaceStorage() {
  return migrateToFileStorage();
}
