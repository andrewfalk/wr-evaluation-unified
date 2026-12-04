import { PresetsSection } from './PresetsSection';
import { MigrationBlockedItems } from './MigrationBlockedItems';

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function MigrationSummaryRow({ label, count, tone, unit = '명' }) {
  return (
    <div className={`migration-summary-row migration-summary-row--${tone}`}>
      <span className="migration-summary-label">{label}</span>
      <span className="migration-summary-count">{count}{unit}</span>
    </div>
  );
}

function FailedPatientItem({ patient, name }) {
  return (
    <li className="migration-failed-item">
      <span className="migration-failed-name">{name || patient.id}</span>
    </li>
  );
}

const DENIED_REASON_MESSAGES = {
  not_intranet_build: '이 기능은 인트라넷 빌드에서만 사용할 수 있습니다.',
  origin_not_allowed: '허용되지 않은 페이지에서의 요청입니다.',
  not_authenticated: '먼저 로그인해 주세요.',
};

// 셸이 로컬 저장소를 온전하게 읽지 못해 전체를 막은 경우(Phase 3 구간 B 10절 — 일부만 보내지 않는다)
function formatBlocked(err) {
  if (err.reason === 'store_locked') {
    if (err.lockedReason === 'store_busy') {
      return '독립형 프로그램이 이 PC의 로컬 저장소를 쓰고 있어 읽지 않았습니다. 독립형 프로그램을 닫은 뒤 다시 시도해 주세요.';
    }
    return '이 PC의 로컬 저장소가 잠겨 있어 읽지 않았습니다. 독립형 프로그램을 실행해 잠김 화면의 안내를 따른 뒤 다시 시도해 주세요.';
  }
  if (err.reason === 'store_migrating') {
    return '로컬 저장소의 암호화 전환이 끝나지 않아 읽지 않았습니다. 독립형 프로그램을 한 번 실행해 전환을 마친 뒤 다시 시도해 주세요.';
  }
  const n = Array.isArray(err.items) ? err.items.length : 0;
  // 옛 독립형만 있는 PC에는 설정 › 저장 보안 화면이 없다(U1) — 새 독립형 설치본으로 확인하거나 그 파일을 직접 치우는 길을 함께 알린다
  return `확인이 필요한 로컬 항목이${n > 0 ? ` ${n}개` : ''} 있어 서버로 보내지 않았습니다(일부만 보내지 않습니다). 독립형 프로그램의 설정 › 저장 보안에서 확인한 뒤 다시 시도해 주세요. `
    + '예전 독립형만 설치된 PC라면 새 독립형 설치본을 한 번 실행해 확인·정리하거나, 아래 파일을 담당자와 확인해 데이터 폴더 밖으로 옮긴 뒤 다시 시도해 주세요(옮긴 파일은 서버로 보내지 않습니다).';
}

// Compare by name (not instanceof) to be safe across module/bundle boundaries.
function formatMigrationError(err) {
  if (!err) return '알 수 없는 오류';
  if (err.name === 'MigrationShellOutdatedError') {
    return '이 PC의 설치본이 오래되어 로컬 데이터를 안전하게 읽을 수 없습니다. 설치본을 업데이트한 뒤 다시 시도해 주세요.';
  }
  if (err.name === 'MigrationBlockedError') return formatBlocked(err);
  if (err.name === 'MigrationDeniedError') {
    return DENIED_REASON_MESSAGES[err.reason] || `권한 거부: ${err.reason}`;
  }
  if (err.name === 'MigrationReadError') {
    return `로컬 데이터 읽기에 실패했습니다: ${err.detail || err.message || ''}`;
  }
  return `마이그레이션 중 오류가 발생했습니다: ${err.message ?? '알 수 없는 오류'}`;
}

