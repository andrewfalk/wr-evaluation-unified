// 통합 스토리지 (웹: localStorage / Electron: 파일 시스템)
import { migratePatients } from './data';
import { isIntranetContext } from '../../platform/dataMode';
import { getFsBridge, getStoreBridge } from '../../platform/bridge';
import { STORAGE_KEYS } from '../storage/keys';
import { readStoredSettings, writeStoredSettings } from '../storage/settingsStore';
import { removeBrokenManagedItem, removeManagedItem, removeManagedItemQuietly, runLocalDataWrite, setManagedItem } from '../storage/localDataGate';
import { readValidAutoSave, readValidSavedItems, withEpochTag } from '../storage/localDataEpoch';
import { keepLocalAiKeys } from '../services/aiKeys';

const SAVED_ITEMS_KEY = STORAGE_KEYS.savedItems;
const AUTO_SAVE_KEY = STORAGE_KEYS.autoSave;
const SETTINGS_KEY = STORAGE_KEYS.settings;
const DEVICE_ID_KEY = STORAGE_KEYS.deviceId;

function safeSetItem(key, value) {
  try {
    setManagedItem(key, value);
  } catch (e) {
    if (e.name === 'QuotaExceededError') {
      throw new Error('저장 공간이 부족합니다. 기존 저장 데이터를 삭제해주세요.');
    }
    throw e;
  }
}

// ======================================================
// 저장 목록 (savedItems)
// ======================================================

export const loadSavedItems = async () => {
  const fs = getFsBridge();
  if (fs) {
    const items = await fs.fsLoadItems();
    return (items || []).map(item => ({
      ...item,
      patients: item.patients ? migratePatients(item.patients) : []
    }));
  }
  // 웹: localStorage
  const s = localStorage.getItem(SAVED_ITEMS_KEY);
  if (s) {
    try {
      const items = readValidSavedItems(JSON.parse(s)); // 다른 세대의 항목은 빼고 태그를 뗀다(게이트 D)
      return items.map(item => ({
        ...item,
        patients: item.patients ? migratePatients(item.patients) : []
      }));
    }
    catch { await removeBrokenManagedItem(SAVED_ITEMS_KEY, s); }
  }
  return [];
};

export const hasDuplicateName = (saveName, savedItems) => {
  return savedItems.some(x => x.name === saveName);
};

export const savePatientsData = async (saveName, patients, savedItems) => {
  const item = {
    id: crypto.randomUUID(),
    name: saveName,
    count: patients.length,
    savedAt: new Date().toISOString(),
    patients
  };
  const existingIndex = savedItems.findIndex(x => x.name === saveName);
  let items;
  if (existingIndex >= 0) {
    items = [...savedItems];
    items[existingIndex] = item;
  } else {
    items = [...savedItems, item];
  }

  const fs = getFsBridge();
  const store = fs ? getStoreBridge() : null;
  if (store) {
    // 저장소 상태 채널이 있는 독립형 셸(P3-24a): 셸의 한 연산 — 새 항목 저장 → 되읽어 확인 → 전체 환자 → 옛 id·자동저장.
    // 거부 판정은 셸이 맨 앞에서 한 번 하고(STORE_BLOCKED), 중간에 끊겨도 옛 항목이 남는다(구간 B 계획 5절)
    const replacesId = existingIndex >= 0 && savedItems[existingIndex].id !== item.id ? savedItems[existingIndex].id : null;
    await store.saveNamed({ item, patients, replacesId });
  } else if (fs) {
    if (existingIndex >= 0 && savedItems[existingIndex].id !== item.id) {
      await fs.fsDeleteItem(savedItems[existingIndex].id);
    }
    await fs.fsSaveItem(item);
    await fs.fsSaveAllPatients(patients);
    await fs.fsClearAutoSave();
  } else {
    await runLocalDataWrite(() => { // 짧은 공유 잠금 안에서 — 낡은 탭이면 거부(게이트 D)
      safeSetItem(SAVED_ITEMS_KEY, JSON.stringify(items.map((x) => withEpochTag(x)))); // 저장본에만 세대 태그
      removeManagedItem(AUTO_SAVE_KEY);
    });
  }
  return items;
};

export const deleteSavedItem = async (id, savedItems) => {
  const items = savedItems.filter(x => x.id !== id);
  const fs = getFsBridge();
  if (fs) {
    await fs.fsDeleteItem(id);
  } else {
    await runLocalDataWrite(() => safeSetItem(SAVED_ITEMS_KEY, JSON.stringify(items.map((x) => withEpochTag(x)))));
  }
  return items;
};

// ======================================================
// 자동저장
// ======================================================

