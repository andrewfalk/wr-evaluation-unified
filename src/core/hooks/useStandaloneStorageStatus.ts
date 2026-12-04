// 독립형 저장소의 상태(REFACTORING_ROADMAP Phase 3 P3-24a — 구간 B 계획 9절 "상태 훅·게이트").
//
// 독립형 셸이 저장소 상태 채널(store-status 등 7키)을 노출할 때만 동작한다. 브리지가 없으면(웹·인트라넷·옛 셸) null을 돌려주고
// 아무것도 하지 않는다 — 웹 안전 근거. 상태는 처음 한 번 묻고, 그 뒤에는 셸이 밀어 주는 store-status-changed로 바꾼다
// (밀어 준 값이 처음 물은 값보다 먼저 오면 물은 값으로 덮지 않는다).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getFsBridge, getStoreBridge } from '../../platform/bridge';
import type { StoreBridge, StoreStatus } from '../../platform/bridge';
import { resyncSettings } from '../services/standaloneSettingsResync';

export interface StandaloneStorage {
  /** 셸이 알려 준 지금 상태(아직 모르면 null) */
  status: StoreStatus | null;
  /** 첫 상태를 받았거나 묻기가 실패했다(그 전에는 작업 화면을 띄우지 않는다 — 늦게 온 잠김보다 화면이 먼저 뜨지 않게) */
  ready: boolean;
  /** 다시 검사(store-rescan)하고 그 결과로 바꾼다 */
  retry: () => Promise<void>;
  /** 푸는 동작(store-resolve — 셸이 확인 창을 띄우고, 되면 창을 다시 불러온다). 결과는 셸이 돌려준 값 그대로 */
  resolve: (request: Record<string, unknown>) => Promise<unknown>;
  /** 세대 전환 뒤 설정 맞추기를 다시 한다(셸이 창을 다시 불러온다 — P3-27b). 셸에 그 통로가 없으면 아무것도 하지 않는다 */
  resync: () => Promise<boolean>;
  /** 바로 지우기(store-delete-archive — 셸이 확인 창을 띄운다). { target: 'archive' } · { target: 'plain_pending' } */
  deleteArchive: (request: Record<string, unknown>) => Promise<unknown>;
}

/** 세대 전환 뒤 쓰기가 아직 열리지 않았다(설정 맞추기가 남았거나, 맞췄지만 다시 불러오기를 셸이 아직 보지 못함) */
export function standaloneSwitchPending(status: StoreStatus | null | undefined): boolean {
  return !!status && status.mode === 'encrypted' && (!!status.pendingSettingsResync || status.writable?.gate === 'closed');
}

export function useStandaloneStorageStatus(): StandaloneStorage | null {
  const [bridge] = useState<StoreBridge | null>(() => getStoreBridge());
  const [status, setStatus] = useState<StoreStatus | null>(null);
  const [ready, setReady] = useState(false);
  // 셸이 밀어 준 횟수 — 묻기(처음 상태·다시 검사)를 시작한 뒤 밀어 준 값이 있으면 늦게 온 답으로 덮지 않는다
  const pushCountRef = useRef(0);

  useEffect(() => {
    if (!bridge) return undefined;
    let alive = true;
    const asked = pushCountRef.current;
    const off = bridge.onStatusChanged((next) => {
      pushCountRef.current += 1;
      if (alive) { setStatus(next); setReady(true); }
    });
    bridge.getStatus().then(
      (first) => { if (alive) { if (pushCountRef.current === asked) setStatus(first); setReady(true); } },
      () => { if (alive) setReady(true); /* 상태를 묻지 못했다 — 모르는 채로 연다(지금 동작 그대로) */ },
    );
    return () => { alive = false; off(); };
  }, [bridge]);

  const retry = useCallback(async () => {
    if (!bridge) return;
    const asked = pushCountRef.current;
    const next = await bridge.rescan();
    if (pushCountRef.current === asked) setStatus(next);
  }, [bridge]);

  const resolve = useCallback(async (request: Record<string, unknown>) => (bridge ? bridge.resolve(request) : null), [bridge]);
  const deleteArchive = useCallback(async (request: Record<string, unknown>) => (bridge ? bridge.deleteArchive(request) : null), [bridge]);

  // 세대 전환 뒤(가져오기 · 되돌리기 · 세대 고르기 — P3-27b): 셸의 설정으로 localStorage 사본을 맞추고 알린다(셸이 창을 다시 불러오고
  // 그 끝을 보고 쓰기를 연다). 맞춘 뒤 다시 불러오기가 끊겨 쓰기만 닫힌 채 남은 문서에서도 같은 길로 다시 한다. 문서마다 한 번만 저절로
  // (실패하면 화면의 [다시 불러오기] · 다음 시작)
  const resync = useCallback(async () => {
    const fsBridge = getFsBridge();
    if (!bridge?.settingsResynced || !fsBridge) return false;
    const notify = bridge.settingsResynced;
    return resyncSettings({ loadShellSettings: () => fsBridge.fsLoadSettings(), notifyResynced: () => notify() });
  }, [bridge]);
  const resyncStartedRef = useRef(false);
  useEffect(() => {
    if (resyncStartedRef.current || !standaloneSwitchPending(status)) return;
    resyncStartedRef.current = true;
    resync().catch((err) => console.warn('[store] settings resync failed:', err));
  }, [status, resync]);

  return useMemo(() => (bridge ? { status, ready, retry, resolve, resync, deleteArchive } : null), [bridge, status, ready, retry, resolve, resync, deleteArchive]);
}
