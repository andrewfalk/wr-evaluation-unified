// 이 브라우저에 저장된 데이터 삭제 · 부팅 마무리 · 정리 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98d, 계획 규칙 5·6).
//
// 삭제(clearLocalBrowserData — 누른 탭): 이 탭의 쓰기를 막고, **배타 잠금** 안의 한 동기 구간에서
//   마무리 단계(finishPendingClear — 앞선 삭제의 뒤처리) → 미완료 표식 쓰기(새 UUID) → 세대 키 쓰기 { id, clearedAt } →
//   관리 키 삭제 → 미완료 표식 삭제
// 를 하고, 방송으로 알린다. 확정 지점은 세대 키 쓰기다 — 그 뒤 탭이 죽어도 남은 환자 기록은 유효 규칙으로 무효이고, 나머지는
// 다음 부팅의 마무리가 지운다. 표식만 쓰고 죽었으면 삭제는 일어나지 않은 것이고 다음 부팅이 표식을 치운다.
// 표식이나 세대 키를 쓰다 실패하면(저장 공간 부족) 환자 키를 먼저 지우고 다시 쓴다. 그래도 못 쓰면 나머지 관리 키도 지우고
// 'markerFailed'(다른 탭을 멈추지 못했다 — 화면이 알리고 새로고침한다).
// 탭 사이 잠금이 없는 환경에서는 삭제하지 않는다('unavailable' — 삭제와 마무리는 실제 상호 배제가 있어야 한다).
//
// 부팅(initLocalDataBoot — main.jsx가 첫 렌더 전에): ① 세대 키를 읽어 부팅 세대로 잡고 ② 그다음에 미완료 표식을 읽는다.
// 표식이 없으면 곧바로(동기) 끝난다. 있으면 배타 잠금 안에서 마무리하고 부팅 세대를 다시 잡은 뒤 끝난다(Promise — 그동안 첫
// 렌더를 미룬다). 잠금이 없는 환경에서는 마무리하지 않는다.
// 정리(sweepInvalidLocalRecords — 첫 렌더 뒤): 배타 잠금 안에서 마무리 단계를 돈 뒤, 무효 환자 기록을 다시 읽어 여전히 무효일
// 때만 지운다.
// 배타 잠금을 얻는 절차는 셋(삭제·마무리·정리)이고 셋 다 잠금을 얻은 직후 같은 마무리 단계부터 돈다.
// 세대 키를 쓰는 코드는 이 파일의 삭제 절차 한 곳뿐이다(마무리·정리는 쓰지 않는다 — 세대가 과거 값으로 되돌아갈 길이 없다).
import { STORAGE_KEYS } from './keys';
import {
  epochIdOf, initLocalDataEpoch, isLocalRecordValid, parseLocalDataEpoch, readLocalDataEpochRaw, readLocalDataPendingId,
  readValidityContext, rereadBootEpoch,
} from './localDataEpoch';
import {
  MANAGED_KEYS, blockLocalDataWrites, removeManagedItemForClear, setManagedItemForClear, unblockLocalDataWrites,
  type ManagedKey,
} from './localDataGate';
import { hasLocalDataLocks, waitForLocalDataLocksIdle, withExclusiveLocalDataLock } from './localDataLocks';
import { setBeforeBrowserDialog } from '../../platform/dialogs';
import { postLocalDataCleared } from './localDataChannel';

/** 환자 기록 키(유효 규칙의 대상 — 마무리는 지금 세대의 태그가 있는 것만 남긴다). */
const PATIENT_RECORD_KEYS = [STORAGE_KEYS.autoSave, STORAGE_KEYS.savedItems] as const;
/** 저장 공간이 모자라 표식을 쓰지 못할 때 먼저 지우는 환자 키 셋(어차피 지울 것이다). */
const PATIENT_KEYS: readonly ManagedKey[] = [STORAGE_KEYS.autoSave, STORAGE_KEYS.savedItems, STORAGE_KEYS.legacySavedItems];

export type ClearResult =
  /** 지웠다 — 화면이 "삭제했습니다" 뒤 새로고침한다. */
  | { status: 'cleared' }
  /** 지웠지만 다른 탭을 멈추는 표식(세대 키)을 쓰지 못했다 — 화면이 알리고 새로고침한다. */
  | { status: 'markerFailed' }
  /** 탭 사이 잠금이 없어 삭제하지 않았다. */
  | { status: 'unavailable' }
  /** 정해진 시간 안에 배타 잠금을 얻지 못해 거뒀다(다른 탭이 잠금을 쥔 채 멈춤) — 아무것도 지우지 않았다. */
  | { status: 'timedOut' }
  /** 아무것도 지우기 전에 실패했다 — 탭은 그대로 쓸 수 있다. */
  | { status: 'failed'; error: unknown };

