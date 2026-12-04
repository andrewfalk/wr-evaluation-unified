import { useState, useEffect, useRef } from 'react';
import { DEFAULT_SETTINGS, FONT_SIZE_MAP } from '../utils/data';
import {
  loadAppSettings,
  loadAppSettingsAsync,
  saveAppSettings,
} from '../services/workspaceRepository';

import { hasIntranetSession, isIntranetContext } from '../../platform/dataMode';
import { openWhenBrowserDialogClear, showAlert } from '../../platform/dialogs';
import { LOCAL_DATA_STALE_MESSAGE, isLocalDataStaleError } from '../storage/localDataGate';
import { storeBlockedCode, storeBlockedMessage } from '../storage/storeBlocked';
import { getFsBridge } from '../../platform/bridge';
import { syncLegacyAiKeys } from '../services/aiKeys';
export function normalizeBaseUrl(baseUrl = '') {
  return String(baseUrl || '').trim().replace(/\/$/, '');
}

// 인증 문맥이 바뀌는 설정 변경 — 모드(인트라넷 문맥 여부)나 정규화한 서버 주소.
function authContextChanged(prev, next) {
  return isIntranetContext({ settings: prev }) !== isIntranetContext({ settings: next })
    || normalizeBaseUrl(prev?.apiBaseUrl) !== normalizeBaseUrl(next?.apiBaseUrl);
}

