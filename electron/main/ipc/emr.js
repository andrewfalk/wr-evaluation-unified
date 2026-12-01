'use strict';
// electron/main/ipc/emr.js — EMR 3채널(직접입력 · 진료기록 추출 · 다학제회신 추출, REFACTORING_ROADMAP Phase 3 P3-08 · P3-20)
// 환자 정보(주입할 내용 · 추출할 환자번호·재해일자)는 헬퍼의 표준 입력으로만 넘긴다 — 임시 파일·실행 인자에 싣지 않는다.
const crypto = require('crypto');
const audit = require('../../audit');
const { splitInjectPayload } = require('../../emrPayload');
const { IS_INTRANET_BUILD } = require('../buildTarget');
const { emrGate } = require('../emr/gate');
const { runHelper } = require('../emr/helperRunner');

/** @param {{ handle: Function }} ipc  등록 관문(createIpc) */
function registerEmrIpc(ipc) {
  // IPC: EMR 직접입력 (C# EmrHelper.exe → IE DOM 주입)
  ipc.handle('emr-inject', async (event, fieldData) => {
    const denied = emrGate(event, 'emr_inject');
    if (denied) return denied;

    if (process.platform !== 'win32') {
      return { success: false, message: 'EMR direct input is Windows-only.' };
    }

    // 행위자·시각은 동작을 시작할 때 잡는다(끝난 뒤의 기록·대기열·재전송까지 이 값).
    const auditContext = IS_INTRANET_BUILD ? audit.captureAuditContext() : null;
    const { emrFields, source } = splitInjectPayload(fieldData);
    const result   = await runHelper({
      args: ['--stdin'],
      stdinRequest: { command: 'inject', fields: emrFields },
      timeoutMs: 15000,
      variant: 'inject',
    });
    const targetId = emrFields?.patientNo
      ? crypto.createHash('sha256').update(String(emrFields.patientNo)).digest('hex')
      : undefined;
    if (IS_INTRANET_BUILD) {
      audit.recordAudit({
        action: 'emr_inject', outcome: result?.success ? 'success' : 'failure',
        ...(targetId ? { targetId } : {}),
        ...(source ? { extra: { source } } : {}),
      }, auditContext).catch(() => {});
    }
    return result;
  });

  // IPC: 진료기록 데이터 추출 (단건 — App.jsx가 환자별 루프 수행)
  ipc.handle('emr-extract-record', async (event, patientNo, injuryDate) => {
    const denied = emrGate(event, 'emr_extract_record');
    if (denied) return { success: false, error: denied.message };

    if (process.platform !== 'win32') {
      return { success: false, error: 'EMR extraction is Windows-only.' };
    }
    const auditContext = IS_INTRANET_BUILD ? audit.captureAuditContext() : null;
    // 재해일자 매칭으로 입력내역 행을 순회할 수 있어 타임아웃을 120초로 둠
    // (조회 witness 폴링 8s + 그리드 준비 6s + 행 스캔 최악 ~86s 여유).
    const result   = await runHelper({
      args: ['--stdin'],
      stdinRequest: { command: 'extract-record', patientNo: String(patientNo), injuryDate: String(injuryDate || '') },
      timeoutMs: 120000,
      variant: 'extract',
    });
    const targetId = patientNo
      ? crypto.createHash('sha256').update(String(patientNo)).digest('hex')
      : undefined;
    if (IS_INTRANET_BUILD) {
      audit.recordAudit({
        action: 'emr_extract_record', outcome: result?.success ? 'success' : 'failure',
        ...(targetId ? { targetId } : {}),
      }, auditContext).catch(() => {});
    }
    return result;
  });

  // IPC: 다학제회신 추출 (현재 열린 진료메인 페이지 대상 — 환자 정보를 넘기지 않는다)
  ipc.handle('emr-extract-consultation', async (event) => {
    const denied = emrGate(event, 'emr_extract_consultation');
    if (denied) return { success: false, error: denied.message };

    if (process.platform !== 'win32') {
      return { success: false, error: 'EMR extraction is Windows-only.' };
    }
    const auditContext = IS_INTRANET_BUILD ? audit.captureAuditContext() : null;
    const result = await runHelper({ args: ['--extract-consultation'], timeoutMs: 15000, variant: 'extract' });
    if (IS_INTRANET_BUILD) {
      audit.recordAudit({ action: 'emr_extract_consultation', outcome: result?.success ? 'success' : 'failure' }, auditContext).catch(() => {});
    }
    return result;
  });
}

module.exports = { registerEmrIpc };
