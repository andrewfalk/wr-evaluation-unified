import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getAllModules, getModule } from '../modules/registry';
import { isPatientComplete } from '../utils/patientCompletion';
import { formatBirthDate } from '../utils/data';
import { isRedactedPatientRecord } from '../services/patientRecords';
import { canDeletePatient } from '../utils/patientOwnership';
import { getDoctorOptionsFromRoster } from '../utils/dashboardStats';
import { toLocalDateString } from '../utils/common';

import { hasIntranetSession } from '../../platform/dataMode';
const DEFAULT_SORT_DIRECTION = {
  default: 'asc',
  name: 'asc',
  patientNo: 'asc',
  birthDate: 'asc',
  registrationDate: 'desc',
  evaluationDate: 'desc',
};

const ADVANCED_FILTER_DEFAULTS = {
  moduleFilter: 'all',
  jobFilter: '',
  registrationFrom: '',
  registrationTo: '',
  completionFrom: '',
  completionTo: '',
};

const DATE_INPUT_MIN = '1900-01-01';
const DATE_INPUT_MAX = '2099-12-31';

function formatShortDate(value) {
  return toLocalDateString(value) || '-';
}

function normalizeWarningText(value) {
  return String(value || '').trim();
}

function getPatientIdentityKey(patient) {
  if (isRedactedPatientRecord(patient)) return null;
  const shared = patient?.data?.shared || {};
  const patientNo = normalizeWarningText(shared.patientNo);
  const birthDate = normalizeWarningText(shared.birthDate).slice(0, 10);
  if (!patientNo || !birthDate) return null;
  return `${patientNo}\u0000${birthDate}`;
}

export function getUnassignedBadgeInfo(patient) {
  const warnings = patient?.sync?.assignmentWarnings || [];
  const tooltipLines = [
    ...warnings.map(w => w.message),
    '관리자 콘솔에서 담당의를 배정하세요.',
  ];
  return { hasWarning: warnings.length > 0, tooltip: tooltipLines.join('\n') };
}

export function buildAssignmentBannerMessage(unassignedCount, scope) {
  if (!unassignedCount) return null;
  // 'all'/'__unassigned__' 이외(내 담당·특정 의사)에서는 미배정 환자가 목록에 없으므로
  // "전체 보기로 전환" 힌트가 유효 — 의사별 필터 도입으로 'mine' 외의 특정 의사 스코프도 포함.
  const hint = (scope !== 'all' && scope !== '__unassigned__')
    ? '전체 보기로 전환하여 확인하세요.'
    : '목록에서 미배정 배지를 확인하세요.';
  return `담당의 배정이 필요한 환자 ${unassignedCount}건이 있습니다. ${hint}`;
}

export function buildPatientNameWarningMap(patients = []) {
  const groups = new Map();

  patients.forEach(patient => {
    const key = getPatientIdentityKey(patient);
    const name = normalizeWarningText(patient?.data?.shared?.name);
    if (!key || !name || !patient?.id) return;

    const group = groups.get(key) || { entries: [], names: new Map() };
    group.entries.push({ id: patient.id, name });
    group.names.set(name.toLocaleLowerCase('ko'), name);
    groups.set(key, group);
  });

  const warnings = new Map();
  groups.forEach(group => {
    if (group.names.size < 2) return;
    group.entries.forEach(entry => {
      const otherName = group.entries.find(candidate => candidate.name !== entry.name)?.name || '';
      warnings.set(entry.id, {
        code: 'PATIENT_NAME_MISMATCH',
        message: 'Same patient number and birth date, but the name differs.',
        existingName: otherName,
        incomingName: entry.name,
      });
    });
  });

  return warnings;
}

function getPatientNameWarning(patient, warningMap) {
  const warnings = Array.isArray(patient?.sync?.warnings) ? patient.sync.warnings : [];
  return warnings.find(warning => warning?.code === 'PATIENT_NAME_MISMATCH')
    || warningMap?.get(patient?.id)
    || null;
}

