// 관리 키 쓰기·삭제 통로 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98a 이음매, P2-98c 세대 검사).
//
// "관리 키"는 이 브라우저의 데이터 삭제가 지우는 키다: 환자 데이터(자동저장·저장 목록·옛 앱 목록) + 설정 + 내 직업 프리셋 +
// 저장된 세션. 이 키들을 쓰거나 지우는 저수준 코드는 모두 이 파일의 두 함수(setManagedItem·removeManagedItem)를 지난다.
// 두 함수는 쓰기 전에 지금 저장소의 세대가 이 탭의 부팅 세대와 같은지 보고, 다르면(다른 탭이 삭제했다 — 낡은 탭) 쓰지 않고
// LocalDataStaleError를 던진다. 낡은 탭이 메모리의 옛 목록을 다시 기록하는 것을 이 한 곳에서 막는다.
//
// 호출부는 쓰기 묶음을 runLocalDataWrite(fn)로 감싼다 — 짧은 **공유 잠금** 안에서 fn(동기)을 돌린다(잠금이 없는 환경은 그대로).
// 잠금을 거치는 이유는 둘이다: 삭제 절차(배타 잠금)와 겹치지 않게 하는 것, 그리고 확인창에서 막 돌아온 탭이 같은 태스크 안에서
// 낡은 값을 보고 통과하지 않게 태스크 경계를 두는 것. 대화상자는 잠금 안에 넣지 않는다.
// 거부됐을 때 호출부가 하는 일은 계획 규칙 8의 표를 따른다(조용히 건너뜀 / 오류로 알림 LOCAL_DATA_STALE_MESSAGE / 서버 오류 그대로).
//
// 예외(이 통로를 지나지 않는다):
//  - 저장된 세션의 쓰기·삭제(src/core/auth/session.js) — 인증 흐름이 모든 탭에서 쓰므로 검사 대상이 아니다. 삭제 절차만
//    세션 키를 지운다.
//  - 독립형 설치본의 localStorage → 파일 이전(storage.js migrateToFileStorage)의 원본 삭제 — fs 브리지가 있을 때만 돈다.
// 삭제 절차·부팅 마무리·정리(localDataClear.ts)는 이 파일의 ...ForClear 두 함수로 쓴다 — 세대 검사·쓰기 차단 없이(그 절차가
// 세대를 바꾸고, 배타 잠금 안에서 지금 세대 기준으로 지운다).
import { STORAGE_KEYS } from './keys';
import { getBootEpochRaw, readLocalDataEpochRaw } from './localDataEpoch';
import { withExclusiveLocalDataLock, withSharedLocalDataLock } from './localDataLocks';
import { getFsBridge } from '../../platform/bridge';
import { reloadPage } from '../../platform/reload';

/** 이 브라우저의 데이터 삭제가 지우는 키(기기 식별 값·인증 프로토콜 키·sessionStorage 키는 넣지 않는다). */
export const MANAGED_KEYS = [
  STORAGE_KEYS.autoSave,
  STORAGE_KEYS.savedItems,
  STORAGE_KEYS.legacySavedItems,
  STORAGE_KEYS.settings,
  STORAGE_KEYS.customPresets,
  STORAGE_KEYS.authSession,
] as const;

export type ManagedKey = (typeof MANAGED_KEYS)[number];

/** 낡은 탭에서 쓰기를 거부했을 때 사용자에게 보이는 문구(계획 규칙 8). */
export const LOCAL_DATA_STALE_MESSAGE = '다른 탭에서 이 브라우저의 데이터를 삭제했습니다. 이 탭을 새로고침한 뒤 다시 시도하세요.';

/** 낡은 탭의 관리 키 쓰기 거부. */
export class LocalDataStaleError extends Error {
  readonly code = 'LOCAL_DATA_STALE';

  constructor() {
    super(LOCAL_DATA_STALE_MESSAGE);
    this.name = 'LocalDataStaleError';
  }
}

export function isLocalDataStaleError(error: unknown): error is LocalDataStaleError {
  return error instanceof LocalDataStaleError || (error as { code?: unknown } | null)?.code === 'LOCAL_DATA_STALE';
}

const staleListeners = new Set<() => void>();

/** 통로가 낡은 탭임을 알게 되면(쓰기 거부·재확인 실패) 부른다. 돌려받은 함수로 끊는다. */
export function onLocalDataStale(listener: () => void): () => void {
  staleListeners.add(listener);
  return () => { staleListeners.delete(listener); };
}

function notifyStale(): void {
  // 거부를 던진 뒤에 알린다(듣는 쪽이 새로고침해도 거부 처리 흐름을 끊지 않게).
  queueMicrotask(() => {
    for (const listener of [...staleListeners]) listener();
  });
}

/** 이 탭이 낡았는가 — 지금 저장소의 세대 키 원문이 부팅 때 읽은 원문과 다르다. */
export function isLocalDataStale(): boolean {
  return readLocalDataEpochRaw() !== getBootEpochRaw();
}

// 이 탭이 삭제 절차를 시작했다 — 이후 이 탭의 관리 키 쓰기는 모두 거부한다(계획 규칙 5의 3). 새로고침할 때까지 켜 둔다(삭제가
// 확정되기 전에 실패하면 내린다).
let writesBlocked = false;

/** 삭제 절차 전용 — 이 탭의 관리 키 쓰기를 막는다 / 다시 연다. */
export function blockLocalDataWrites(): void {
  writesBlocked = true;
}
export function unblockLocalDataWrites(): void {
  writesBlocked = false;
}

/** 이 탭이 삭제 절차 중인가(낡은 탭 훅은 이 탭의 삭제가 스스로 새로고침하므로 반응하지 않는다). */
export function isLocalDataWriteBlocked(): boolean {
  return writesBlocked;
}

