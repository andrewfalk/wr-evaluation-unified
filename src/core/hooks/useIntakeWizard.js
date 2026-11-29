import { useState, useCallback, useRef, useEffect } from 'react';
import { getModule } from '../modules/registry';
import { createSharedData } from '../utils/data';
import { createManagedPatient } from '../services/patientRecords';
import { buildSteps } from '../utils/steps';
import { patientTx } from '../state/patientStore/transitions';

import { hasIntranetSession } from '../../platform/dataMode';
export function useIntakeWizard({ settings, session, setPatients, setActiveId, setCurrentStepIndex, setShowHome, videoAnalysisEnabled = false, hasUnsavedAssessmentDraft = false, onBlockedByUnsavedDraft }) {
  const [intakeShared, setIntakeShared] = useState(null);

  const settingsRef = useRef(settings);
  useEffect(() => { settingsRef.current = settings; }, [settings]);

  const handleStartIntake = useCallback(() => {
    // 신규 접수 위자드로 전환하면 현재 작업 화면(AssessmentStep 포함)이 완전히 언마운트된다.
    if (hasUnsavedAssessmentDraft) { onBlockedByUnsavedDraft?.(); return; }
    const s = settingsRef.current;
    const newShared = createSharedData();
    newShared.hospitalName = s.hospitalName;
    newShared.department = s.department;
    // In intranet mode, default to the logged-in user's name so the patient is
    // immediately associated with the right doctor without manual entry.
    const intranetName = hasIntranetSession(session) ? (session?.user?.name || '') : '';
    newShared.doctorName = intranetName || s.doctorName;
    setIntakeShared(newShared);
    setShowHome(false);
  }, [session, setShowHome, hasUnsavedAssessmentDraft, onBlockedByUnsavedDraft]);

  const handleIntakeComplete = (selectedModuleIds) => {
    const modulesData = {};
    for (const moduleId of selectedModuleIds) {
      const mod = getModule(moduleId);
      if (mod?.createModuleData) modulesData[moduleId] = mod.createModuleData();
    }
    const p = createManagedPatient(selectedModuleIds, modulesData, { session });
    p.data.shared = { ...intakeShared };
    setPatients(patientTx.appended({ patients: [p] }));
    setActiveId(p.id);
    const newSteps = buildSteps(selectedModuleIds, { videoAnalysisEnabled });
    const firstModuleIdx = newSteps.findIndex(s => s.group !== 'shared');
    setCurrentStepIndex(firstModuleIdx >= 0 ? firstModuleIdx : 0);
    setIntakeShared(null);
  };

  return {
    intakeShared,
    setIntakeShared,
    handleStartIntake,
    handleIntakeComplete,
  };
}
