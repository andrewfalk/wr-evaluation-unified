import { requestEnvelope, requestJson } from '../api/client';
import type { ResponseEnvelope, SessionLike } from '../api/apiClient';
import type { SettingsLike } from '../../platform/dataMode';

import { hasIntranetSession, resolveApiBaseUrl } from '../../platform/dataMode';
import { getAiBridge, getAiKeyBridge } from '../../platform/bridge';
import { readStoredSettings } from '../storage/settingsStore';
// 설정(독립형 AI API 키 포함)은 settingsStore 한 곳에서 읽는다(P2-18 — 예전엔 storage.js와 같은 키를 여기서 다시 선언).
function loadAISettings() {
  return readStoredSettings() ?? {};
}

/** AI 분석 응답 — 세 경로 모두 HTTP 오류를 던지지 않고 이 모양으로 돌려준다. */
export interface AIAnalyzeResult {
  ok: boolean;
  status: number;
  data: unknown;
}

export interface AnalyzeAIRequestArgs {
  input: unknown;
  inputError?: string | null;
  fullReport?: string | null;
  model?: string | null;
  session: SessionLike;
  settings?: SettingsLike | null;
}

function buildAnalyzeUrl(settings: SettingsLike | null | undefined, session: SessionLike) {
  const resolvedSettings = settings || loadAISettings();
  // session → settings 순서(P2-12에서 다른 곳과 통일 — flagged, 웹 로컬 정상 상태에서는 useAppSettings가 settings URL을
  // session에 동기화해 두 값이 같다).
  const baseUrl = resolveApiBaseUrl({ session, settings: resolvedSettings as SettingsLike });
  return baseUrl ? `${baseUrl}/api/analyze` : '/api/analyze';
}

// 웹 클라이언트 토큰(Vercel 빌드 환경변수 VITE_WEB_AI_TOKEN). 번들에 들어가므로 비밀이 아니다 — 서버(api/analyze.js)가
// 봇·스캐너를 걸러 내는 필터로만 쓴다. 실질적인 보호는 Origin 허용 목록 + 속도 제한 + 일일 예산이다.
function webClientHeaders(): Record<string, string> {
  const token = import.meta.env.VITE_WEB_AI_TOKEN;
  return token ? { 'X-WR-Client': token } : {};
}

// 웹(Vercel) 분석 엔드포인트 — 외부 origin일 수 있어 credentials를 싣지 않는다(브라우저 기본 same-origin, 예전 raw fetch와 같음).
// HTTP 오류는 던지지 않고 {ok, status, data}로 돌려준다(호출부가 404/405/501이면 상대 경로로 다시 시도).
function fetchAnalyze(url: string, payload: unknown, session: SessionLike): Promise<ResponseEnvelope> {
  return requestEnvelope(url, {
    method: 'POST',
    credentials: null,
    session,
    headers: { 'Content-Type': 'application/json', ...webClientHeaders() },
    body: payload,
  });
}

const INPUT_ERROR_FALLBACK = 'AI 분석 입력을 만들 수 없습니다. 입력값을 확인해 주세요.';

// input: 비식별 구조화 입력(buildAiInput) — 세 경로(인트라넷 서버 · Electron 직접 호출 · 웹 Vercel) 모두 이 값만 보낸다.
//   프롬프트는 받는 쪽이 @wr/contracts 빌더로 직접 조립하므로 임의 문자열이 AI 벤더로 전달될 경로가 없다.
// inputError: 입력을 만들지 못한 사유(buildAiInputResult) — 사용자에게 그대로 보인다.
// fullReport: 보고서 전문 — 서버가 병원 내부 LLM일 때(aiFullReportAllowed)만 호출부가 넘기고, 인트라넷 경로에서만 보낸다.
// model: 웹·Electron에서 사용자가 고른 모델(허용 목록은 받는 쪽이 검증). 인트라넷은 서버가 승인된 모델을 쓴다.
export async function analyzeAIRequest({ input, inputError, fullReport, model, session, settings }: AnalyzeAIRequestArgs): Promise<AIAnalyzeResult> {
  if (!input) {
    return { ok: false, status: 400, data: { error: { message: inputError || INPUT_ERROR_FALLBACK } } };
  }

  // Intranet mode: route through the server proxy only.
  // Direct external LLM calls are prohibited by server policy (aiEnabled gate + CSP).
  if (hasIntranetSession(session)) {
    try {
      const data = await requestJson('/api/ai/analyze', {
        baseUrl: resolveApiBaseUrl({ session, settings }),
        method: 'POST',
        session,
        body: fullReport ? { input, fullReport } : { input },
      });
      return { ok: true, status: 200, data };
    } catch (err) {
      return {
        ok: false,
        status: (err as { status?: number }).status || 500,
        data: { error: { message: (err as Error).message || 'AI 분석 요청 실패' } },
      };
    }
  }

  // Electron (non-intranet): IPC path → 셸이 저장소의 키로 Gemini/Claude를 직접 부른다(P3-25b — 화면은 키를 보내지 않는다).
  const directAi = getAiBridge();
  if (directAi) {
    // 키 저장소가 없는 옛 셸은 예전처럼 localStorage의 키를 실어 보낸다(설정 창도 그때는 예전 입력란 — #588 검토)
    let envelope: { input: unknown; model?: string | null; apiKey?: string } = { input, model };
    if (!getAiKeyBridge()) {
      const aiSettings = loadAISettings();
      const apiKey = (model || '').startsWith('gemini') ? aiSettings.geminiApiKey : aiSettings.claudeApiKey;
      envelope = { ...envelope, apiKey: typeof apiKey === 'string' ? apiKey : '' };
    }
    const data = (await directAi.analyzeAI(envelope)) as { error?: unknown } | null | undefined;
    return { ok: !data?.error, status: data?.error ? 400 : 200, data };
  }

  // Web (non-intranet): Vercel serverless endpoint. 보고서 전문은 외부 벤더로 나가지 않으므로 보내지 않는다.
  const payload = { input, model };
  const primaryUrl = buildAnalyzeUrl(settings, session);
  const result = await fetchAnalyze(primaryUrl, payload, session);

  if (!result.ok && primaryUrl !== '/api/analyze' && [404, 405, 501].includes(result.status)) {
    return fetchAnalyze('/api/analyze', payload, session);
  }

  return result;
}