function assertWritable(): void {
  if (writesBlocked) throw new LocalDataStaleError(); // 이 탭의 삭제 중 — 알리지 않는다(이 탭은 삭제 절차가 새로고침한다)
  if (isLocalDataStale()) {
    notifyStale();
    throw new LocalDataStaleError();
  }
}

/** 관리 키 쓰기. 낡은 탭이면 LocalDataStaleError. 저장소 오류(용량 초과 등)는 그대로 던진다 — 사용자 문구는 호출부다. */
export function setManagedItem(key: ManagedKey, value: string): void {
  assertWritable();
  localStorage.setItem(key, value);
}

/** 관리 키 삭제. 낡은 탭이면 LocalDataStaleError. */
export function removeManagedItem(key: ManagedKey): void {
  assertWritable();
  localStorage.removeItem(key);
}

/** 쓰기 묶음(동기 fn — 안에서 setManagedItem·removeManagedItem)을 짧은 공유 잠금 안에서 돌린다. */
export function runLocalDataWrite<T>(fn: () => T): Promise<T> {
  return withSharedLocalDataLock(fn);
}

/** 관리 키 삭제를 공유 잠금 안에서 — 낡은 탭이면 조용히 건너뛴다(깨진 JSON 삭제 등, 계획 규칙 8). 그 밖의 오류는 그대로. */
export function removeManagedItemQuietly(key: ManagedKey): Promise<void> {
  return runLocalDataWrite(() => removeManagedItem(key)).catch(skipIfLocalDataStale);
}

/**
 * 깨진 값 정리 — 읽을 때 본 원문(expected)이 아직 그대로일 때만 **배타 잠금** 안에서 지운다(잠금이 없으면 곧바로). 읽기와 삭제
 * 사이에 잠금을 기다리는 동안 다른 탭이 같은 세대로 정상 값을 쓰면 그 값은 지우지 않는다. 낡은 탭이면 조용히 건너뛴다.
 */
export function removeBrokenManagedItem(key: ManagedKey, expected: string): Promise<void> {
  const run = (): void => {
    if (localStorage.getItem(key) !== expected) return;
    removeManagedItem(key);
  };
  const done = withExclusiveLocalDataLock(run) ?? new Promise<void>((resolve, reject) => {
    try {
      run();
      resolve();
    } catch (error) {
      reject(error);
    }
  });
  return done.then(() => undefined, skipIfLocalDataStale);
}

/** `.catch(skipIfLocalDataStale)` — 낡은 탭의 거부만 삼키고 그 밖의 오류는 다시 던진다. */
export function skipIfLocalDataStale(error: unknown): void {
  if (!isLocalDataStaleError(error)) throw error;
}

/**
 * 확인창 뒤 재확인의 기다리는 시간(계획 개정 2) — 브라우저 기본 확인창이 떠 있는 동안 탭이 멈춰 다른 탭의 저장소 변경을 받지
 * 못하고, 돌아온 직후에는 잠금을 한 번 거친 뒤에도 옛 값이 읽힌다(실제 Chromium에서 약 0.08초 뒤에야 새 값). 그만큼 기다린 뒤
 * 다시 읽는다. 시점에 기대는 보강이다.
 */
export const LOCAL_DATA_RECHECK_DELAY_MS = 200;
let recheckDelayMs = LOCAL_DATA_RECHECK_DELAY_MS;

/** 테스트용 — 재확인의 기다리는 시간(null이면 기본값). */
export function setLocalDataRecheckDelayForTests(ms: number | null): void {
  recheckDelayMs = ms ?? LOCAL_DATA_RECHECK_DELAY_MS;
}

function staleNow(): boolean {
  if (!isLocalDataStale()) return false;
  notifyStale();
  return true;
}

/**
 * 확인창 뒤 재확인(계획 규칙 4·개정 2) — 저장소에서 읽은 것을 확인창 뒤에 화면에 올리기 전에, 공유 잠금 → 정해진 시간 기다림 →
 * 세대를 다시 읽어 아직 같은 세대인지 본다. 아니면 false(올리지 않는다). 기다림은 브라우저 저장소 경로에만 둔다(독립형은
 * 파일 저장소라 그대로).
 */
export async function confirmLocalDataCurrent(): Promise<boolean> {
  if (await withSharedLocalDataLock(staleNow)) return false;
  if (getFsBridge() || recheckDelayMs <= 0) return true;
  await new Promise((resolve) => { setTimeout(resolve, recheckDelayMs); });
  return !staleNow();
}

/**
 * 화면에 올린 직후의 뒷받침(계획 개정 2) — 그사이 세대가 바뀐 것이 보이면 되돌리려 하지 않고 곧바로 새로고침한다(미저장 초안
 * 경고 없이 — 낡은 탭의 강제 새로고침과 같다). 새로고침했으면 true.
 */
export function reloadIfLocalDataStale(): boolean {
  if (getFsBridge() || !isLocalDataStale()) return false;
  reloadPage({ skipUnloadGuard: true });
  return true;
}

/** 삭제 절차 전용(localDataClear.ts) — 세대 검사·쓰기 차단 없이 쓴다. */
export function setManagedItemForClear(key: ManagedKey, value: string): void {
  localStorage.setItem(key, value);
}

/** 삭제 절차 전용(localDataClear.ts) — 세대 검사·쓰기 차단 없이 지운다. */
export function removeManagedItemForClear(key: ManagedKey): void {
  localStorage.removeItem(key);
}

/** 테스트용 — 듣는 쪽을 모두 떼고 쓰기 차단을 내린다. */
export function resetLocalDataGateForTests(): void {
  staleListeners.clear();
  writesBlocked = false;
  recheckDelayMs = LOCAL_DATA_RECHECK_DELAY_MS;
}
