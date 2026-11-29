// 낡은 탭 자동 새로고침의 횟수 제한 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98c, 계획 규칙 7).
//
// 세대 판독이 흔들려 새로고침이 되풀이되는 것을 막는다. 이 탭(sessionStorage — 새로고침해도 남고 새 탭에는 없다)에서
// RELOAD_WINDOW_MS 안에 MAX_RELOADS번까지 자동 새로고침을 허락하고, 그보다 많으면 멈춘다(화면은 새로고침 버튼이 있는 안내).
// sessionStorage를 쓸 수 없으면 허락한다(되풀이를 셀 수 없을 뿐, 낡은 탭을 남겨 두는 것보다 낫다).
import { STORAGE_KEYS } from './keys';

export const MAX_RELOADS = 3;
export const RELOAD_WINDOW_MS = 60_000;

interface Budget {
  count: number;
  since: number;
}

function readBudget(): Budget | null {
  try {
    const raw = globalThis.sessionStorage?.getItem(STORAGE_KEYS.localDataReloadCount);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<Budget> | null;
    return value && typeof value.count === 'number' && typeof value.since === 'number' ? { count: value.count, since: value.since } : null;
  } catch {
    return null;
  }
}

/** 자동 새로고침을 한 번 쓴다. 허락되면 true(셈을 올린다), 짧은 시간에 너무 많으면 false. */
export function consumeLocalDataReloadBudget(now: number = Date.now()): boolean {
  const previous = readBudget();
  const next: Budget = previous && now >= previous.since && now - previous.since <= RELOAD_WINDOW_MS
    ? { count: previous.count + 1, since: previous.since }
    : { count: 1, since: now };
  if (next.count > MAX_RELOADS) return false;
  try {
    globalThis.sessionStorage?.setItem(STORAGE_KEYS.localDataReloadCount, JSON.stringify(next));
  } catch {
    // 셀 수 없다 — 허락한다
  }
  return true;
}
