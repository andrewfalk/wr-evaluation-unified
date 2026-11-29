import { hasIntranetSession } from '../../platform/dataMode';
import type { SessionLike } from '../../platform/dataMode';
// 환자 목록/대시보드 scope(내 담당/전체/의사별/미배정) 관련 순수 함수.
// App.jsx에서 분리 — 렌더링 없이 단위 테스트 가능하게 하기 위함.

/** 이 파일이 읽는 세션 필드(모드·역할). */
type ScopeSession = (SessionLike & { user?: { role?: string | null } | null }) | null | undefined;

/** 의사 명부(doctorRoster) — 이 파일이 읽는 필드만. */
interface DoctorRoster {
  doctors?: Array<{ userId: string }>;
  unassignedCount?: number | null;
}

export function getDefaultPatientScope(session: ScopeSession): string {
  return hasIntranetSession(session) && session?.user?.role !== 'doctor'
    ? 'all'
    : 'mine';
}

// 환자 로드(동기화) 스코프를 세션에 맞게 정규화.
// - admin(인트라넷 비-doctor): 'all' / doctor-id / '__unassigned__' 허용, 'mine'만 'all'로 치환
//   (admin은 "내 환자" 개념이 없음)
// - doctor / 로컬: 'mine' / 'all' / doctor-id / '__unassigned__' 그대로 통과
// - 그 외/빈 값: 'all'
export function normalizePatientScopeForSession(session: ScopeSession, scope: string | null | undefined): string {
  const canUseMine = !hasIntranetSession(session) || session?.user?.role === 'doctor';
  if (scope === 'all' || scope === '__unassigned__') return scope;
  if (scope === 'mine') return canUseMine ? 'mine' : 'all';
  if (typeof scope === 'string' && scope) return scope; // 특정 의사 userId (서버가 검증)
  return 'all';
}

// 현재 명부(doctorRoster) 기준 유효한 scope 값 집합.
// 'all' + (canUseMineScope면) 'mine' + 명부의 각 의사 userId + (미배정 있으면) '__unassigned__'.
export function getValidPatientScopes(doctorRoster: DoctorRoster | null | undefined, { canUseMineScope }: { canUseMineScope?: boolean } = {}): Set<string> {
  const doctors = Array.isArray(doctorRoster?.doctors) ? doctorRoster.doctors : [];
  const unassignedCount = Number(doctorRoster?.unassignedCount) || 0;
  return new Set([
    'all',
    ...(canUseMineScope ? ['mine'] : []),
    ...doctors.map(d => d.userId),
    ...(unassignedCount > 0 ? ['__unassigned__'] : []),
  ]);
}
