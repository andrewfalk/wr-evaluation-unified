// 설정 창 — 독립형 저장 보안 · 백업 구역(REFACTORING_ROADMAP Phase 3 P3-28b — 구간 B 계획 9절 · 사용자 결정 2 · 3 · B · C · L).
//
// 저장 보안: 암호화 상태 · 이전 전 원본과 삭제 예정일 · 바로 지우기 · 버린 항목 · 미해결 목록과 푸는 동작.
// 백업: 내보내기 · 가져오기(암호화 모드에서만 — 결정 C) · 마지막 백업 날짜 · 직전 상태 되돌리기 · 지우기.
// 남은 데이터: 앞선 실행이 남긴 가져오기 준비분([이 데이터로 열기][지우기]) · 복구 원천(항목 하나씩 [들이기] · [모두 지우기]) — 결정 L.
// 지우는 동작과 푸는 동작의 확인 창은 셸이 띄운다. 초안 확인 · 화면 확인 창은 부르는 쪽(작업 공간의 명령)이 한다.
// 문구는 초안 — R3b 설치본 점검 때 사용자가 확인한다.
import { useCallback, useEffect, useState } from 'react';
import type { BackupPreparedGeneration, BackupRecoverySource, StoreUnresolved } from '../../../platform/bridge';
import type { StandaloneStorageSettings } from './types';
import { BackupPasswordDialog } from './BackupPasswordDialog';

const fmtDate = (ms: number | null | undefined) => (typeof ms === 'number' ? new Date(ms).toLocaleString('ko-KR', { hour12: false }) : null);
const fmtIso = (iso: string | null | undefined) => (iso ? fmtDate(Date.parse(iso)) : null);

const KIND_LABEL: Record<string, string> = { saved: '저장 목록', patients: '환자', index: '환자 목록', autosave: '자동저장', settings: '설정', presets: '사용자 프리셋', store: '저장소' };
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
  legacy_pending: '브라우저 저장소에 남은 옛 데이터',
  legacy_conflict: '브라우저 저장소의 옛 데이터와 겹침',
};
const ACTION_LABEL: Record<string, string> = { reread: '다시 읽기', import: '들이기', import_as_copy: '복구본으로 들이기', discard: '확인하고 버리기' };

function unresolvedLabel(u: StoreUnresolved): string {
  const what = u.reason === 'bad_name' || u.reason === 'orphan_tmp' ? `파일 ${u.detail ?? ''}` : `${KIND_LABEL[u.kind] ?? u.kind}${u.id ? ` ${u.id}` : ''}`;
  return `${what} — ${REASON_LABEL[u.reason] ?? u.reason}`;
}