/**
 * 삭제 절차가 배타 잠금을 기다리는 상한(계획 개정 3 — 사용자 결정 7). 다른 탭이 브라우저 기본 창에 멈춘 채 잠금을 쥐고 있으면
 * 그 창이 닫힐 때까지 기다리게 되므로, 이만큼 기다려도 못 얻으면 요청을 거두고 안내로 끝낸다. 삭제 절차에만 둔다(부팅 마무리·
 * 정리·보통 쓰기는 그대로 — 마무리 전에 렌더하면 지우려던 설정을 읽게 된다).
 */
export const CLEAR_LOCK_TIMEOUT_MS = 3000;
let clearLockTimeoutMs = CLEAR_LOCK_TIMEOUT_MS;

/** 테스트용 — 삭제 절차의 잠금 대기 상한(null이면 기본값). */
export function setClearLockTimeoutForTests(ms: number | null): void {
  clearLockTimeoutMs = ms ?? CLEAR_LOCK_TIMEOUT_MS;
}

// ── 테스트 이음매: 절차의 각 단계 직후 ──────────────────────────────────────────────────────

export type ClearStep = 'finished-previous' | 'marker' | 'epoch' | 'removed' | 'marker-removed';
let stepHook: ((step: ClearStep) => void) | null = null;

/** 테스트용 — 삭제 절차의 각 단계 직후에 부른다(던지면 그 자리에서 탭이 죽은 것처럼 멈춘다). null이면 뗀다. */
export function setClearStepHookForTests(hook: ((step: ClearStep) => void) | null): void {
  stepHook = hook;
}

function step(name: ClearStep): void {
  stepHook?.(name);
}

// ── 마무리 단계(세 절차가 함께 쓴다 — 배타 잠금 안에서만 부른다) ──────────────────────────────

/**
 * 앞선 삭제의 뒤처리. 표식과 세대 키를 **지금 다시 읽어**:
 *  - 표식이 없으면 아무것도 하지 않는다(다른 탭이 이미 마무리했다).
 *  - 표식의 id == 지금 세대 id이면(확정된 삭제의 뒤처리가 남았다) 관리 키를 마저 지운다 — 설정·프리셋·세션·옛 앱 목록은
 *    그대로, 환자 기록은 지금 세대의 태그가 있는 것만 남긴다. 그리고 표식을 지운다.
 *  - 표식의 id ≠ 지금 세대 id이면(확정되기 전에 죽은 삭제의 흔적) 표식만 지운다.
 * 세대 키는 쓰지 않는다.
 */
export function finishPendingClear(): void {
  const pendingId = readLocalDataPendingId();
  if (pendingId === null) {
    if (readRaw(STORAGE_KEYS.localDataPending) !== null) localStorage.removeItem(STORAGE_KEYS.localDataPending); // 빈 표식
    return;
  }
  const currentId = epochIdOf(parseLocalDataEpoch(readLocalDataEpochRaw()));
  if (pendingId === currentId) {
    for (const key of MANAGED_KEYS) {
      if ((PATIENT_RECORD_KEYS as readonly string[]).includes(key)) continue;
      removeManagedItemForClear(key);
    }
    keepOnlyCurrentRecords(currentId);
  }
  localStorage.removeItem(STORAGE_KEYS.localDataPending);
}

// 환자 기록 중 지금 세대의 태그가 있는 것만 남긴다(유효 규칙과 같다 — 세대 키가 있으면 태그 없는 기록은 시각과 상관없이 무효).
function keepOnlyCurrentRecords(currentId: string): void {
  const keep = (record: unknown): boolean => record !== null && typeof record === 'object' && (record as { epoch?: unknown }).epoch === currentId;
  const auto = parseOrNull(readRaw(STORAGE_KEYS.autoSave));
  if (!keep(auto)) removeManagedItemForClear(STORAGE_KEYS.autoSave);
  const saved = parseOrNull(readRaw(STORAGE_KEYS.savedItems));
  const kept = Array.isArray(saved) ? saved.filter(keep) : [];
  if (kept.length === 0) removeManagedItemForClear(STORAGE_KEYS.savedItems);
  else if (Array.isArray(saved) && kept.length !== saved.length) setManagedItemForClear(STORAGE_KEYS.savedItems, JSON.stringify(kept));
}

// ── 삭제 ──────────────────────────────────────────────────────────────────────────────────

/** 탭 사이 잠금이 있어 삭제할 수 있는가(없으면 화면이 삭제 버튼 대신 안내를 둔다). */
export function canClearLocalBrowserData(): boolean {
  return hasLocalDataLocks();
}