// 설정 라이프사이클(테마/폰트, apiBaseUrl 동기화, Electron 비동기 로드) + 설정 저장/로컬모드 전환
export function useAppSettings({ session, getSession, setSession, resetToLocalSession, invalidateAuthContext, discardWorkspace }) {
  const [settings, setSettings] = useState(() => loadAppSettings(DEFAULT_SETTINGS));
  const skipNextSettingsUrlResetRef = useRef(false);
  // 지금 설정(비동기 로드 결과와 비교용 — 마운트 effect의 클로저는 첫 값만 본다). 설정을 바꾸는 두 곳(비동기 로드·저장)은 상태와
  // 함께 곧바로 갱신한다 — 미뤄진 로컬 모드 전환(게이트 D)이 effect 전에 돌아도 최신 설정을 본다.
  const settingsRef = useRef(settings);
  useEffect(() => { settingsRef.current = settings; }, [settings]);
  // 마지막으로 저장된 설정(읽어 온 값 또는 저장이 끝난 값) — 독립형 파일 저장이 실패하면 이 값으로 되돌린다. 독립형 파일 저장은
  // 요청 순서대로 하나씩 한다(saveChainRef): 앞 저장의 성패가 정해진 뒤 다음 저장을 하므로, 되돌릴 값이 늘 실제로 저장된 값이다.
  const savedSettingsRef = useRef(settings);
  const saveChainRef = useRef(Promise.resolve());
  // 저장 요청 번호 — 화면 되돌리기는 가장 최근 요청의 실패에만 한다(같은 설정 객체를 두 번 저장해도 앞 요청의 실패가 뒤 요청을 되돌리지 않게)
  const saveRequestRef = useRef(0);

  // 테마/폰트 적용
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    document.documentElement.style.fontSize = FONT_SIZE_MAP[settings.fontSize] || '16px';
  }, [settings.theme, settings.fontSize]);

  // Sync apiBaseUrl into session when settings change.
  // session.mode is intentionally NOT synced here — it is only set to 'intranet'
  // by login() after server authentication, preventing unauthenticated local
  // sessions from being treated as authenticated by the isAuthenticated gate.
  // If the URL changes while an intranet session is active, the existing auth is
  // invalid for the new server — reset to local so the LoginModal re-prompts.
  useEffect(() => {
    const prev = session;
    const nextBaseUrl = normalizeBaseUrl(settings.apiBaseUrl);
    const prevBaseUrl = normalizeBaseUrl(prev.apiBaseUrl);
    const skipReset = skipNextSettingsUrlResetRef.current;
    skipNextSettingsUrlResetRef.current = false;
    if (prevBaseUrl === nextBaseUrl) return;
    if (skipReset) {
      if (!hasIntranetSession(prev)) {
        setSession(s => ({ ...s, apiBaseUrl: nextBaseUrl }));
      }
      return;
    }
    if (hasIntranetSession(prev)) {
      resetToLocalSession();
    } else {
      setSession(s => ({ ...s, apiBaseUrl: nextBaseUrl }));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.apiBaseUrl]); // intentionally excludes session/setSession/resetToLocalSession — URL-change only

  // Electron: 파일 기반 설정 비동기 로드
  useEffect(() => {
    let cancelled = false;
    loadAppSettingsAsync(DEFAULT_SETTINGS).then(s => {
      if (cancelled) return;
      // 불러온 설정이 모드나 서버 주소를 바꾸면, 그 전에 시작한 로그인 시도를 무효로 한다(사용자 저장과 같은 규칙).
      if (authContextChanged(settingsRef.current, s)) invalidateAuthContext?.();
      skipNextSettingsUrlResetRef.current = true;
      settingsRef.current = s;
      savedSettingsRef.current = s;
      setSettings(s);
      // 독립형: 옛 AI 키의 1회 정리(셸이 들이고, 재부팅 확인 뒤 지워도 된다고 한 키만 localStorage에서 뺀다 — P3-25b). 실패해도 그대로
      syncLegacyAiKeys().catch(() => {});
    }, (error) => {
      // 독립형 저장소가 잠겼으면(STORE_BLOCKED — 셸이 읽기도 거부한다) 이 화면의 설정(localStorage 사본)으로 둔다. 잠김 화면이
      // 따로 뜬다(P3-24b). 그 밖의 실패는 지금처럼 던진다
      if (!storeBlockedCode(error)) throw error;
    });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- mount-only(invalidateAuthContext는 고정 참조)

  const handleSaveSettings = (newSettings) => {
    // 모드나 서버 주소가 바뀌면 진행 중인 로그인 시도·로그아웃을 무효로 한다(작업 공간 주인 유무와 무관) — 늦게 도착한
    // 로그인 응답이 바뀐 문맥에 적용되지 않게.
    // (렌더 때의 값이 아니라 지금 값 — 저장이 미뤄진 로컬 모드 전환에서 불려도 그사이 바뀐 설정·세션을 본다. 게이트 D)
    const previous = settingsRef.current;
    const currentSession = getSession ? getSession() : session;
    if (authContextChanged(previous, newSettings)) invalidateAuthContext?.();
    settingsRef.current = newSettings;
    setSettings(newSettings);
    const requestNo = ++saveRequestRef.current;
    const onSaved = () => { savedSettingsRef.current = newSettings; };
    const onFailed = (error) => {
      if (isLocalDataStaleError(error)) {
        void showAlert(LOCAL_DATA_STALE_MESSAGE); // 다른 탭이 이 브라우저의 데이터를 삭제했다(게이트 D)
        return;
      }
      // 독립형 파일 저장(fs 분기)이 거부·실패하면 저장되지 않았다(파일을 먼저 쓰고 실패하면 localStorage도 쓰지 않는다) — 화면의
      // 설정을 저장된 값으로 되돌리고 알린다(구간 B 계획 5절 · F21의 처리되지 않은 오류를 없앤다). 웹·인트라넷은 지금 그대로.
      if (!getFsBridge()) throw error;
      let reverted = false;
      if (saveRequestRef.current === requestNo && settingsRef.current === newSettings) {
        const saved = savedSettingsRef.current;
        if (authContextChanged(newSettings, saved)) invalidateAuthContext?.();
        settingsRef.current = saved;
        setSettings(saved);
        reverted = true;
      }
      // 되돌린 경우와 되돌리지 않은 경우(뒤 요청이 이미 화면을 바꿨다)의 문구를 가른다
      const blocked = storeBlockedCode(error);
      const head = reverted ? '설정을 이전 값으로 되돌렸습니다.' : '앞서 바꾼 설정 하나를 저장하지 못했습니다.';
      void showAlert(blocked ? `${head} ${storeBlockedMessage(blocked)}` : (reverted ? '설정을 저장하지 못해 이전 값으로 되돌렸습니다.' : head));
    };
    if (getFsBridge()) {
      const run = saveChainRef.current.then(() => saveAppSettings(newSettings)).then(onSaved, onFailed);
      saveChainRef.current = run.catch(() => {}); // 사슬은 끊지 않는다(실패 처리는 onFailed가 한다)
    } else {
      saveAppSettings(newSettings).then(onSaved, onFailed); // 웹·인트라넷은 지금 그대로(실패는 onFailed가 다시 던진다)
    }
    const nextBaseUrl = normalizeBaseUrl(newSettings.apiBaseUrl);
    const switchingToLocal = !isIntranetContext({ settings: newSettings });
    // Reset intranet session when: switching to local mode, or changing the server URL.
    // Either case means the existing auth token is no longer valid for the new context.
    if (hasIntranetSession(currentSession) && (switchingToLocal || normalizeBaseUrl(currentSession.apiBaseUrl) !== nextBaseUrl)) {
      resetToLocalSession();
    } else {
      setSession(prev => ({ ...prev, apiBaseUrl: nextBaseUrl }));
    }
    // 로컬 문맥이 되거나 서버 주소가 바뀌면, 화면의 목록이 다른 계정의 작업(주인 있음)일 때 화면을 새로 시작한다.
    // 주인이 없으면(로컬 작업) AuthContext가 그대로 둔다.
    if (switchingToLocal || normalizeBaseUrl(previous.apiBaseUrl) !== nextBaseUrl) discardWorkspace?.();
  };

  const switchToLocalMode = () => {
    // 이 탭의 진행 중인 저장소 잠금 요청이 있으면 끝난 뒤에 묻는다(게이트 D — 없으면 지금처럼 곧바로).
    void openWhenBrowserDialogClear(() => {
      if (!window.confirm(
        '로컬 모드로 전환하면 서버 동기화가 중단되고 ' +
        '이 브라우저에 저장된 데이터로만 작업하게 됩니다.\n' +
        '서버 감사/동기화에 포함되지 않을 수 있습니다.\n\n계속할까요?'
      )) return;
      // 묻는 시점의 최신 설정으로(묻기가 잠금을 기다리며 미뤄지면 그사이 바뀐 설정을 덮지 않게 — 게이트 D)
      handleSaveSettings({ ...settingsRef.current, integrationMode: 'local' });
    });
  };

  return { settings, setSettings, handleSaveSettings, switchToLocalMode };
}
