// 낡은 탭의 반응 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98c, 계획 규칙 7).
//
// 같은 브라우저의 다른 탭이 "이 브라우저에 저장된 데이터 삭제"를 하면 세대 키가 바뀐다. 이 탭이 시작할 때 읽은 세대(부팅 세대)와
// 다르면 이 탭은 낡은 탭이다 — 관리 키 쓰기는 저장소 통로가 이미 거부한다. 이 훅은 그 사실을 알게 되는 네 통로(세대 키의
// storage 이벤트 · 방송 · 통로의 거부 · 화면이 다시 보일 때)를 듣고:
//  - 작업 공간의 주인이 없고 인트라넷 세션도 아니면(로컬 작업을 들고 있는 탭, 로그인 화면에 머무는 탭 포함) 곧바로 새로고침한다.
//    미저장 초안 경고는 건너뛴다(그 데이터는 다른 탭에서 지우기로 한 것이다).
//  - 주인이 있거나 인트라넷 세션이면 그대로 둔다(로컬 쓰기만 거부된다). 작업 공간이 비워져 로컬 문맥이 되는 순간(로그아웃·폐기)
//    새로고침한다. 강제 로그아웃(주인 유지)은 새로고침하지 않는다 — 같은 계정으로 다시 로그인하면 작업을 이어 간다.
// 리스너는 첫 화면이 그려지기 전(레이아웃 effect)에 등록하고, 등록 **직후** 세대를 한 번 더 비교한다 — 부팅 세대를 잡은 뒤 등록
// 전에 다른 탭의 삭제와 그 신호가 모두 지나간 경우를 놓치지 않으려는 것이다(사용자가 입력할 수 있기 전에 끝난다).
// 세대 판독이 흔들려 새로고침이 되풀이되면(짧은 시간에 3번 넘게) 자동 새로고침을 멈추고 새로고침 버튼이 있는 안내를 띄운다.
// 판정에 작업 공간 주인이 필요해 App이 아니라 WorkspaceBoundary가 이 훅을 부른다.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { hasIntranetSession, type SessionLike } from '../platform/dataMode';
import { reloadPage } from '../platform/reload';
import { STORAGE_KEYS } from '../core/storage/keys';
import { isLocalDataStale, isLocalDataWriteBlocked, onLocalDataStale } from '../core/storage/localDataGate';
import { subscribeLocalDataChannel } from '../core/storage/localDataChannel';
import { consumeLocalDataReloadBudget } from '../core/storage/localDataReloadBudget';

export interface StaleLocalDataReloadArgs {
  /** 지금 세션(ref를 읽는 고정 참조 — AuthContext getSession). */
  getSession: () => SessionLike | null | undefined;
  /** 작업 공간 주인(null이면 로컬 작업 — AuthContext getWorkspaceOwner). */
  getWorkspaceOwner: () => string | null;
  /** 바뀌면 다시 판정한다(로그아웃·폐기로 로컬 문맥이 되는 순간). */
  session: unknown;
  workspaceEpoch: number;
}

export function useStaleLocalDataReload({ getSession, getWorkspaceOwner, session, workspaceEpoch }: StaleLocalDataReloadArgs): { reloadBlocked: boolean } {
  const staleRef = useRef(false);
  // 이 페이지에서 새로고침을 이미 불렀다(여러 신호가 겹쳐도 횟수를 한 번만 쓴다).
  const reloadingRef = useRef(false);
  const [reloadBlocked, setReloadBlocked] = useState(false);

  const react = useCallback(() => {
    if (!staleRef.current || reloadingRef.current) return;
    if (isLocalDataWriteBlocked()) return; // 이 탭이 삭제했다 — 삭제 절차가 안내 뒤 새로고침한다(P2-98d)
    const local = getWorkspaceOwner() === null && !hasIntranetSession(getSession());
    if (!local) return;
    if (!consumeLocalDataReloadBudget()) {
      setReloadBlocked(true);
      return;
    }
    reloadingRef.current = true;
    reloadPage({ skipUnloadGuard: true });
  }, [getSession, getWorkspaceOwner]);

  const evaluate = useCallback(() => {
    if (!staleRef.current) {
      if (!isLocalDataStale()) return;
      staleRef.current = true;
    }
    react();
  }, [react]);

  useLayoutEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === STORAGE_KEYS.localDataEpoch) evaluate();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') evaluate();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', evaluate);
    document.addEventListener('visibilitychange', onVisible);
    const unsubscribeChannel = subscribeLocalDataChannel(evaluate);
    const unsubscribeGate = onLocalDataStale(evaluate);
    evaluate(); // 등록 직후 한 번 더 비교한다(위 머리 주석)
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', evaluate);
      document.removeEventListener('visibilitychange', onVisible);
      unsubscribeChannel();
      unsubscribeGate();
    };
  }, [evaluate]);

  // 주인이 있던 낡은 탭이 로그아웃·폐기로 로컬 문맥이 되는 순간(커밋 직후 마이크로태스크에서 판정한다 — effect 본문에서
  // 곧바로 상태를 바꾸지 않는다).
  useEffect(() => {
    queueMicrotask(react);
  }, [react, session, workspaceEpoch]);

  return { reloadBlocked };
}
