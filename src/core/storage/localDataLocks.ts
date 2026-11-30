// 이 브라우저의 데이터 잠금 도우미 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98c·d).
//
// 탭 사이 잠금은 Web Locks(navigator.locks)다. 삭제·부팅 마무리·정리는 배타, 관리 키 쓰기와 확인창 뒤 재확인은 짧은 공유
// 잠금을 쓴다. 잠금을 쥐는 구간은 모두 대화상자·네트워크·await가 없는 짧은 동기 구간이라 기다리는 데 시간 제한을 두지 않는다.
// 잠금이 없는 환경(jsdom 등)에서 공유 잠금은 그대로 진행하고(authChannel과 같은 식 — 부를 때 navigator.locks를 확인한다),
// 배타 잠금은 null을 돌려준다(삭제는 잠금이 없으면 하지 않는다 — 계획 규칙 5).
import { LOCAL_DATA_PROTOCOL } from './keys';

type LockMode = 'exclusive' | 'shared';

interface LockManagerLike {
  request(name: string, options: { mode: LockMode }, callback: () => unknown): Promise<unknown>;
}

function lockManager(): LockManagerLike | null {
  const locks = (globalThis.navigator as { locks?: { request?: unknown } } | undefined)?.locks;
  return locks && typeof locks.request === 'function' ? (locks as LockManagerLike) : null;
}

/** 탭 사이 잠금을 쓸 수 있는가(삭제 버튼을 보일지 정한다). */
export function hasLocalDataLocks(): boolean {
  return lockManager() !== null;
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
  return locks.request(LOCAL_DATA_PROTOCOL.lockName, { mode: 'shared' }, () => fn()) as Promise<T>;
}

/** 배타 잠금 안에서 fn(동기)을 돌린다. 잠금이 없는 환경이면 null(돌리지 않는다). */
export function withExclusiveLocalDataLock<T>(fn: () => T): Promise<T> | null {
  const locks = lockManager();
  if (!locks) return null;
  return locks.request(LOCAL_DATA_PROTOCOL.lockName, { mode: 'exclusive' }, () => fn()) as Promise<T>;
}
