// 이전 직후 1회 백업 안내(REFACTORING_ROADMAP Phase 3 P3-28b — 구간 B 계획 9절 · 사용자 결정 3). 셸 상태의 backupPromptPending일 때만
// 작업 화면 머리글 아래에 [지금 백업][나중에]. "봤음"은 셸 쪽에 둔다(나중에 → backup-prompt-dismiss, 백업을 만들면 셸이 끈다).
// 문구는 초안 — R3b 설치본 점검 때 사용자가 확인한다.
import { useState } from 'react';
import { BackupPasswordDialog } from '../core/components/settings/BackupPasswordDialog';
import type { StandaloneBackupActions } from '../core/components/settings/types';

export function BackupPromptBanner({ pending, backup }: {
  pending: boolean;
  backup: (Pick<StandaloneBackupActions, 'exportBackup'> & { dismissPrompt: () => Promise<unknown> }) | null;
}) {
  const [asking, setAsking] = useState(false);
  const [hidden, setHidden] = useState(false);
  if (!pending || !backup || hidden) return null;
  return (
    <>
      <div className="sync-status-banner" role="status">
        <span>이 PC의 데이터를 암호화해 옮겼습니다. PC가 고장 나거나 바뀌면 되찾을 수 없으니 백업 파일을 만들어 두세요.</span>
        <button type="button" className="btn btn-sm" onClick={() => setAsking(true)}>지금 백업</button>
        <button type="button" className="btn btn-sm" onClick={() => { setHidden(true); void backup.dismissPrompt(); }}>나중에</button>
      </div>
      {asking && (
        <BackupPasswordDialog
          mode="export"
          onCancel={() => setAsking(false)}
          onSubmit={(pw) => { setAsking(false); void backup.exportBackup(pw); }}
        />
      )}
    </>
  );
}
