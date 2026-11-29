// @ts-nocheck
import { z } from 'zod';
import { ServerPresetSchema } from '@wr/contracts/preset';
import { requestEnvelope, requestJson } from '../api/client';
import { hasIntranetSession } from '../../platform/dataMode';
import { getFsBridge } from '../../platform/bridge';
import { STORAGE_KEYS } from '../storage/keys';
import { removeBrokenManagedItem, removeManagedItem, runLocalDataWrite, setManagedItem } from '../storage/localDataGate';

const CUSTOM_PRESETS_KEY = STORAGE_KEYS.customPresets;

export const DEFAULT_CATEGORY = '미분류';

// ---------------------------------------------------------------------------
// Identity helpers
// ---------------------------------------------------------------------------

export function normalizePresetIdentityPart(value) {
  return String(value || '').trim();
}

export function buildPresetIdentity(preset = {}) {
  return [
    preset.jobName,
    preset.category,
    preset.description,
  ]
    .map(normalizePresetIdentityPart)
    .join('|||');
}

export function isSamePresetIdentity(left, right) {
  return buildPresetIdentity(left) === buildPresetIdentity(right);
}

export function getPresetCategory(preset) {
  const safePreset = preset || {};
  if (Object.prototype.hasOwnProperty.call(safePreset, '_customCategory')) {
    return safePreset._customCategory ?? '';
  }
  return safePreset.category ?? DEFAULT_CATEGORY;
}

export function getPresetDescription(preset) {
  const safePreset = preset || {};
  if (Object.prototype.hasOwnProperty.call(safePreset, '_customDescription')) {
    return safePreset._customDescription ?? '';
  }
  return safePreset.description ?? '';
}

export function normalizePresetRecord(preset = {}) {
  return {
    ...preset,
    jobName: normalizePresetIdentityPart(preset.jobName),
    category: normalizePresetIdentityPart(preset.category) || DEFAULT_CATEGORY,
    description: normalizePresetIdentityPart(preset.description),
    modules: { ...(preset.modules || {}) },
  };
}

// ---------------------------------------------------------------------------
// Ownership / source helpers
// ---------------------------------------------------------------------------

export function getPresetOwnerName(preset) {
  return preset?._customOwnerName ?? preset?.ownerName ?? null;
}

export function getPresetVisibility(preset) {
  return preset?._customVisibility ?? preset?.visibility ?? null;
}

// Whether the current session may edit/delete this preset (server enforces the
// same rule). Intranet: only the owner; an unknown owner is never "mine".
// Local mode is single-user, so a missing owner is treated as own.
export function isOwnPreset(preset, session) {
  if (preset?.source === 'builtin' && !preset?._customId) return false;
  const ownerId = preset?.ownerUserId ?? preset?._customOwnerUserId ?? null;
  if (hasIntranetSession(session)) {
    return !!ownerId && ownerId === session?.user?.id;
  }
  return ownerId == null || ownerId === session?.user?.id;
}

// 'builtin' | 'own' | 'shared' — single source of truth for list badges.
export function getPresetSourceKind(preset, session) {
  const isCustom = preset?.source === 'custom' || preset?._customId;
  if (!isCustom) return 'builtin';
  return isOwnPreset(preset, session) ? 'own' : 'shared';
}

// ---------------------------------------------------------------------------
// Local storage helpers
// ---------------------------------------------------------------------------

function loadCustomPresetsFromLocalStorage() {
  const raw = localStorage.getItem(CUSTOM_PRESETS_KEY);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    void removeBrokenManagedItem(CUSTOM_PRESETS_KEY, raw);
    return [];
  }
}

function safeSetItem(key, value) {
  try {
    setManagedItem(key, value);
  } catch (e) {
    if (e.name === 'QuotaExceededError') {
      throw new Error('저장 공간이 부족합니다. 기존 데이터를 정리해주세요.');
    }
    throw e;
  }
}

