// 백업 비밀번호 창(REFACTORING_ROADMAP Phase 3 P3-28b — 구간 B 계획 8절 · 9절 · 사용자 결정 A).
// 내보내기: 10자 이상(조합 규칙 없음) · 두 번 입력 · "잊으면 복구할 수 없음" 확인. 가져오기: 한 번 입력(길이는 파일이 정한다).
// 비밀번호는 이 창의 상태에만 두고 넘긴 뒤 비운다(저장하지 않는다). 문구는 초안 — R3b 설치본 점검 때 확인한다.
import { useState } from 'react';
import type { FormEvent } from 'react';

export const MIN_BACKUP_PASSWORD_LENGTH = 10;
const length = (s: string) => [...s].length;

export function BackupPasswordDialog({ mode, onSubmit, onCancel }: {
  mode: 'export' | 'import';
  onSubmit: (password: string) => void;
  onCancel: () => void;
}) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [understood, setUnderstood] = useState(false);
  const isExport = mode === 'export';
  const tooShort = isExport && length(password) < MIN_BACKUP_PASSWORD_LENGTH;
  const mismatch = isExport && again !== password;
  const canSubmit = password.length > 0 && (!isExport || (!tooShort && !mismatch && understood));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    const p = password;
    setPassword('');
    setAgain('');
    onSubmit(p);
  };

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <form className="modal" role="dialog" aria-label={isExport ? '백업 비밀번호 정하기' : '백업 비밀번호 입력'} onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="modal-section-header">
          <h2>{isExport ? '백업 비밀번호 정하기' : '백업 비밀번호 입력'}</h2>
        </div>
        <div className="settings-section modal-section">
          <div className="settings-row">
            <label htmlFor="backup-password">비밀번호</label>
            <input id="backup-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
          </div>
          {isExport && (
            <>
              <div className="settings-row">
                <label htmlFor="backup-password-again">비밀번호 다시 입력</label>
                <input id="backup-password-again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
              </div>
              <div className="settings-help-text">
                {tooShort ? `${MIN_BACKUP_PASSWORD_LENGTH}자 이상으로 정해 주세요.` : mismatch && again ? '두 비밀번호가 같지 않습니다.' : '백업 파일을 열 때 이 비밀번호가 필요합니다.'}
              </div>
              <label className="settings-row">
                <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
                <span>비밀번호를 잊으면 이 백업을 열 수 없고 되찾을 방법이 없다는 것을 확인했습니다.</span>
              </label>
            </>
          )}
          {!isExport && <div className="settings-help-text">백업을 만들 때 정한 비밀번호를 입력해 주세요.</div>}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>취소</button>
          <button type="submit" className="btn btn-primary" disabled={!canSubmit}>{isExport ? '백업 만들기' : '다음'}</button>
        </div>
      </form>
    </div>
  );
}
