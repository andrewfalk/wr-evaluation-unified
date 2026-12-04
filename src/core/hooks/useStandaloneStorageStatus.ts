// 독립형 저장소의 상태(REFACTORING_ROADMAP Phase 3 P3-24a — 구간 B 계획 9절 "상태 훅·게이트").
//
// 독립형 셸이 저장소 상태 채널(store-status 등 7키)을 노출할 때만 동작한다. 브리지가 없으면(웹·인트라넷·옛 셸) null을 돌려주고
// 아무것도 하지 않는다 — 웹 안전 근거. 상태는 처음 한 번 묻고, 그 뒤에는 셸이 밀어 주는 store-status-changed로 바꾼다
// (밀어 준 값이 처음 물은 값보다 먼저 오면 물은 값으로 덮지 않는다).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getStoreBridge } from '../../platform/bridge';
import type { StoreBridge, StoreStatus } from '../../platform/bridge';

export interface StandaloneStorage {
  /** 셸이 알려 준 지금 상태(아직 모르면 null) */
  status: StoreStatus | null;
  /** 첫 상태를 받았거나 묻기가 실패했다(그 전에는 작업 화면을 띄우지 않는다 — 늦게 온 잠김보다 화면이 먼저 뜨지 않게) */
  ready: boolean;
  /** 다시 검사(store-rescan)하고 그 결과로 바꾼다 */
  retry: () => Promise<void>;
}

export function useStandaloneStorageStatus(): StandaloneStorage | null {
  const [bridge] = useState<StoreBridge | null>(() => getStoreBridge());
  const [status, setStatus] = useState<StoreStatus | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!bridge) return undefined;
    let alive = true;
    let pushed = false;
    const off = bridge.onStatusChanged((next) => {
      pushed = true;
      if (alive) { setStatus(next); setReady(true); }
    });
    bridge.getStatus().then(
      (first) => { if (alive) { if (!pushed) setStatus(first); setReady(true); } },
      () => { if (alive) setReady(true); /* 상태를 묻지 못했다 — 모르는 채로 연다(지금 동작 그대로) */ },
    );
    return () => { alive = false; off(); };
  }, [bridge]);

  const retry = useCallback(async () => {
    if (!bridge) return;
    setStatus(await bridge.rescan());
  }, [bridge]);

  return useMemo(() => (bridge ? { status, ready, retry } : null), [bridge, status, ready, retry]);
}
