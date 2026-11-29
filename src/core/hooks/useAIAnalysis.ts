import { useState, useCallback } from 'react';
import { useAuth } from '../auth/AuthContext';
import { analyzeAIRequest } from '../services/analysisClient';

/** analyzeAIRequest의 응답 — data는 경로(인트라넷·Electron·웹)마다 받은 그대로라 unknown이다. 이 훅이 읽는 필드만 적는다. */
interface AIAnalyzeResponse {
  ok: boolean;
  status: number;
  data?: { error?: { message?: string } | null; text?: string } | null;
}

/** settings는 넘기지 않는다(없으면 analysisClient가 저장된 설정을 읽는다). */
type AnalyzeAIRequest = (args: AnalyzeArgs & { session: unknown; settings?: unknown }) => Promise<AIAnalyzeResponse>;

/** analyze()의 인자 — 세 경로 공통 입력(AIAnalysisPanel이 만든다). */
interface AnalyzeArgs {
  input?: unknown;
  inputError?: string | null;
  fullReport?: string | null;
  model?: string | null;
}

export function useAIAnalysis() {
  const { session } = useAuth();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // input: 비식별 구조화 입력(세 경로 공통), inputError: 입력을 못 만든 사유, fullReport: 내부 LLM일 때만, model: 웹·Electron 선택 모델.
  const analyze = useCallback(async ({ input, inputError, fullReport, model }: AnalyzeArgs = {}): Promise<string | null> => {
    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const response = await (analyzeAIRequest as AnalyzeAIRequest)({
        input,
        inputError,
        fullReport,
        model,
        session,
      });

      if (!response.ok) {
        const msg = response.data?.error?.message || `서버 오류 (${response.status})`;
        setError(msg);
        return null;
      }

      const data = response.data;
      if (data?.error) {
        setError(data.error.message || 'AI 분석 중 오류가 발생했습니다.');
        return null;
      }

      // 세 경로(인트라넷 서버 · Vercel · Electron) 모두 { text }만 돌려준다.
      const text = data?.text || '';

      setResult(text);
      return text;
    } catch {
      setError('서버 연결 오류. 잠시 후 다시 시도해주세요.');
      return null;
    } finally {
      setLoading(false);
    }
  }, [session]);

  const reset = useCallback(() => {
    setResult(null);
    setError(null);
  }, []);

  return { analyze, loading, result, error, reset };
}