export const saveAutoSave = async (patients) => {
  const data = { savedAt: new Date().toISOString(), patients };
  const fs = getFsBridge();
  if (fs) {
    await fs.fsSaveAutoSave(data);
  } else {
    await runLocalDataWrite(() => safeSetItem(AUTO_SAVE_KEY, JSON.stringify(withEpochTag(data))));
  }
};

export const loadAutoSave = async () => {
  const fs = getFsBridge();
  if (fs) {
    const data = await fs.fsLoadAutoSave();
    if (data?.patients) data.patients = migratePatients(data.patients);
    return data;
  }
  // 웹: localStorage
  const saved = localStorage.getItem(AUTO_SAVE_KEY);
  if (saved) {
    try {
      const data = readValidAutoSave(JSON.parse(saved)); // 다른 세대면 null, 태그를 뗀다(게이트 D)
      if (data?.patients) data.patients = migratePatients(data.patients);
      return data;
    }
    catch { await removeBrokenManagedItem(AUTO_SAVE_KEY, saved); }
  }
  return null;
};

export const clearAutoSave = async () => {
  const fs = getFsBridge();
  if (fs) {
    await fs.fsClearAutoSave();
  } else {
    await removeManagedItemQuietly(AUTO_SAVE_KEY); // 낡은 탭이면 조용히 건너뛴다(게이트 D 규칙 8 — 다른 탭의 새 자동저장을 지우지 않는다)
  }
};

// ======================================================
// 설정
// ======================================================

export const loadSettings = (defaults) => {
  // 동기 함수 유지 (초기 렌더링에서 사용)
  // Electron에서도 첫 로드는 localStorage 폴백 후, 비동기로 갱신
  // 읽기는 settingsStore 한 곳(P2-18) — 없거나 깨졌으면 기본값.
  const saved = readStoredSettings();
  if (saved) {
    const merged = { ...defaults, ...saved };
    if (isIntranetContext({ settings: defaults })) {
      return { ...merged, integrationMode: 'intranet' };
    }
    return merged;
  }
  return { ...defaults };
};

export const loadSettingsAsync = async (defaults) => {
  const fs = getFsBridge();
  if (fs) {
    const settings = await fs.fsLoadSettings();
    if (settings) return { ...defaults, ...settings };
  }
  return loadSettings(defaults);
};

export const saveSettings = async (settings) => {
  const fs = getFsBridge();
  if (fs) {
    await fs.fsSaveSettings(settings);
  }
  // 항상 localStorage에도 저장 (동기 loadSettings 폴백용) — settingsStore 한 곳(P2-18). 정리 전의 옛 AI 키 칸은 지우지 않는다(P3-25b)
  await runLocalDataWrite(() => writeStoredSettings(keepLocalAiKeys(settings)));
};

// ======================================================
// localStorage → 파일 마이그레이션 (Electron 전용)
// ======================================================

export const migrateToFileStorage = async () => {
  const fs = getFsBridge();
  if (!fs) return;

  const savedItemsRaw = localStorage.getItem(SAVED_ITEMS_KEY);
  const autoSaveRaw = localStorage.getItem(AUTO_SAVE_KEY);
  const settingsRaw = localStorage.getItem(SETTINGS_KEY);

  let savedItems = null;
  let autoSave = null;
  let settings = null;

  try { savedItems = savedItemsRaw ? JSON.parse(savedItemsRaw) : null; } catch { /* ignore */ }
  try { autoSave = autoSaveRaw ? JSON.parse(autoSaveRaw) : null; } catch { /* ignore */ }
  try { settings = settingsRaw ? JSON.parse(settingsRaw) : null; } catch { /* ignore */ }

  // 마이그레이션할 데이터가 없으면 스킵
  if (!savedItems && !autoSave && !settings) return;

  const result = await fs.fsMigrate({ savedItems, autoSave, settings });
  if (result?.migrated) {
    // 마이그레이션 성공 시 localStorage 정리 (설정은 폴백용으로 유지)
    localStorage.removeItem(SAVED_ITEMS_KEY);
    localStorage.removeItem(AUTO_SAVE_KEY);
  }
};

// ======================================================
// 디바이스 ID
// ======================================================

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Per-install stable identifier used for autosave isolation and device registration.
// Uses globalThis.localStorage so it can be mocked in unit tests (Node.js has no localStorage).
export function getDeviceId() {
  const storage = globalThis.localStorage;
  if (!storage) return crypto.randomUUID(); // SSR / non-browser fallback
  try {
    const existing = storage.getItem(DEVICE_ID_KEY);
    if (existing && UUID_RE.test(existing)) return existing;
    const id = crypto.randomUUID();
    storage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}
