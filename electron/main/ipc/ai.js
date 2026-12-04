'use strict';
// electron/main/ipc/ai.js — 독립형 AI 분석(셸이 사용자 키로 업체 API를 직접 부른다, REFACTORING_ROADMAP Phase 3 P3-11)
// 요청 검증·프롬프트 조립·응답 해석은 electron/aiRequest.js.
const { net } = require('electron');
const {
  AiHttpError,
  parseAnalyzeEnvelope,
  buildClaudeCall,
  buildGeminiCall,
  extractAiText,
  describeAiFailure,
  postJsonViaNet,
} = require('../../aiRequest');
const { getAiKeyStore } = require('../fs/storeRuntime');

/** @param {{ handle: Function }} ipc  등록 관문(createIpc) */
function registerAiIpc(ipc) {
  // IPC: AI 분석 (Electron에서 직접 API 호출 — Claude / Gemini 분기)
  // 렌더러는 { input, model? }만 보낸다(키는 셸의 저장소에서 — P3-25b). 프롬프트·시스템 프롬프트는 aiRequest.js가 @wr/contracts 빌더로 조립하고,
  // 모델명은 허용 목록으로 검증한다. 업스트림 오류 메시지·본문은 렌더러로 돌려주지 않는다(상태 코드로만 안내).
  ipc.handle('analyze-ai', async (_event, envelope) => {
    const parsed = parseAnalyzeEnvelope(envelope, { getApiKey: (provider) => getAiKeyStore().getKey(provider) });
    if (!parsed.ok) return { error: { message: parsed.message } };

    try {
      const call = parsed.provider === 'gemini' ? buildGeminiCall(parsed) : buildClaudeCall(parsed);
      const data = await postJsonViaNet(net, call);
      const text = extractAiText(parsed.provider, data);
      if (!text) throw new AiHttpError('shape');
      return { text };
    } catch (error) {
      // 업스트림 메시지는 기록하지 않는다(프롬프트·환자 요약이 섞일 수 있다).
      console.error('[ai] standalone upstream failure', { provider: parsed.provider, kind: error?.kind, status: error?.status });
      return { error: { message: describeAiFailure(error) } };
    }
  });
}

module.exports = { registerAiIpc };
