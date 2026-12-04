// 설정 창 — 독립형 AI 키 구역(REFACTORING_ROADMAP Phase 3 P3-25b, 구간 B 계획 7절 · 확인받는 것 D).
// 키의 정본은 셸의 저장소다. 화면은 키 값을 받지 않는다 — "저장됨" 표시와 [바꾸기][지우기]만. 이 PC의 localStorage에 정해진 키와
// 다른 옛 값이 남았으면 덮지 않고 알린다([그 키로 바꾸기][버리기]). 문구는 초안 — R3b 설치본 점검 때 확인한다.
import { useCallback, useEffect, useState } from 'react';
import type { AiKeyBridge, AiKeyProvider, AiKeyStatus } from '../../../platform/bridge';
import { AI_KEY_PROVIDERS, readLocalAiKeys, removeLocalAiKeys, syncLegacyAiKeys } from '../../services/aiKeys';

const LABEL: Record<AiKeyProvider, string> = { gemini: 'Gemini API Key', claude: 'Claude API Key' };

function failText(reason: string | undefined): string {
  if (reason === 'bad_key') return '키 형식이 올바르지 않습니다. 공백 없이 다시 입력하세요.';
  if (reason === 'locked') return '저장소가 잠겨 있어 키를 바꿀 수 없습니다.';
  if (reason === 'user_canceled') return '취소했습니다.';
  return '키를 저장하지 못했습니다. 다시 해 주세요.';
}

export function StandaloneAiKeySection({ bridge }: { bridge: AiKeyBridge }) {
  const [status, setStatus] = useState<AiKeyStatus | null>(null);
  const [leftover, setLeftover] = useState<AiKeyProvider[]>([]);
  const [editing, setEditing] = useState<AiKeyProvider | null>(null);
  const [value, setValue] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const r = await syncLegacyAiKeys();
      setLeftover(r?.ok ? r.leftover ?? [] : []);
      setStatus(await bridge.status());
    } catch {
      setMessage('키 상태를 읽지 못했습니다.');
    }
  }, [bridge]);
  useEffect(() => { void refresh(); }, [refresh]);

  const run = async (fn: () => Promise<{ ok: boolean; reason?: string } | void>) => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await fn();
      if (r && r.ok === false) setMessage(failText(r.reason));
      else setEditing(null);
      await refresh();
    } catch {
      setMessage(failText(undefined));
    } finally {
      setBusy(false);
      setValue('');
    }
  };

  const save = (p: AiKeyProvider) => run(() => bridge.set(p, value));
  const clear = (p: AiKeyProvider) => run(async () => {
    const r = await bridge.clear(p);
    if (r.ok) await removeLocalAiKeys([p]); // 사용자가 지우라고 한 것 — localStorage 사본도 바로(7절)
    return r;
  });
  // 그 키로 바꾸기: 계속 쓰려는 키라 localStorage 사본은 남긴다 — 그 쓰기의 재부팅이 확인되면 1회 정리가 뺀다(원칙 4, #588 검토)
  const adoptLeftover = (p: AiKeyProvider) => run(async () => {
    const local = readLocalAiKeys()[p];
    if (!local) return { ok: true };
    return bridge.set(p, local);
  });
  const dropLeftover = (p: AiKeyProvider) => run(async () => { await removeLocalAiKeys([p]); });

  const locked = status && !status.available;
  return (
    <div className="settings-section modal-section pattern-surface">
      <div className="settings-section-title">AI 설정 (Electron)</div>
      {AI_KEY_PROVIDERS.map((p) => {
        const state = status?.keys?.[p]?.state;
        const text = locked ? '저장소가 잠겨 있습니다' : status?.unreadable ? '저장된 키를 읽지 못했습니다' : state === 'set' ? '저장됨' : '저장 안 됨';
        return (
          <div key={p}>
            <div className="settings-row">
              <label>{LABEL[p]}</label>
              <span>{status ? text : '확인 중…'}</span>
              {!locked && editing !== p && (
                <button type="button" className="btn" disabled={busy} onClick={() => { setEditing(p); setValue(''); setMessage(null); }}>
                  {state === 'set' ? '바꾸기' : '입력'}
                </button>
              )}
              {!locked && state === 'set' && editing !== p && (
                <button type="button" className="btn" disabled={busy} onClick={() => { void clear(p); }}>지우기</button>
              )}
            </div>
            {editing === p && (
              <div className="settings-row">
                <input type="password" aria-label={`${LABEL[p]} 입력`} value={value} onChange={(e) => setValue(e.target.value)} placeholder={LABEL[p]} />
                <button type="button" className="btn btn-primary" disabled={busy || !value} onClick={() => { void save(p); }}>저장</button>
                <button type="button" className="btn" disabled={busy} onClick={() => { setEditing(null); setValue(''); }}>취소</button>
              </div>
            )}
            {leftover.includes(p) && (
              <div className="settings-row">
                <span>예전에 쓰던 {LABEL[p]}가 이 PC에 남아 있습니다.</span>
                <button type="button" className="btn" disabled={busy} onClick={() => { void adoptLeftover(p); }}>그 키로 바꾸기</button>
                <button type="button" className="btn" disabled={busy} onClick={() => { void dropLeftover(p); }}>버리기</button>
              </div>
            )}
          </div>
        );
      })}
      {status?.unreadable && bridge.reset && (
        <div className="settings-row">
          <span>저장된 키를 읽지 못해 키를 바꾸거나 지울 수 없습니다.</span>
          <button type="button" className="btn" disabled={busy} onClick={() => { void run(() => bridge.reset!()); }}>키 저장소 비우기</button>
        </div>
      )}
      {message && <div className="settings-help-text" role="status">{message}</div>}
      <div className="settings-help-text">
        선택한 모델에 맞는 API 키가 필요합니다. 키는 이 PC에만 저장되며, 저장한 키는 다시 보이지 않습니다.
      </div>
    </div>
  );
}
