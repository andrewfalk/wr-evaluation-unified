// 이 브라우저의 데이터 잠금 도우미 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98c·d).
//
// 탭 사이 잠금은 Web Locks(navigator.locks)다. 삭제·부팅 마무리·정리는 배타, 관리 키 쓰기와 확인창 뒤 재확인은 짧은 공유
// 잠금을 쓴다. 잠금을 쥐는 구간은 모두 대화상자·네트워크·await가 없는 짧은 동기 구간이라 기다리는 데 시간 제한을 두지 않는다.
// 잠금이 없는 환경(jsdom 등)에서 공유 잠금은 그대로 진행하고(authChannel과 같은 식 — 부를 때 navigator.locks를 확인한다),
// 배타 잠금은 null을 돌려준다(삭제는 잠금이 없으면 하지 않는다 — 계획 규칙 5).
//
// 이 탭의 잠금 요청(공유·배타)을 센다(요청 Promise가 끝날 때까지 — 잠금이 풀린 뒤다). 브라우저 기본 확인창·알림은 떠 있는 동안
// 탭을 멈추므로, 요청이 진행 중일 때 창이 열리면 그 잠금이 창이 닫힐 때까지 풀리지 않아 다른 탭의 삭제·마무리·쓰기가 모두
// 기다린다. 그래서 웹의 기본 창은 진행 중인 요청이 끝난 뒤에 띄운다(waitForLocalDataLocksIdle — platform/dialogs의 훅으로
// 부팅 때 등록, localDataClear.initLocalDataBoot). 다른 탭이 잠금을 쥔 채 멈춰 있으면 이 탭의 요청이 끝나지 않으므로 상한을 둔다.
import { LOCAL_DATA_PROTOCOL } from './keys';

type LockMode = 'exclusive' | 'shared';

interface LockManagerLike {
  request(name: string, options: { mode: LockMode; signal?: AbortSignal }, callback: () => unknown): Promise<unknown>;
}

function lockManager(): LockManagerLike | null {
  const locks = (globalThis.navigator as { locks?: { request?: unknown } } | undefined)?.locks;
  return locks && typeof locks.request === 'function' ? (locks as LockManagerLike) : null;
}

/** 탭 사이 잠금을 쓸 수 있는가(삭제 버튼을 보일지 정한다). */
export function hasLocalDataLocks(): boolean {
  return lockManager() !== null;
}

/** 진행 중인 요청이 끝나기를 기다리는 상한(밀리초) — 지나면 창을 그대로 띄운다. */
export const DIALOG_LOCK_WAIT_MAX_MS = 1000;

let inFlight = 0;
const idleWaiters = new Set<() => void>();

function track<T>(request: Promise<T>): Promise<T> {
  inFlight += 1;
  const settled = () => {
    inFlight -= 1;
    if (inFlight === 0) for (const waiter of [...idleWaiters]) waiter();
  };
  request.then(settled, settled);
  return request;
}

/** 이 탭에서 진행 중인 잠금 요청 수. */
export function localDataLockRequestsInFlight(): number {
  return inFlight;
}

/**
 * 진행 중인 잠금 요청이 모두 끝나기를 기다린다 — 상한은 startedAt(창을 띄우려 한 때)부터 DIALOG_LOCK_WAIT_MAX_MS. 진행 중인
 * 요청이 없거나 상한이 지났으면 null — 부르는 쪽은 기다리지 않고 곧바로 진행한다(platform/dialogs가 돌아올 때마다 다시 부른다).
 */
export function waitForLocalDataLocksIdle(startedAt: number = Date.now()): Promise<void> | null {
  const maxMs = DIALOG_LOCK_WAIT_MAX_MS - (Date.now() - startedAt);
  if (inFlight === 0 || maxMs <= 0) return null;
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      idleWaiters.delete(finish);
      resolve();
    };
    const timer = setTimeout(finish, maxMs);
    idleWaiters.add(finish);
  });
}

/** 테스트용 — 셈과 기다리는 쪽을 지운다. */
export function resetLocalDataLocksForTests(): void {
  inFlight = 0;
  idleWaiters.clear();
}

/** 짧은 공유 잠금 안에서 fn(동기)을 돌린다. 잠금이 없으면 곧바로 돌린다. fn이 던지면 거부된다. */
export function withSharedLocalDataLock<T>(fn: () => T): Promise<T> {
  const locks = lockManager();
  if (!locks) {
    try {
      return Promise.resolve(fn());
    } catch (error) {
      return Promise.reject(error);
    }
  }
  return track(locks.request(LOCAL_DATA_PROTOCOL.lockName, { mode: 'shared' }, () => fn()) as Promise<T>);
}

/** 배타 잠금 안에서 fn(동기)을 돌린다. 잠금이 없는 환경이면 null(돌리지 않는다). */
export function withExclusiveLocalDataLock<T>(fn: () => T, options: { signal?: AbortSignal } = {}): Promise<T> | null {
  const locks = lockManager();
  if (!locks) return null;
  const request = options.signal ? { mode: 'exclusive' as const, signal: options.signal } : { mode: 'exclusive' as const };
  return track(locks.request(LOCAL_DATA_PROTOCOL.lockName, request, () => fn()) as Promise<T>);
}
