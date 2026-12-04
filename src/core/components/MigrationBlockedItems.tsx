// 이관이 막혔을 때 어떤 파일 때문인지(U1 — Phase 3 구간 B 최종 확인): 셸이 돌려준 막힘 항목의 종류 · 이름 · 사유.
// 항목은 셸이 kind · id · reason · detail만 싣는다(파일 내용은 없다). 문구는 초안 — R3b 설치본 점검 때 사용자가 확인한다.

export interface MigrationBlockedItem {
  kind?: string;
  id?: string | null;
  reason?: string;
  detail?: string;
}

const KIND_LABEL: Record<string, string> = {
  saved: '저장 목록', patients: '환자', index: '환자 목록', autosave: '자동저장', presets: '사용자 프리셋', settings: '설정', store: '데이터 폴더',
};
const REASON_LABEL: Record<string, string> = {
  source_unreadable: '읽지 못함',
  enc_unreadable: '풀지 못함',
  stray_plain: '옮긴 뒤 새로 생긴 평문',
  bad_name: '이름 규칙에 맞지 않음',
  id_mismatch: '파일 이름과 내용의 id가 다름',
  restore_conflict: '되살릴 자리에 이미 파일이 있음',
  orphan_tmp: '쓰다 끊긴 임시 파일',
  listed_missing: '목록에 있는데 파일이 없음',
  bad_id: '목록의 줄이 규칙에 맞지 않음',
  state_unreadable: '상태 파일을 읽지 못함',
  legacy_pending: '브라우저 저장소에 남은 옛 데이터',
  legacy_conflict: '브라우저 저장소의 옛 데이터와 겹침',
};
const FILE_NAME_REASONS = new Set(['bad_name', 'orphan_tmp']);
const MAX_ROWS = 20;

/** 한 줄 — "저장 목록 a b.json — 이름 규칙에 맞지 않음", "환자 p-1 — 읽지 못함 (EACCES)" */
export function blockedItemLabel(u: MigrationBlockedItem): string {
  const kind = KIND_LABEL[u.kind ?? ''] ?? u.kind ?? '항목';
  const reason = REASON_LABEL[u.reason ?? ''] ?? u.reason ?? '';
  const isFileName = FILE_NAME_REASONS.has(u.reason ?? '');
  const name = isFileName ? u.detail : u.id;
  const extra = !isFileName && u.detail ? ` (${u.detail})` : '';
  return `${kind}${name ? ` ${name}` : ''} — ${reason}${extra}`;
}

export function MigrationBlockedItems({ items }: { items: unknown }) {
  const list = Array.isArray(items) ? (items as MigrationBlockedItem[]) : [];
  if (list.length === 0) return null;
  const shown = list.slice(0, MAX_ROWS);
  return (
    <ul className="migration-failed-list">
      {shown.map((u, i) => (
        <li key={`${u.kind ?? ''}/${u.id ?? ''}/${u.reason ?? ''}/${u.detail ?? ''}/${i}`} className="migration-failed-item">
          <span className="migration-failed-name">{blockedItemLabel(u)}</span>
        </li>
      ))}
      {list.length > shown.length && (
        <li className="migration-failed-item">
          <span className="migration-failed-name">외 {list.length - shown.length}개</span>
        </li>
      )}
    </ul>
  );
}
