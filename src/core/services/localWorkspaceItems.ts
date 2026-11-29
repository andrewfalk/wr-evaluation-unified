// 이 브라우저의 로컬 저장 목록에서 나온 작업 공간 항목의 표식 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98c, 계획 규칙 4).
//
// 불러오기(덮어쓰기)는 확인창 뒤에 "아직 같은 세대인가"를 다시 본다. 대상은 이 브라우저에서 읽은 목록이다 — 로컬 모드의 저장
// 목록뿐 아니라 인트라넷 문맥에서 서버가 아직 지원하지 않아 로컬로 폴백한 목록도 포함한다. 항목의 모양을 바꾸지 않으려고(불러오기
// 경로 골든) 표식을 항목 밖(WeakSet)에 둔다. workspaceRepository의 로컬 경로가 돌려주는 목록에 붙인다.
const localItems = new WeakSet<object>();

/** 목록의 항목에 표식을 붙이고 목록을 그대로 돌려준다. */
export function markLocalWorkspaceItems<T>(items: T[]): T[] {
  for (const item of items) if (item && typeof item === 'object') localItems.add(item);
  return items;
}

/** 이 항목을 이 브라우저의 로컬 저장 목록에서 읽었는가(또는 로컬에 저장한 결과인가). */
export function isLocalWorkspaceItem(item: unknown): boolean {
  return !!item && typeof item === 'object' && localItems.has(item);
}
