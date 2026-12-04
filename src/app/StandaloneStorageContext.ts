// 독립형 저장소 상태를 작업 공간 화면에 건네는 컨텍스트(REFACTORING_ROADMAP Phase 3 P3-24a). WorkspaceBoundary가 채우고
// 화면(머리글 아래 띠)이 읽는다. 브리지가 없으면 null(웹·인트라넷·옛 셸 — 아무것도 그리지 않는다).
import { createContext, useContext } from 'react';
import type { StandaloneStorage } from '../core/hooks/useStandaloneStorageStatus';
import type { StoreStatus } from '../platform/bridge';

export const StandaloneStorageContext = createContext<StandaloneStorage | null>(null);

export function useStandaloneStorage(): StandaloneStorage | null {
  return useContext(StandaloneStorageContext);
}

/**
 * 머리글 아래 상시 띠의 문구(구간 B 계획 9절 "상시 알림" — 초안). 평문 유지 PC와 미해결이 있을 때만. 옛 방식·잠김·모름이면 없음.
 */
export function standaloneStorageNotices(status: StoreStatus | null): string[] {
  if (!status || status.mode === 'legacy' || status.mode === 'locked') return [];
  const out: string[] = [];
  if (status.mode === 'plain') out.push('이 PC에서는 암호화를 쓸 수 없어 데이터를 암호화하지 않은 채 저장하고 있습니다.');
  const n = status.unresolved.length;
  if (n > 0) out.push(`확인이 필요한 저장 항목이 ${n}개 있습니다. 그 항목은 확인 전까지 저장하지 않습니다.`);
  return out;
}