// ---------------------------------------------------------------------------
// Main modal
//
// Migration state (status/result/onStart/onRetry) is owned by App.jsx so that
// failed patients persist across modal open/close cycles.
// onPresetsImported: triggers usePresetManagement.reloadPresets in App.jsx
// ---------------------------------------------------------------------------
export function MigrationReportModal({
  status,
  result,
  onStart,
  onRetry,
  onReset,
  onClose,
  onPresetsImported,
  session,
}) {
  const migrated         = result?.migrated      ?? [];
  const alreadySynced    = result?.alreadySynced ?? [];
  const failed           = result?.failed        ?? [];
  const presetResult     = result?.presetResult;
  const presetFailed     = presetResult?.failed?.length ?? 0;
  const hasPatientFailed = failed.length > 0;
  const hasFailed        = hasPatientFailed || presetFailed > 0;
  const allSucceeded     = status === 'done' && !hasFailed;
  const isEmpty          = status === 'done' && result?.empty === true;

  const handleRetry = () => onRetry(failed.map(f => f.patient));

  // done + 성공만 있는 경우: 닫을 때 state 초기화 (다음 열기 시 idle로 시작)
  // done + 실패 있는 경우: 닫아도 실패 큐 유지 (재오픈 시 결과 화면 유지)
  const handleClose = () => {
    if (allSucceeded) onReset?.();
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={status === 'running' ? undefined : handleClose}>
      <div className="modal migration-modal" onClick={e => e.stopPropagation()}>

        {/* Header */}
        <div className="modal-section-header">
          <div>
            <h2>로컬 데이터 서버 마이그레이션</h2>
            <p className="modal-section-description">
              이 기기의 로컬 환자 데이터를 인트라넷 서버로 이전합니다.
            </p>
          </div>
        </div>

        {/* ── Idle ── */}
        {status === 'idle' && (
          <div className="migration-content">
            <div className="migration-info">
              <p>
                저장된 환자 목록과 자동저장에서 환자 데이터를 수집하여
                인트라넷 서버에 등록합니다.
              </p>
              <ul className="migration-info-list">
                <li>이미 서버에 등록된 환자는 건너뜁니다.</li>
                <li>동일한 환자를 중복 등록하지 않습니다 (멱등 처리).</li>
                <li>실패한 항목은 결과 화면에서 재시도할 수 있습니다.</li>
              </ul>
            </div>
            <PresetsSection onPresetsImported={onPresetsImported} session={session} />
          </div>
        )}

        {/* ── Running ── */}
        {status === 'running' && (
          <div className="migration-content migration-content--centered">
            <div className="migration-spinner" />
            <p className="migration-running-text">마이그레이션 진행 중…</p>
          </div>
        )}

        {/* ── Done: 모은 데이터 없음(서버를 부르지 않았다 — "완료"와 구분) ── */}
        {isEmpty && (
          <div className="migration-content">
            <div className="migration-info">
              <p>이관할 데이터가 없습니다.</p>
              <p className="modal-section-description">
                독립형으로 쓰던 PC라면 독립형 프로그램을 한 번 실행해 데이터가 있는지 확인해 주세요.
              </p>
            </div>
            <PresetsSection onPresetsImported={onPresetsImported} session={session} />
          </div>
        )}

        {/* ── Done ── */}
        {status === 'done' && !isEmpty && (
          <div className="migration-content">
            <div className="migration-summary">
              <MigrationSummaryRow label="서버 등록 완료"     count={migrated.length}      tone="success" />
              <MigrationSummaryRow label="이미 등록됨 (건너뜀)" count={alreadySynced.length} tone="neutral" />
              <MigrationSummaryRow label="실패"               count={failed.length}        tone={hasPatientFailed ? 'error' : 'neutral'} />
            </div>

            {hasPatientFailed && (
              <div className="migration-failed-section">
                <div className="migration-failed-header">
                  실패한 환자 목록
                  <button
                    className="btn btn-secondary btn-sm migration-retry-btn"
                    onClick={handleRetry}
                  >
                    실패 재시도
                  </button>
                </div>
                <ul className="migration-failed-list">
                  {failed.map(({ patient }) => (
                    <FailedPatientItem
                      key={patient.id}
                      patient={patient}
                      name={patient.data?.shared?.name}
                    />
                  ))}
                </ul>
              </div>
            )}

            {presetResult && (
              <div className="migration-summary migration-summary--presets">
                <div className="migration-summary-section-label">프리셋</div>
                <MigrationSummaryRow label="서버 등록 완료"       count={presetResult.migrated} tone="success" unit="개" />
                <MigrationSummaryRow label="이미 등록됨 (건너뜀)" count={presetResult.skipped}  tone="neutral" unit="개" />
                <MigrationSummaryRow label="실패"                 count={presetFailed}          tone={presetFailed > 0 ? 'error' : 'neutral'} unit="개" />
              </div>
            )}

            {allSucceeded && (
              <p className="migration-success-note">
                마이그레이션이 완료되었습니다. 앱을 재시작하면 서버의 환자 목록이 로드됩니다.
              </p>
            )}

            <PresetsSection onPresetsImported={onPresetsImported} session={session} />
          </div>
        )}

        {/* ── Error ── */}
        {status === 'error' && (
          <div className="migration-content">
            <div className="migration-error">
              {formatMigrationError(result?.error)}
            </div>
            {result?.error?.name === 'MigrationBlockedError' && result.error.reason === 'store_unresolved' && (
              <MigrationBlockedItems items={result.error.items} />
            )}
          </div>
        )}

        {/* Actions */}
        <div className="modal-actions">
          {status === 'idle' && (
            <>
              <button className="btn btn-secondary" onClick={handleClose}>취소</button>
              <button className="btn btn-primary" onClick={onStart}>마이그레이션 시작</button>
            </>
          )}
          {status === 'running' && (
            <button className="btn btn-secondary" disabled>진행 중…</button>
          )}
          {(status === 'done' || status === 'error') && (
            <>
              <button className="btn btn-secondary" onClick={handleClose}>닫기</button>
              {/* done + 실패 있을 때: 실패 큐 초기화 후 처음부터 재실행 */}
              {status === 'done' && hasFailed && (
                <button
                  className="btn btn-secondary"
                  onClick={() => { onReset?.(); onStart(); }}
                >
                  새로 실행
                </button>
              )}
              {status === 'error' && (
                <button className="btn btn-primary" onClick={onStart}>다시 시도</button>
              )}
            </>
          )}
        </div>

      </div>
    </div>
  );
}