/** 이 브라우저에 저장된 데이터 삭제(확인창은 화면이 먼저 띄운다). */
export async function clearLocalBrowserData(): Promise<ClearResult> {
  const locked = hasLocalDataLocks();
  if (!locked) return { status: 'unavailable' };
  blockLocalDataWrites();
  let confirmed = false;
  let markerFailed = false;
  // 정해진 시간 안에 잠금을 얻지 못하면 요청을 거둔다. 판정은 타이머가 아니라 요청의 결과다 — 거두기 직전에 잠금이 주어져
  // 구간이 돌았으면(ran) 삭제는 일어난 것이고 평소대로 끝까지 간다(주어진 뒤의 중단은 잠금에 아무 일도 하지 않는다).
  let ran = false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), clearLockTimeoutMs);
  try {
    await withExclusiveLocalDataLock(() => {
      ran = true;
      clearTimeout(timer);
      finishPendingClear();
      step('finished-previous');
      const id = crypto.randomUUID();
      if (!writeWithFallback(STORAGE_KEYS.localDataPending, id)) {
        markerFailed = true;
        removeAllManagedKeys();
        return;
      }
      step('marker');
      if (!writeWithFallback(STORAGE_KEYS.localDataEpoch, JSON.stringify({ id, clearedAt: Date.now() }))) {
        markerFailed = true;
        removeAllManagedKeys();
        return; // 표식(id ≠ 지금 세대)은 다음 부팅이 치운다
      }
      confirmed = true; // 확정 — 이 뒤로는 실패해도 새로고침까지 간다
      step('epoch');
      removeAllManagedKeys();
      step('removed');
      localStorage.removeItem(STORAGE_KEYS.localDataPending);
      step('marker-removed');
    }, { signal: controller.signal });
  } catch (error) {
    if (!ran && controller.signal.aborted) {
      unblockLocalDataWrites();
      return { status: 'timedOut' };
    }
    if (!confirmed && !markerFailed) {
      unblockLocalDataWrites();
      return { status: 'failed', error };
    }
  } finally {
    clearTimeout(timer);
  }
  if (markerFailed) return { status: 'markerFailed' };
  postLocalDataCleared();
  return { status: 'cleared' };
}

function removeAllManagedKeys(): void {
  for (const key of MANAGED_KEYS) removeManagedItemForClear(key);
}

// 표식·세대 키 쓰기 — 실패하면(저장 공간 부족) 환자 키 셋을 지우고 한 번 더. 그래도 못 쓰면 false.
function writeWithFallback(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    for (const patientKey of PATIENT_KEYS) removeManagedItemForClear(patientKey);
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }
}

// ── 부팅 마무리 ────────────────────────────────────────────────────────────────────────────

/**
 * 첫 렌더 전에 부른다(main.jsx). 미완료 표식이 없거나 잠금이 없으면 곧바로 끝나고 undefined, 마무리가 필요하면 그것이 끝난 뒤
 * 풀리는 Promise(그동안 첫 렌더를 미룬다 — 설정·프리셋·세션을 읽기 전이다).
 */
export function initLocalDataBoot(): Promise<void> | undefined {
  // 브라우저 기본 창은 이 탭의 진행 중인 잠금 요청이 끝난 뒤에 띄운다(localDataLocks 머리 주석).
  setBeforeBrowserDialog((startedAt) => waitForLocalDataLocksIdle(startedAt));
  initLocalDataEpoch(); // ① 세대 키 먼저
  if (readRaw(STORAGE_KEYS.localDataPending) === null) return undefined; // ② 그다음 표식
  const done = withExclusiveLocalDataLock(() => {
    finishPendingClear();
    rereadBootEpoch(); // 잠금 안에서 부팅 세대를 다시 잡는다
  });
  return done ?? undefined;
}

// ── 정리 ──────────────────────────────────────────────────────────────────────────────────

/** 첫 렌더 뒤 비동기로 — 무효 환자 기록을 쓸어 지운다(배타 잠금 안에서 다시 읽어 여전히 무효일 때만). 잠금이 없으면 하지 않는다. */
export async function sweepInvalidLocalRecords(): Promise<void> {
  await withExclusiveLocalDataLock(() => {
    finishPendingClear();
    const context = readValidityContext();
    const auto = parseOrNull(readRaw(STORAGE_KEYS.autoSave));
    if (isRecord(auto) && !isLocalRecordValid(auto, context)) removeManagedItemForClear(STORAGE_KEYS.autoSave);
    const saved = parseOrNull(readRaw(STORAGE_KEYS.savedItems));
    if (!Array.isArray(saved) || !saved.every(isRecord)) return; // 깨진 값은 읽기 함수가 다룬다
    const valid = saved.filter((item) => isLocalRecordValid(item, context));
    if (valid.length === saved.length) return;
    if (valid.length === 0) removeManagedItemForClear(STORAGE_KEYS.savedItems);
    else setManagedItemForClear(STORAGE_KEYS.savedItems, JSON.stringify(valid));
  });
}

// ── 도우미 ─────────────────────────────────────────────────────────────────────────────────

function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function parseOrNull(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
