// 독립형 AI API 키(REFACTORING_ROADMAP Phase 3 P3-25b — 구간 B 계획 7절 · M5).
//
// 키의 정본은 셸의 저장소다(암호화 모드 secrets.enc · 평문 모드 settings.json). 화면은 키 값을 받지 않는다(상태만).
// 1회 정리: 이 PC의 localStorage 설정에 남은 옛 두 키를 셸에 넘긴다(ai-key-adopt-legacy) — 셸이 상태가 unset인 키에 한해 들이고,
// 그 쓰기의 재부팅이 확인된 뒤에만 "지워도 됨"(removable)을 알려 준다. 화면은 그 키만 localStorage에서 뺀다(원칙 4).
// 정해진 키와 다른 값이 남았으면(leftover) 덮지 않고 설정 창에 알린다 — 사용자가 [그 키로 바꾸기]·[버리기]를 고른다.
import { getAiKeyBridge } from '../../platform/bridge';
import type { AiKeyAdoptResult, AiKeyProvider } from '../../platform/bridge';
import { readStoredSettings, writeStoredSettings } from '../storage/settingsStore';
import { runLocalDataWrite } from '../storage/localDataGate';

/** localStorage 설정의 키 칸(옛 형식 그대로) */
export const LOCAL_KEY_FIELD: Record<AiKeyProvider, 'geminiApiKey' | 'claudeApiKey'> = { gemini: 'geminiApiKey', claude: 'claudeApiKey' };
export const AI_KEY_PROVIDERS: AiKeyProvider[] = ['gemini', 'claude'];

/** localStorage 설정에 남은 키 값(없으면 그 칸은 빠진다) */
export function readLocalAiKeys(): Partial<Record<AiKeyProvider, string>> {
  const s = readStoredSettings() ?? {};
  const out: Partial<Record<AiKeyProvider, string>> = {};
  for (const p of AI_KEY_PROVIDERS) {
    const v = s[LOCAL_KEY_FIELD[p]];
    if (typeof v === 'string' && v) out[p] = v;
  }
  return out;
}

/** localStorage 설정에서 그 키들만 뺀다(다른 설정은 그대로) */
export async function removeLocalAiKeys(providers: AiKeyProvider[]): Promise<void> {
  if (!providers.length) return;
  await runLocalDataWrite(() => {
    const s = readStoredSettings();
    if (!s) return;
    const next = { ...s };
    for (const p of providers) delete next[LOCAL_KEY_FIELD[p]];
    writeStoredSettings(next);
  });
}

/**
 * 1회 정리(셸이 있을 때만): 옛 키를 셸에 넘기고, 지워도 된다고 한 키만 localStorage에서 뺀다. 셸이 없으면 null.
 * 실패하면 아무 사본도 지우지 않는다.
 */
export async function syncLegacyAiKeys(): Promise<AiKeyAdoptResult | null> {
  const bridge = getAiKeyBridge();
  if (!bridge) return null;
  const r = await bridge.adoptLegacy(readLocalAiKeys());
  if (r?.ok && r.removable?.length) await removeLocalAiKeys(r.removable);
  return r;
}

/**
 * localStorage 설정을 쓸 때 정리 전의 키 칸을 지우지 않는다(7절 — 화면의 전체 덮어쓰기가 키를 지우지 않게). 새 설정에 그 칸이 없으면
 * 저장돼 있던 값을 다시 붙인다(셸이 키를 정한 뒤에는 화면이 키를 다루지 않으므로 새 설정에는 키 칸이 없다).
 */
export function keepLocalAiKeys(next: Record<string, unknown>): Record<string, unknown> {
  const stored = readStoredSettings();
  if (!stored) return next;
  const out = { ...next };
  for (const p of AI_KEY_PROVIDERS) {
    const f = LOCAL_KEY_FIELD[p];
    if (!(f in out) && typeof stored[f] === 'string' && stored[f]) out[f] = stored[f];
  }
  return out;
}