// 환자 카드 1장(REFACTORING_ROADMAP Phase 2 P2-42, 트랙 P P-3). 입력 1글자에 목록 전체(500명이면 카드 500장)가 다시 그려지던 것을
// 줄이려고 memo로 뺐다 — 바뀐 환자(객체 참조)·활성 여부·선택 여부·이름 경고 문자열·범위·세션이 같으면 다시 그리지 않는다.
// 출력 DOM은 옮기기 전 목록 안의 카드와 같다. 콜백은 PatientSidebar가 최신 값을 가리키는 고정 참조로 넘긴다(옛 콜백 호출 없음).
/**
 * @typedef {object} PatientCardProps
 * @property {any} patient
 * @property {number} index
 * @property {boolean} isActive
 * @property {boolean} isChecked
 * @property {string} [nameWarningExisting]
 * @property {string} [nameWarningIncoming]
 * @property {boolean} hasNameWarning
 * @property {string} scope
 * @property {any} session
 * @property {(id: string) => void} onSwitch
 * @property {(id: string) => void} onToggleSelect
 * @property {(id: string) => void} onResolve
 * @property {(id: string) => void} onRemove
 */
const PatientCard = memo(/** @param {PatientCardProps} props */ function PatientCard({
  patient: p, index, isActive, isChecked, nameWarningExisting, nameWarningIncoming, hasNameWarning,
  scope, session, onSwitch, onToggleSelect, onResolve, onRemove,
}) {
  const isRedacted = isRedactedPatientRecord(p);
  const pModules = p.data?.activeModules || [];
  const isComplete = !isRedacted && isPatientComplete(p);
  const patientName = isRedacted ? '삭제된 환자' : (p.data?.shared?.name || `환자 #${index + 1}`);
  const patientNo = p.data?.shared?.patientNo || '';
  const registrationDate = formatShortDate(p.createdAt || p._savedAt);
  const evaluationDate = formatShortDate(p.data?.shared?.evaluationDate);
  const primaryDiagnosis = isRedacted ? '개인정보 삭제됨' : (p.data?.shared?.diagnoses?.[0]?.name || '-');
  const hasConflict = p.sync?.syncStatus === 'conflict';
  const conflictKind = p.sync?.conflict?.kind || 'conflict';
  const nameWarningTitle = hasNameWarning
    ? `같은 등록번호와 생년월일의 기존 이름(${nameWarningExisting || '-'})과 현재 이름(${nameWarningIncoming || patientName})이 다릅니다. 개명 또는 입력 오류인지 확인하세요.`
    : '';

  return (
    <div className={`patient-item ${isActive ? 'active' : ''} ${hasConflict ? 'conflict' : ''} ${isRedacted ? 'redacted' : ''}`} onClick={() => onSwitch(p.id)}>
      <div className="patient-item-grid">
        <div className="patient-item-select">
          <input
            type="checkbox"
            checked={isChecked}
            onClick={e => e.stopPropagation()}
            onChange={() => onToggleSelect(p.id)}
          />
        </div>
        <div className="patient-item-content">
          <div className="patient-item-top">
            <div className="patient-item-name-row">
              <span className="patient-item-title">{patientName}</span>
              {patientNo && <span className="patient-no">#{patientNo}</span>}
              {isRedacted && <span className="patient-sync-badge patient-sync-badge-redacted">삭제됨</span>}
              {hasConflict && <span className="patient-sync-badge">{conflictKind}</span>}
              {hasNameWarning && <span className="patient-sync-badge patient-sync-badge-warning" title={nameWarningTitle}>이름 확인</span>}
              {scope === 'all' && hasIntranetSession(session) && p.assignedDoctorUserId === null && (() => {
                const { hasWarning, tooltip } = getUnassignedBadgeInfo(p);
                return (
                  <span
                    className={`patient-unassigned-badge${hasWarning ? ' patient-unassigned-badge--warning' : ''}`}
                    title={tooltip}
                  >미배정</span>
                );
              })()}
              {scope === 'all' && hasIntranetSession(session) && p.assignedDoctorUserId && p.assignedDoctorUserId !== session?.user?.id && (
                <span className="patient-others-badge">타 담당</span>
              )}
              <div className="patient-item-modules">
                {pModules.map(mId => {
                  const mod = getModule(mId);
                  return <span key={mId} className="module-badge" title={mod?.name}>{mod?.icon || '?'}</span>;
                })}
              </div>
            </div>
            <span className={isRedacted ? 'status-dot redacted' : (isComplete ? 'status-dot complete' : 'status-dot')} title={isRedacted ? '삭제된 환자' : (isComplete ? '완료' : '미완료')}>{isRedacted ? '삭제' : '●'}</span>
          </div>
          <div className="patient-item-info patient-item-meta">
            <span>{formatBirthDate(p.data?.shared?.birthDate)}</span>
            <span className="patient-item-divider">•</span>
            <span className="patient-item-diagnosis">{primaryDiagnosis}</span>
          </div>
          <div className="patient-item-dates">
            <span>등록 {registrationDate}</span>
            <span>완료 {evaluationDate}</span>
          </div>
          <div className="patient-item-actions">
            {hasConflict && (
              <button className="btn btn-info btn-xs" onClick={e => { e.stopPropagation(); onResolve(p.id); }}>Resolve</button>
            )}
            {canDeletePatient(p, session) && (
              <button className="btn btn-danger btn-xs" onClick={e => { e.stopPropagation(); onRemove(p.id); }}>삭제</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

function JobFilterCombobox({ patients, value, onChange }) {
  const [showList, setShowList] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef(null);
  const itemRefs = useRef([]);

  const allJobNames = useMemo(() => {
    const names = new Set();
    patients.forEach(p => {
      (p.data?.shared?.jobs || []).forEach(j => {
        const n = (j.jobName || '').trim();
        if (n) names.add(n);
      });
    });
    return [...names].sort((a, b) => a.localeCompare(b, 'ko'));
  }, [patients]);

  const suggestions = useMemo(() => {
    if (!value.trim()) return [];
    const q = value.trim().toLowerCase();
    return allJobNames.filter(n => n.toLowerCase().includes(q)).slice(0, 10);
  }, [allJobNames, value]);

  useEffect(() => {
    const handleClick = e => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setShowList(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  useEffect(() => {
    if (activeIndex >= 0) itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const handleChange = e => {
    onChange(e.target.value);
    setActiveIndex(-1);
    setShowList(true);
  };

  const handleKeyDown = e => {
    if (!showList || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(i => Math.min(i + 1, suggestions.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(i => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && activeIndex >= 0) {
      e.preventDefault();
      onChange(suggestions[activeIndex]);
      setShowList(false);
      setActiveIndex(-1);
    } else if (e.key === 'Escape') {
      setShowList(false);
      setActiveIndex(-1);
    }
  };

  const visible = showList && suggestions.length > 0;

  return (
    <div className="search-container" ref={containerRef}>
      <input
        type="search"
        placeholder="직종명 입력..."
        value={value}
        onChange={handleChange}
        onFocus={() => { if (suggestions.length) setShowList(true); }}
        onKeyDown={handleKeyDown}
        aria-autocomplete="list"
        aria-expanded={visible}
      />
      {visible && (
        <div className="search-results">
          {suggestions.map((name, i) => (
            <div
              key={name}
              ref={el => { itemRefs.current[i] = el; }}
              className={`search-item${i === activeIndex ? ' is-active' : ''}`}
              onMouseEnter={() => setActiveIndex(i)}
              onClick={() => { onChange(name); setShowList(false); setActiveIndex(-1); }}
            >
              <div className="search-item-name">{name}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function PatientSidebar({
  showSidebar,
  onClose,
  patients,
  displayPatients,
  activeId,
  filters,
  setFilters,
  selectedIds,
  setSelectedIds,
  onAddPatient,
  onShowBatchImport,
  onSwitchPatient,
  onRemovePatient,
  onRemoveSelectedPatients,
  onResolveConflict,
  scope = 'mine',
  onScopeChange,
  doctorRoster = { doctors: [], unassignedCount: 0 },
  session,
  serverUnassignedCount = null,
}) {
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const allModules = useMemo(() => getAllModules(), []);
  const nameWarningMap = useMemo(() => buildPatientNameWarningMap(patients), [patients]);
  // 카드 번호("환자 #N")용 원래 순번 — 카드마다 patients.indexOf(O(n), 목록 전체 O(n²)) 하던 것을 렌더당 한 번(P2-42).
  const indexById = useMemo(() => new Map(patients.map((p, i) => [p, i])), [patients]);
  // 카드에 넘기는 콜백은 고정 참조 — 부모의 콜백(onSwitchPatient 등)은 목록이 바뀔 때마다 새로 만들어져 memo를 깨므로, 최신 값을
  // ref에 두고 그것을 부른다(커밋마다 갱신 — 옛 콜백을 부르지 않는다).
  const cardHandlersRef = useRef({ onSwitchPatient, onRemovePatient, onResolveConflict });
  useLayoutEffect(() => { cardHandlersRef.current = { onSwitchPatient, onRemovePatient, onResolveConflict }; });
  const onCardSwitch = useCallback((id) => { cardHandlersRef.current.onSwitchPatient(id); }, []);
  const onCardRemove = useCallback((id) => { cardHandlersRef.current.onRemovePatient(id); }, []);
  const onCardResolve = useCallback((id) => { cardHandlersRef.current.onResolveConflict?.(id); }, []);
  const onCardToggleSelect = useCallback((id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, [setSelectedIds]);
  const canUseMineScope = session?.user?.role === 'doctor';
  const { options: doctorOptions, myCount } = useMemo(
    () => getDoctorOptionsFromRoster(doctorRoster, { currentUserId: session?.user?.id }),
    [doctorRoster, session?.user?.id]
  );

  const {
    searchQuery = '',
    statusFilter = 'all',
    moduleFilter = 'all',
    jobFilter = '', // P2-28: 직종 필터 "전체" = ''(usePatientList와 같은 값 — 예전 'all'은 고급 필터 1개 활성으로 셌다)
    registrationFrom = '',
    registrationTo = '',
    completionFrom = '',
    completionTo = '',
    sortKey = 'default',
    sortDirection = 'asc',
  } = filters || {};

  const updateFilter = (key, value, { keepSelection = false } = {}) => {
    setFilters(prev => ({ ...prev, [key]: value }));
    if (!keepSelection) setSelectedIds(new Set());
  };

  const handleSortKeyChange = (value) => {
    setFilters(prev => ({
      ...prev,
      sortKey: value,
      sortDirection: DEFAULT_SORT_DIRECTION[value] || 'asc',
    }));
  };

  const toggleSortDirection = () => {
    updateFilter('sortDirection', sortDirection === 'desc' ? 'asc' : 'desc', { keepSelection: true });
  };

  const resetAdvancedFilters = () => {
    setFilters(prev => ({ ...prev, ...ADVANCED_FILTER_DEFAULTS }));
    setSelectedIds(new Set());
  };

  const activeAdvancedFilterCount = [
    moduleFilter !== 'all',
    Boolean(jobFilter.trim()),
    Boolean(registrationFrom),
    Boolean(registrationTo),
    Boolean(completionFrom),
    Boolean(completionTo),
  ].filter(Boolean).length;

  const hasVisibleFilter = searchQuery.trim() || statusFilter !== 'all' || activeAdvancedFilterCount > 0;

  return (
    <>
      {showSidebar && <div className="sidebar-overlay" onClick={onClose} />}

      <div className={`sidebar ${showSidebar ? 'sidebar-open' : ''}`}>
        <div className="sidebar-header">
          <h2>환자 목록 ({hasVisibleFilter ? `${displayPatients.length}/${patients.length}` : patients.length})</h2>
          <div className="sidebar-actions">
            <button className="btn btn-primary btn-sm" onClick={onAddPatient} title="새 환자 추가">+ 추가</button>
            <button className="btn btn-info btn-sm" onClick={onShowBatchImport} title="엑셀 일괄입력">일괄</button>
          </div>
        </div>

        <div className="sidebar-filter">
          {hasIntranetSession(session) && (
            <select
              className="patient-scope-select patient-scope-select--sidebar"
              value={scope}
              onChange={e => onScopeChange?.(e.target.value)}
              aria-label="담당 의사별 환자 필터"
            >
              {canUseMineScope && <option value="mine">{`내 담당 (${myCount}명)`}</option>}
              <option value="all">전체 환자</option>
              {doctorOptions.map(o => (
                <option key={o.key} value={o.key}>{`${o.label} (${o.count}명)`}</option>
              ))}
              {/* roster 미로드 시점에 scope가 아직 옵션에 없으면 select 공백을 방지하는 폴백 */}
              {scope !== 'all' && scope !== 'mine' && !doctorOptions.some(o => o.key === scope) && (
                <option value={scope} hidden>불러오는 중…</option>
              )}
            </select>
          )}

          <input
            type="search"
            placeholder="검색..."
            title="이름, 등록번호, 진단, 직종 검색"
            value={searchQuery}
            onChange={e => updateFilter('searchQuery', e.target.value)}
          />

          <div className="sidebar-selection-row">
            <input
              type="checkbox"
              checked={displayPatients.length > 0 && displayPatients.every(p => selectedIds.has(p.id))}
              onChange={e => {
                setSelectedIds(prev => {
                  const next = new Set(prev);
                  displayPatients.forEach(p => e.target.checked ? next.add(p.id) : next.delete(p.id));
                  return next;
                });
              }}
            />
            <span className="sidebar-selection-label">전체선택{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}</span>
            {selectedIds.size > 0 && (() => {
              // 선택된 환자 전체에 대해 권한 검사 (필터로 가려진 항목 포함하려 patients 전체 기준)
              const selected = patients.filter(p => selectedIds.has(p.id));
              const allDeletable = selected.length > 0 && selected.every(p => canDeletePatient(p, session));
              return (
                <button
                  className="btn btn-danger btn-xs sidebar-selection-delete"
                  onClick={onRemoveSelectedPatients}
                  disabled={!allDeletable}
                  title={allDeletable ? undefined : '선택 항목 중 권한 없는 환자가 있습니다'}
                >
                  삭제
                </button>
              );
            })()}
          </div>

          <div className="sidebar-filter-row">
            <select value={statusFilter} onChange={e => updateFilter('statusFilter', e.target.value)}>
              <option value="all">전체</option>
              <option value="complete">완료</option>
              <option value="incomplete">미완료</option>
            </select>
            <select value={sortKey} onChange={e => handleSortKeyChange(e.target.value)}>
              <option value="default">입력순</option>
              <option value="name">이름순</option>
              <option value="patientNo">등록번호순</option>
              <option value="birthDate">생년월일순</option>
              <option value="registrationDate">등록일순</option>
              <option value="evaluationDate">완료일순</option>
            </select>
            <button
              type="button"
              className="sort-dir-btn"
              onClick={toggleSortDirection}
              title={sortDirection === 'desc' ? '내림차순' : '오름차순'}
            >
              {sortDirection === 'desc' ? '▼' : '▲'}
            </button>
          </div>

          <button
            type="button"
            className="filter-toggle-btn"
            onClick={() => setShowAdvancedFilters(v => !v)}
          >
            필터 {showAdvancedFilters ? '▲' : '▼'}
            {activeAdvancedFilterCount > 0 && <span className="active-filter-badge">{activeAdvancedFilterCount}</span>}
          </button>

          {showAdvancedFilters && (
            <div className="sidebar-filter-advanced">
              <label className="sidebar-filter-field">
                <span>모듈</span>
                <select value={moduleFilter} onChange={e => updateFilter('moduleFilter', e.target.value)}>
                  <option value="all">전체 모듈</option>
                  {allModules.map(module => (
                    <option key={module.id} value={module.id}>{module.name}</option>
                  ))}
                </select>
              </label>

              <div className="sidebar-filter-field">
                <span>직종</span>
                <JobFilterCombobox
                  patients={patients}
                  value={jobFilter}
                  onChange={v => updateFilter('jobFilter', v)}
                />
              </div>

              <div className="sidebar-date-filter">
                <span>등록일</span>
                <div className="sidebar-date-row">
                  <input type="date" min={DATE_INPUT_MIN} max={DATE_INPUT_MAX} value={registrationFrom} onChange={e => updateFilter('registrationFrom', e.target.value)} />
                  <input type="date" min={DATE_INPUT_MIN} max={DATE_INPUT_MAX} value={registrationTo} onChange={e => updateFilter('registrationTo', e.target.value)} />
                </div>
              </div>

              <div className="sidebar-date-filter">
                <span>완료일</span>
                <div className="sidebar-date-row">
                  <input type="date" min={DATE_INPUT_MIN} max={DATE_INPUT_MAX} value={completionFrom} onChange={e => updateFilter('completionFrom', e.target.value)} />
                  <input type="date" min={DATE_INPUT_MIN} max={DATE_INPUT_MAX} value={completionTo} onChange={e => updateFilter('completionTo', e.target.value)} />
                </div>
              </div>

              <button type="button" className="btn btn-secondary btn-xs" onClick={resetAdvancedFilters}>필터 초기화</button>
            </div>
          )}
        </div>

        {hasIntranetSession(session) && (() => {
          const count = typeof serverUnassignedCount === 'number'
            ? serverUnassignedCount
            : patients.filter(p => p.redacted !== true && p.assignedDoctorUserId === null).length;
          const msg = buildAssignmentBannerMessage(count, scope);
          return msg ? <div className="patient-assignment-banner">{msg}</div> : null;
        })()}

        <div className="patient-list">
          {displayPatients.map(p => {
            const nameWarning = getPatientNameWarning(p, nameWarningMap);
            return (
              <PatientCard
                key={p.id}
                patient={p}
                index={indexById.get(p) ?? -1}
                isActive={p.id === activeId}
                isChecked={selectedIds.has(p.id)}
                hasNameWarning={!!nameWarning}
                nameWarningExisting={nameWarning?.existingName}
                nameWarningIncoming={nameWarning?.incomingName}
                scope={scope}
                session={session}
                onSwitch={onCardSwitch}
                onToggleSelect={onCardToggleSelect}
                onResolve={onCardResolve}
                onRemove={onCardRemove}
              />
            );
          })}
        </div>
      </div>
    </>
  );
}