export function normalizeBuiltinPreset(raw) {
  return {
    id: `builtin-${raw.id}`,
    jobName: raw.jobName,
    category: raw.category,
    description: raw.description || '',
    source: 'builtin',
    createdAt: null,
    updatedAt: null,
    modules: {
      knee: {
        weight: raw.weight,
        squatting: raw.squatting,
        stairs: false,
        kneeTwist: false,
        startStop: false,
        tightSpace: false,
        kneeContact: false,
        jumpDown: false,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Server API helpers (intranet mode only)
// ---------------------------------------------------------------------------

function isIntranetSession(session) {
  return hasIntranetSession(session);
}

function buildIdempotencyKey(preset) {
  const identity = buildPresetIdentity(preset);
  // base64url-encode the identity string for safe use as an HTTP header value
  try {
    return btoa(unescape(encodeURIComponent(identity)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  } catch {
    return btoa(identity).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  }
}

export async function fetchServerPresets(session) {
  const data = await requestJson('/api/presets', {
    session,
    baseUrl: session?.apiBaseUrl,
  });
  // Validate response shape against the shared contract — filters out any
  // malformed entries instead of crashing on unexpected server output.
  const parsed = z.array(ServerPresetSchema).safeParse(data.presets);
  return parsed.success ? parsed.data : (data.presets || []);
}

export async function createServerPreset(preset, session) {
  const data = await requestJson('/api/presets', {
    method: 'POST',
    session,
    baseUrl: session?.apiBaseUrl,
    body: {
      jobName:     preset.jobName,
      category:    preset.category || DEFAULT_CATEGORY,
      description: preset.description || '',
      visibility:  preset.visibility || 'private',
      modules:     preset.modules || {},
    },
    headers: { 'Idempotency-Key': buildIdempotencyKey(preset) },
  });
  return data.preset;
}

async function updateServerPreset(id, revision, changes, session) {
  const data = await requestJson(`/api/presets/${id}`, {
    method: 'PATCH',
    session,
    baseUrl: session?.apiBaseUrl,
    body: changes,
    headers: { 'If-Match': String(revision) },
  });
  return data.preset;
}

async function deleteServerPreset(id, revision, session) {
  if (revision == null || !Number.isInteger(revision) || revision < 1) {
    throw new Error('preset revision required for server delete');
  }
  return requestJson(`/api/presets/${id}?revision=${revision}`, {
    method: 'DELETE',
    session,
    baseUrl: session?.apiBaseUrl,
  });
}

// Upsert for server mode: if preset has a server revision → PATCH, else → POST
async function saveServerCustomPreset(preset, options, session) {
  const normalized = normalizePresetRecord(preset);
  const hasServerId = normalized.id && !String(normalized.id).startsWith('builtin-');
  if (hasServerId && normalized.revision) {
    return updateServerPreset(normalized.id, normalized.revision, {
      jobName:        normalized.jobName,
      category:       normalized.category,
      description:    normalized.description,
      visibility:     normalized.visibility,
      modules:        normalized.modules,
      replaceModules: !!options.replaceModules,
    }, session);
  }
  return createServerPreset(normalized, session);
}

// ---------------------------------------------------------------------------
// Local storage CRUD (existing implementation)
// ---------------------------------------------------------------------------

async function loadCustomPresetsLocal() {
  const fs = getFsBridge();
  if (fs?.fsLoadCustomPresets) {
    const presets = await fs.fsLoadCustomPresets();
    if (Array.isArray(presets) && presets.length > 0) {
      return presets;
    }

    const legacyPresets = loadCustomPresetsFromLocalStorage();
    if (legacyPresets.length > 0) {
      if (fs.fsSaveCustomPresets) {
        await fs.fsSaveCustomPresets(legacyPresets);
      }
      removeManagedItem(CUSTOM_PRESETS_KEY);
      return legacyPresets;
    }

    return Array.isArray(presets) ? presets : [];
  }

  return loadCustomPresetsFromLocalStorage();
}

// 로컬 프리셋 읽기·고치기·쓰기(update(list) → [다음 목록, 돌려줄 값]). 웹은 짧은 공유 잠금 안의 한 동기 구간에서 읽고 쓴다 —
// 잠금을 기다리는 사이 겹친 저장이 같은 옛 목록을 읽어 앞선 저장 결과를 덮지 않게(게이트 D). 독립형(fs)은 예전 그대로.
async function updateCustomPresetsLocal(update) {
  const fs = getFsBridge();
  if (fs?.fsLoadCustomPresets || fs?.fsSaveCustomPresets) {
    const [next, result] = update(await loadCustomPresetsLocal());
    await saveCustomPresetsAll(next);
    return result;
  }
  return runLocalDataWrite(() => {
    const [next, result] = update(loadCustomPresetsFromLocalStorage());
    safeSetItem(CUSTOM_PRESETS_KEY, JSON.stringify(next));
    return result;
  });
}

async function saveCustomPresetsAll(list) {
  const fs = getFsBridge();
  if (fs?.fsSaveCustomPresets) {
    await fs.fsSaveCustomPresets(list);
  } else {
    await runLocalDataWrite(() => safeSetItem(CUSTOM_PRESETS_KEY, JSON.stringify(list)));
  }
}

// ---------------------------------------------------------------------------
// Public API — all functions accept optional session for mode dispatch
// ---------------------------------------------------------------------------

export async function loadCustomPresets(session) {
  if (isIntranetSession(session)) {
    return fetchServerPresets(session);
  }
  return loadCustomPresetsLocal();
}

export async function saveCustomPreset(preset, options = {}, session) {
  if (isIntranetSession(session)) {
    return saveServerCustomPreset(preset, options, session);
  }

  // Local mode (unchanged from original — 읽기·쓰기만 updateCustomPresetsLocal 안에서)
  return updateCustomPresetsLocal((list) => {
  const now = new Date().toISOString();
  const normalizedPreset = normalizePresetRecord(preset);

  let idx = list.findIndex(p => normalizedPreset.id && p.id === normalizedPreset.id);
  if (idx < 0) {
    idx = list.findIndex(p => isSamePresetIdentity(p, normalizedPreset));
  }

  const existing = idx >= 0 ? list[idx] : null;
  const record = {
    ...existing,
    ...normalizedPreset,
    id: existing?.id || normalizedPreset.id || crypto.randomUUID(),
    source: 'custom',
    createdAt: existing?.createdAt || normalizedPreset.createdAt || now,
    updatedAt: now,
    modules: options.replaceModules
      ? { ...(normalizedPreset.modules || {}) }
      : {
          ...(existing?.modules || {}),
          ...(normalizedPreset.modules || {}),
        },
  };

  if (idx >= 0) {
    list[idx] = record;
  } else {
    list.push(record);
  }

  return [list, record];
  });
}

export async function deleteCustomPreset(id, session, revision) {
  if (isIntranetSession(session)) {
    await deleteServerPreset(id, revision, session);
    return [];
  }

  return updateCustomPresetsLocal((list) => {
    const filtered = list.filter(p => p.id !== id);
    return [filtered, filtered];
  });
}

export function mergePresets(builtins, customs) {
  const result = builtins.map(b => ({
    ...b,
    modules: { ...(b.modules || {}) },
  }));

  for (const customPreset of customs) {
    const builtinIdx = result.findIndex(
      builtinPreset =>
        builtinPreset.source === 'builtin'
        && isSamePresetIdentity(builtinPreset, customPreset)
    );

    if (builtinIdx >= 0) {
      result[builtinIdx] = {
        ...result[builtinIdx],
        modules: {
          ...(result[builtinIdx].modules || {}),
          ...(customPreset.modules || {}),
        },
        _customId:          customPreset.id,
        _customRevision:    customPreset.revision,
        _customCategory:    customPreset.category,
        _customDescription: customPreset.description,
        _customOwnerUserId: customPreset.ownerUserId,
        _customOwnerName:   customPreset.ownerName,
        _customVisibility:  customPreset.visibility,
      };
      continue;
    }

    result.push({
      ...customPreset,
      modules: { ...(customPreset.modules || {}) },
    });
  }

  return result;
}

export async function loadAllPresets(session) {
  let builtins = [];
  let builtinError = null;

  try {
    // 정적 파일(내장 직종 프리셋) — 인증·refresh와 무관, 브라우저 기본 credentials.
    const res = await requestEnvelope('./job-presets.json', { credentials: null });
    if (!res.ok) throw new Error('Not found');
    if (res.data === null) throw new Error('Invalid job-presets.json'); // 예전: response.json()이 여기서 던짐
    const data = res.data;
    builtins = (data.presets || []).map(normalizeBuiltinPreset);
  } catch (e) {
    builtinError = e;
  }

  const customs = await loadCustomPresets(session);
  if (builtinError && customs.length === 0) {
    throw builtinError;
  }

  return {
    merged: mergePresets(builtins, customs),
    builtinCount: builtins.length,
    customCount: customs.length,
    builtinError,
  };
}

// ---------------------------------------------------------------------------
// Export / Import
// ---------------------------------------------------------------------------

function toExportableCustomPreset(preset) {
  if (!preset) return null;

  const customId = preset._customId || (preset.source === 'custom' ? preset.id : null);
  if (!customId) return null;

  return {
    id: customId,
    jobName: preset.jobName,
    category: getPresetCategory(preset) || DEFAULT_CATEGORY,
    description: getPresetDescription(preset),
    source: 'custom',
    createdAt: preset.createdAt || null,
    updatedAt: preset.updatedAt || null,
    modules: { ...(preset.modules || {}) },
  };
}

export function exportPresetsToJSON(presets) {
  const customPresets = (presets || [])
    .map(toExportableCustomPreset)
    .filter(Boolean);

  const data = {
    version: '2.0.0',
    exportedAt: new Date().toISOString(),
    presets: customPresets,
  };

  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `custom-presets-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// shouldContinue(선택): 서버로 하나씩 보내기 전에 확인 — false면 멈춘다(계정 전환 수정 AS-4: 화면이 내려간 뒤 이전 세션으로 계속 보내지 않게).
export async function importPresetsFromJSON(file, session, { shouldContinue } = {}) {
  const text = await file.text();
  const data = JSON.parse(text);
  const imported = data.presets || [];

  if (isIntranetSession(session)) {
    const existing = await fetchServerPresets(session);
    const existingIdentities = new Set(existing.map(buildPresetIdentity));
    let addedCount = 0;

    for (const preset of imported) {
      if (shouldContinue && !shouldContinue()) break;
      const normalized = normalizePresetRecord(preset);
      const identity = buildPresetIdentity(normalized);
      if (existingIdentities.has(identity)) continue;
      await createServerPreset(normalized, session);
      existingIdentities.add(identity);
      addedCount++;
    }
    return { addedCount, totalCount: existing.length + addedCount };
  }

  // Local mode
  return updateCustomPresetsLocal((existing) => {
  const existingIdentities = new Set(existing.map(buildPresetIdentity));
  const now = new Date().toISOString();
  let addedCount = 0;

  for (const preset of imported) {
    const normalizedPreset = normalizePresetRecord(preset);
    const identity = buildPresetIdentity(normalizedPreset);

    if (existingIdentities.has(identity)) continue;

    existing.push({
      id: crypto.randomUUID(),
      ...normalizedPreset,
      source: 'custom',
      createdAt: now,
      updatedAt: now,
    });
    existingIdentities.add(identity);
    addedCount++;
  }

  return [existing, { addedCount, totalCount: existing.length }];
  });
}
