// 관리 키 쓰기·삭제 통로 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98a, 이 브라우저에 저장된 데이터 삭제).
//
// "관리 키"는 이 브라우저의 데이터 삭제가 지우는 키다: 환자 데이터(자동저장·저장 목록·옛 앱 목록) + 설정 + 내 직업 프리셋 +
// 저장된 세션. 이 키들을 쓰거나 지우는 저수준 코드는 모두 이 파일의 두 함수를 지난다(다른 탭의 삭제 뒤 낡은 탭이 메모리의
// 목록을 다시 기록하는 것을 한 곳에서 막기 위해서다 — 검사는 P2-98c에서 켠다. 지금은 항상 통과한다).
//
// 예외(이 통로를 지나지 않는다):
//  - 저장된 세션의 쓰기·삭제(src/core/auth/session.js) — 인증 흐름이 모든 탭에서 쓰므로 검사 대상이 아니다. 삭제 절차만
//    세션 키를 지운다.
//  - 독립형 설치본의 localStorage → 파일 이전(storage.js migrateToFileStorage)의 원본 삭제 — fs 브리지가 있을 때만 돈다.
import { STORAGE_KEYS } from './keys';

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

/** 관리 키 쓰기. 저장소 오류(용량 초과 등)는 그대로 던진다 — 사용자 문구로 바꾸는 것은 호출부다. */
export function setManagedItem(key: ManagedKey, value: string): void {
  localStorage.setItem(key, value);
}

/** 관리 키 삭제. */
export function removeManagedItem(key: ManagedKey): void {
  localStorage.removeItem(key);
}
