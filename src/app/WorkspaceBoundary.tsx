// 작업 공간 경계(계정 전환 수정 AS-4): StrictMode > AuthProvider > WorkspaceBoundary > <App key={workspaceEpoch} …/>.
//
// 계정이 바뀌면(다른 계정 로그인·로그아웃·주인이 있는 목록에서 로컬 전환이나 서버 주소 변경) AuthContext가 작업 공간 세대를
// 올리고, 이 경계가 화면(App)을 그 세대를 key로 다시 띄운다 — 이전 계정의 목록·선택·검색어·열린 창·훅 내부 상태가 통째로
// 사라진다. 설정(useAppSettings)과 인증 갱신 배선(useAuthSync)은 재마운트를 넘어 유지돼야 해서 여기서 호스팅한다:
//  - 운영 인트라넷 빌드는 설정을 읽을 때 항상 인트라넷으로 덮으므로(storage.js loadSettings) "로컬 모드로 전환"은 메모리
//    상태로만 유지된다 — App 안에 두면 재마운트로 되돌아간다.
//  - 401 refresh 처리기가 재마운트 중에도 같은 세션 상태를 본다.
// 다른 탭이 이 브라우저의 데이터를 삭제했을 때의 반응(useStaleLocalDataReload — 게이트 D P2-98c)도 작업 공간 주인으로 판정하므로
// 여기서 부른다.
// 독립형 저장소 상태(useStandaloneStorageStatus — P3-24a)도 재마운트를 넘어 유지하므로 여기서 부른다: 잠겼으면 작업 화면 대신
// 잠김 화면을 보이고(읽기·쓰기 모두 하지 않는다), 아니면 상태를 컨텍스트로 화면(머리글 아래 띠)에 건넨다. 브리지가 없으면 그대로.
import type { ComponentType } from 'react';
import { useAuth } from '../core/auth/AuthContext';
import { useAuthSync } from '../core/hooks/useAuthSync';
import { useAppSettings } from '../core/hooks/useAppSettings';
import type { SessionLike } from '../platform/dataMode';
import { useStaleLocalDataReload } from './useStaleLocalDataReload';
import { StaleLocalDataNotice } from './StaleLocalDataNotice';
import { standaloneSwitchPending, useStandaloneStorageStatus } from '../core/hooks/useStandaloneStorageStatus';
import { StandaloneStorageContext } from './StandaloneStorageContext';
import { StandaloneLockScreen } from './StandaloneLockScreen';

type AppSettings = Record<string, unknown>;

export interface WorkspaceAppProps {
  settings: AppSettings;
  handleSaveSettings: (next: AppSettings) => void;
  switchToLocalMode: () => void;
}

// AuthContext.jsx는 아직 JS(컨텍스트 값의 타입 추론이 없다) — 경계가 쓰는 만큼만 계약으로 둔다.
interface AuthForBoundary {
  session: unknown;
  setSession: (next: unknown) => unknown;
  resetToLocalSession: () => unknown;
  getAuthEpoch: () => number;
  getSession: () => unknown;
  invalidateAuthContext: () => void;
  discardWorkspace: () => void;
  getWorkspaceOwner: () => string | null;
  workspaceEpoch: number;
}

interface AppSettingsApi {
  settings: AppSettings;
  handleSaveSettings: (next: AppSettings) => void;
  switchToLocalMode: () => void;
}

export function WorkspaceBoundary({ App }: { App: ComponentType<WorkspaceAppProps> }) {
  const auth = useAuth() as unknown as AuthForBoundary;
  const { session, setSession, resetToLocalSession, getAuthEpoch, getSession, invalidateAuthContext, discardWorkspace } = auth;
  const { settings, handleSaveSettings, switchToLocalMode } = (useAppSettings as unknown as (args: object) => AppSettingsApi)({
    session, getSession, setSession, resetToLocalSession, invalidateAuthContext, discardWorkspace,
  });
  (useAuthSync as unknown as (args: object) => void)({ session, setSession, resetToLocalSession, getAuthEpoch, getSession });
  const { reloadBlocked } = useStaleLocalDataReload({
    getSession: getSession as () => SessionLike | null | undefined,
    getWorkspaceOwner: auth.getWorkspaceOwner,
    session,
    workspaceEpoch: auth.workspaceEpoch,
  });
  const storage = useStandaloneStorageStatus();
  if (storage && !storage.ready) return null; // 첫 상태를 받기 전에는 작업 화면을 띄우지 않는다(늦게 온 잠김보다 먼저 뜨지 않게)
  if (storage?.status?.mode === 'locked') {
    return <StandaloneLockScreen status={storage.status} onRetry={storage.retry} onResolve={storage.resolve} />;
  }
  // 세대가 바뀐 뒤 설정을 맞추고 셸이 다시 불러온 것을 보기 전(쓰기가 닫힘)에는 작업 화면을 띄우지 않는다(옛 세대의 화면 상태로 쓰지
  // 않게 — P3-27b). 끊겼으면 [다시 불러오기]로 같은 길을 다시 한다
  if (storage && standaloneSwitchPending(storage.status)) {
    return (
      <div role="status">
        저장소를 바꾼 뒤 설정을 맞추는 중입니다…{' '}
        <button type="button" className="btn" onClick={() => { void storage.resync(); }}>다시 불러오기</button>
      </div>
    );
  }
  return (
    <StandaloneStorageContext.Provider value={storage}>
      <App
        key={auth.workspaceEpoch}
        settings={settings}
        handleSaveSettings={handleSaveSettings}
        switchToLocalMode={switchToLocalMode}
      />
      {reloadBlocked && <StaleLocalDataNotice />}
    </StandaloneStorageContext.Provider>
  );
}