export function StandaloneStorageSection({ storage }: { storage: StandaloneStorageSettings }) {
  const { status, backup } = storage;
  const [password, setPassword] = useState<'export' | 'import' | null>(null);
  const [prepared, setPrepared] = useState<BackupPreparedGeneration[]>([]);
  const [recovery, setRecovery] = useState<BackupRecoverySource[]>([]);
  const [busy, setBusy] = useState(false);
  const encrypted = status?.mode === 'encrypted';

  const loadGenerations = useCallback(async () => {
    if (!encrypted) return; // 평문 유지 PC에는 세대가 없다 — 목록은 아래에서 암호화일 때만 보인다
    try {
      const r = await backup.loadGenerations();
      if (r.ok) { setPrepared(r.prepared.filter((p) => !p.thisRun)); setRecovery(r.recovery); }
    } catch { /* 목록을 못 읽으면 보이지 않는다 */ }
  }, [backup, encrypted]);
  useEffect(() => { void loadGenerations(); }, [loadGenerations]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); } finally {
      setBusy(false);
      void loadGenerations();
    }
  };

  if (!status || status.mode === 'legacy' || status.mode === 'locked') return null;
  const archive = status.archive;
  const archiveCount = (archive?.items ?? 0) + (archive?.strays ?? 0);
  const plainPending = status.plainPending && 'batches' in status.plainPending ? status.plainPending.batches : 0;
  const plainPendingUnreadable = !!(status.plainPending && 'unreadable' in status.plainPending && status.plainPending.unreadable);

  return (
    <>
      <div className="settings-section modal-section pattern-surface">
        <div className="settings-section-title">저장 보안</div>
        <div className="settings-row">
          <span>{encrypted ? '이 PC의 데이터는 Windows 사용자 계정에 묶인 암호화로 저장됩니다.' : '이 PC에서는 암호화를 쓸 수 없어 데이터를 암호화하지 않은 채 저장하고 있습니다.'}</span>
        </div>
        {fmtDate(status.migratedAt) && <div className="settings-help-text">암호화로 옮긴 때: {fmtDate(status.migratedAt)}</div>}
        {archive?.unreadable && <div className="settings-help-text">이전 전 원본 목록을 읽지 못했습니다(원본은 지우지 않고 그대로 둡니다).</div>}
        {archiveCount > 0 && (
          <div className="settings-row">
            <span>
              이전 전 평문 원본 {archiveCount}개가 남아 있습니다.
              {fmtDate(archive?.deleteAfter) && !archive?.autoDisabled ? ` ${fmtDate(archive?.deleteAfter)} 이후 PC를 다시 시작한 뒤 자동으로 지웁니다.` : ' 자동으로 지우지 않습니다.'}
            </span>
            <button type="button" className="btn" disabled={busy} onClick={() => { void run(() => storage.deleteArchive({ target: 'archive' })); }}>지금 지우기</button>
          </div>
        )}
        {plainPending > 0 && (
          <div className="settings-row">
            <span>암호화 전에 남은 평문 사본 {plainPending}묶음이 있습니다.</span>
            <button type="button" className="btn" disabled={busy} onClick={() => { void run(() => storage.deleteArchive({ target: 'plain_pending' })); }}>지우기</button>
          </div>
        )}
        {plainPendingUnreadable && (
          <div className="settings-help-text">암호화 전에 남은 평문 사본 목록을 읽지 못해 남은 것이 있는지 확인할 수 없습니다(지우지 않고 그대로 둡니다).</div>
        )}
        {(status.discarded?.length ?? 0) > 0 && (
          <div className="settings-help-text">버린 항목 {status.discarded?.length}묶음은 데이터 폴더의 보관 폴더에 남아 있습니다(자동으로 지우지 않습니다).</div>
        )}
        {status.unresolved.length > 0 && (
          <div>
            <div className="settings-help-text">확인이 필요한 항목 — 확인 전까지 그 항목은 저장하지 않습니다.</div>
            <ul className="settings-list">
              {status.unresolved.map((u) => (
                <li key={`${u.kind}/${u.id ?? ''}/${u.reason}/${u.detail ?? ''}`}>
                  <span>{unresolvedLabel(u)}</span>
                  {(u.actions ?? []).map((a) => (
                    <button key={a} type="button" className="btn btn-sm" disabled={busy}
                      onClick={() => { void run(() => storage.resolve({ action: a, kind: u.kind, id: u.id, reason: u.reason, detail: u.detail ?? null })); }}>
                      {ACTION_LABEL[a] ?? a}
                    </button>
                  ))}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="settings-section modal-section pattern-surface">
        <div className="settings-section-title">백업</div>
        <div className="settings-row">
          <span>마지막 백업: {fmtDate(status.lastBackupAt) ?? '없음'}</span>
          <button type="button" className="btn" disabled={busy} onClick={() => setPassword('export')}>백업 만들기</button>
          {encrypted && <button type="button" className="btn" disabled={busy} onClick={() => setPassword('import')}>백업 가져오기</button>}
        </div>
        <div className="settings-help-text">
          백업 파일은 비밀번호로 잠급니다. API 키는 담지 않습니다. 가져오면 지금 데이터를 백업 내용으로 바꾸고, 지금 데이터는 직전 상태로 한 벌 보관합니다.
          {!encrypted && ' 이 PC는 암호화를 쓸 수 없어 가져오기는 지원하지 않습니다.'}
        </div>
        {status.previous && (
          <div className="settings-row">
            <span>직전 상태: {fmtIso(status.previous.at) ?? '시각 모름'}에 보관(14일 뒤 PC를 다시 시작한 다음 자동으로 지웁니다).</span>
            <button type="button" className="btn" disabled={busy} onClick={() => { void run(() => backup.revert()); }}>되돌리기</button>
            <button type="button" className="btn" disabled={busy} onClick={() => { void run(() => backup.discardPrevious()); }}>지우기</button>
          </div>
        )}
      </div>

      {encrypted && (prepared.length > 0 || recovery.length > 0) && (
        <div className="settings-section modal-section pattern-surface">
          <div className="settings-section-title">남은 데이터</div>
          <div className="settings-help-text">가져오기를 준비하다 끝났거나 정본으로 열 수 없는 데이터입니다. 프로그램이 스스로 고르지 않습니다.</div>
          {prepared.map((p) => (
            <div key={`p${p.gen}`} className="settings-row">
              <span>준비해 둔 가져오기: {p.fileName ?? '이름 없음'}{fmtDate(p.preparedAt) ? ` (${fmtDate(p.preparedAt)})` : ''}</span>
              <button type="button" className="btn" disabled={busy} onClick={() => { void run(() => backup.openPrepared({ gen: p.gen, fileName: p.fileName, counts: p.counts })); }}>이 데이터로 열기</button>
              <button type="button" className="btn" disabled={busy} onClick={() => { void run(() => backup.discardGeneration(p.gen)); }}>지우기</button>
            </div>
          ))}
          {recovery.map((r) => (
            <div key={`r${r.gen}`}>
              <div className="settings-row">
                <span>복구 원천 {r.gen}번 — 항목을 하나씩 지금 데이터에 새 저장 목록으로 들일 수 있습니다.</span>
                <button type="button" className="btn" disabled={busy} onClick={() => { void run(() => backup.discardGeneration(r.gen)); }}>모두 지우기</button>
              </div>
              <ul className="settings-list">
                {r.items.filter((i) => i.recoverable).map((i) => (
                  <li key={`${i.kind}/${i.id ?? ''}`}>
                    <span>{KIND_LABEL[i.kind] ?? i.kind}{i.label ? ` ${i.label}` : i.id ? ` ${i.id}` : ''}</span>
                    <button type="button" className="btn btn-sm" disabled={busy} onClick={() => { void run(() => backup.recoverItem(r.gen, i.kind, i.id)); }}>들이기</button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {password && (
        <BackupPasswordDialog
          mode={password}
          onCancel={() => setPassword(null)}
          onSubmit={(pw) => {
            const which = password;
            setPassword(null);
            void run(() => (which === 'export' ? backup.exportBackup(pw) : backup.importBackup(pw)));
          }}
        />
      )}
    </>
  );
}
