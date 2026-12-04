import { useState, useCallback, useEffect } from 'react';
import { loadAllPresets, normalizeBuiltinPreset, saveCustomPreset, deleteCustomPreset, getPresetCategory, getPresetDescription } from '../services/presetRepository';
import { getModule } from '../modules/registry';
import { patientTx } from '../state/patientStore/transitions';
import { showAlert, showConfirm } from '../../platform/dialogs';
import { storeBlockedCode, storeBlockedMessage } from '../storage/storeBlocked';
import { useGuardedDialogs } from '../../app/useWorkspaceLifetime';
import { FALLBACK_PRESETS } from '../presets/fallbackPresets';
import { LOCAL_DATA_STALE_MESSAGE, isLocalDataStaleError } from '../storage/localDataGate';

// App.jsx가 canEditPatient(담당의/admin) AND 락 보유 여부(다른 사용자가 편집 중이면 false)를
// 합성해 넘긴다. 프리셋 모달은 StepContent의 read-only 이벤트 차단 바깥에서 열리므로, 담당의
// 권한만으로는 "모달이 열려있는 동안 락을 상실"하는 레이스를 못 막는다 — 이 값을 그대로 신뢰한다.
// modalSlots(선택): 프리셋 모달 3칸을 호출부(App의 useModalState — P2-30, 모달 키별 맵)가 들고 있으면 그것을 쓴다.
// 없으면 예전처럼 이 훅이 직접 들고 있다(단독 테스트·다른 호출부 호환). 훅 규칙상 내부 useState는 항상 부른다.
export function usePresetManagement({ activeId, activeModules, session, setPatients, canMutateActivePatient = true, modalSlots = null }) {
  // 화면 수명(계정 전환 수정 AS-4) — 화면이 내려간 뒤에는 기다리던 저장·삭제 뒤의 알림·확인창을 띄우지 않는다.
  const { alertAlive, confirmAlive } = useGuardedDialogs(showAlert, showConfirm);
  const [presets, setPresets] = useState([]);
  const [presetMeta, setPresetMeta] = useState(null);
  const [presetError, setPresetError] = useState(null);
  const [ownPresetModalJobId, setOwnPresetModalJobId] = useState(null);
  const [ownPresetEditingPreset, setOwnPresetEditingPreset] = useState(null);
  const [ownPresetBrowseJobId, setOwnPresetBrowseJobId] = useState(null);
  const presetModalJobId = modalSlots ? modalSlots.presetModalJobId : ownPresetModalJobId;
  const setPresetModalJobId = modalSlots ? modalSlots.setPresetModalJobId : setOwnPresetModalJobId;
  const presetEditingPreset = modalSlots ? modalSlots.presetEditingPreset : ownPresetEditingPreset;
  const setPresetEditingPreset = modalSlots ? modalSlots.setPresetEditingPreset : setOwnPresetEditingPreset;
  const presetBrowseJobId = modalSlots ? modalSlots.presetBrowseJobId : ownPresetBrowseJobId;
  const setPresetBrowseJobId = modalSlots ? modalSlots.setPresetBrowseJobId : setOwnPresetBrowseJobId;

  const reloadPresets = useCallback(async () => {
    try {
      const { merged, builtinCount, customCount } = await loadAllPresets(session);
      setPresets(merged);
      setPresetMeta({ count: merged.length, builtinCount, customCount });
      setPresetError(null);
    } catch {
      const fallback = FALLBACK_PRESETS.map(normalizeBuiltinPreset);
      setPresets(fallback);
      setPresetMeta({ count: fallback.length, builtinCount: fallback.length, customCount: 0 });
      setPresetError('Preset 파일 로드 실패');
    }
  }, [session]);

  useEffect(() => { reloadPresets(); }, [reloadPresets]);

  const formatModuleNames = useCallback((moduleIds = []) => (
    moduleIds.map(moduleId => getModule(moduleId)?.name || moduleId).join(', ')
  ), []);

  const handlePresetSelect = useCallback(async (jobId, preset) => {
    // 1차 방어: 담당의가 아니거나(canEditPatient) 다른 사용자가 편집 중/락 상실(락 보유)이면
    // 적용하지 않는다. 프리셋 모달은 StepContent의 read-only 이벤트 차단 바깥에서 열리므로,
    // "모달이 열려있는 동안 락을 상실"하는 레이스는 이 함수가 매번 최신 canMutateActivePatient
    // 클로저로 재생성되는 데 의존해 잡는다(모달이 열려도 렌더는 계속되므로 최신값을 받음).
    // StepContent의 UI 차단(클릭/키보드)이 정상 흐름에서 이 함수 호출 자체를 막지만, 여기
    // 도달했다면(우회 경로) 조용히 무시하지 않고 거짓 성공 알림 없이 명확히 알린다.
    if (!canMutateActivePatient) {
      await alertAlive('담당 의사가 아니거나 다른 사용자가 편집 중이어서 프리셋을 적용할 수 없습니다.');
      return;
    }

    const applicableModuleIds = (activeModules || []).filter(moduleId => {
      const mod = getModule(moduleId);
      return mod?.presetConfig?.applyToModule && preset.modules?.[moduleId];
    });

    setPatients(patientTx.dataEdited({
      // 2차 방어: 초입 검사와 setState 실행 사이의 레이스(그 사이 환자 전환 등) 대비 — 거짓이면 아무 환자도 바꾸지 않는다.
      id: canMutateActivePatient ? activeId : null,
      edit: data => {
        const newModules = { ...data.modules };
        for (const moduleId of (data.activeModules || [])) {
          const mod = getModule(moduleId);
          const presetModuleData = preset.modules?.[moduleId];
          if (mod?.presetConfig?.applyToModule && presetModuleData) {
            newModules[moduleId] = mod.presetConfig.applyToModule(
              newModules[moduleId] || mod.createModuleData(),
              jobId,
              presetModuleData
            );
          }
        }
        return { ...data, modules: newModules };
      },
      session,
    }));
    if (applicableModuleIds.length > 0) {
      await alertAlive(`프리셋 "${preset.jobName}"이 적용되었습니다.\n적용 모듈: ${formatModuleNames(applicableModuleIds)}`);
    } else {
      await alertAlive(`프리셋 "${preset.jobName}"을 선택했지만 현재 활성 모듈과 겹치는 저장 데이터가 없습니다.`);
    }
  }, [activeId, activeModules, formatModuleNames, session, setPatients, canMutateActivePatient, alertAlive]);

  const handleSaveCustomPreset = useCallback(async (preset, feedback = {}) => {
    let savedPreset;
    try {
      savedPreset = await saveCustomPreset(preset, { replaceModules: feedback.replaceModules }, session);
    } catch (error) {
      const blocked = storeBlockedCode(error); // 독립형 저장소의 쓰기 거부(P3-24a) — 사유를 알리고 창은 그대로 둔다
      if (blocked) { await alertAlive(storeBlockedMessage(blocked)); return; }
      if (!isLocalDataStaleError(error)) throw error;
      await alertAlive(LOCAL_DATA_STALE_MESSAGE); // 다른 탭이 이 브라우저의 데이터를 삭제했다(게이트 D)
      return;
    }
    await reloadPresets();
    setPresetModalJobId(null);
    setPresetEditingPreset(null);
    const presetLabel = savedPreset.description
      ? `${savedPreset.jobName} / ${savedPreset.category} / ${savedPreset.description}`
      : `${savedPreset.jobName} / ${savedPreset.category}`;

    if (feedback.isUpdate) {
      const removedModulesLine = feedback.removedModuleIds?.length
        ? `\n제거된 모듈: ${formatModuleNames(feedback.removedModuleIds)}`
        : '';
      await alertAlive(
        `기존 프리셋 업데이트 완료\n프리셋: ${presetLabel}\n기존 모듈: ${formatModuleNames(feedback.existingModuleIds)}\n이번 저장 모듈: ${formatModuleNames(feedback.selectedModuleIds)}\n저장 후 모듈: ${formatModuleNames(feedback.mergedModuleIds)}${removedModulesLine}`
      );
      return;
    }
    await alertAlive(
      `새 프리셋 저장 완료\n프리셋: ${presetLabel}\n저장 모듈: ${formatModuleNames(feedback.selectedModuleIds || Object.keys(savedPreset.modules || {}))}`
    );
  }, [formatModuleNames, reloadPresets, session, alertAlive]);

  const closePresetManageModal = useCallback(() => {
    if (presetEditingPreset && presetModalJobId) {
      setPresetBrowseJobId(presetModalJobId);
    }
    setPresetModalJobId(null);
    setPresetEditingPreset(null);
  }, [presetEditingPreset, presetModalJobId]);

  const handleDeleteCustomPreset = useCallback(async (presetOrId) => {
    const preset =
      presetOrId && typeof presetOrId === 'object'
        ? presetOrId
        : presets.find(item => (item._customId || item.id) === presetOrId);
    const id = preset?._customId || preset?.id || presetOrId;
    if (!id) return false;
    const revision = preset?._customRevision ?? preset?.revision ?? null;

    const label = preset?.jobName
      ? getPresetDescription(preset)
        ? `${preset.jobName} / ${getPresetCategory(preset)} / ${getPresetDescription(preset)}`
        : `${preset.jobName} / ${getPresetCategory(preset)}`
      : null;

    const confirmed = await confirmAlive(
      label ? `"${label}" 프리셋을 삭제하시겠습니까?` : '이 프리셋을 삭제하시겠습니까?'
    );
    if (!confirmed) return false;

    try {
      await deleteCustomPreset(id, session, revision);
    } catch (error) {
      const blocked = storeBlockedCode(error);
      if (blocked) { await alertAlive(storeBlockedMessage(blocked)); return false; }
      if (!isLocalDataStaleError(error)) throw error;
      await alertAlive(LOCAL_DATA_STALE_MESSAGE);
      return false;
    }
    await reloadPresets();
    return true;
  }, [presets, reloadPresets, session, confirmAlive, alertAlive]);

  return {
    presets,
    presetMeta,
    presetError,
    presetModalJobId,
    presetEditingPreset,
    presetBrowseJobId,
    setPresetModalJobId,
    setPresetEditingPreset,
    setPresetBrowseJobId,
    reloadPresets,
    handlePresetSelect,
    handleSaveCustomPreset,
    closePresetManageModal,
    handleDeleteCustomPreset,
  };
}
