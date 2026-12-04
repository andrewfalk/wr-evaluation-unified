import type { BackupCounts, BackupGenerationsResult, StoreStatus } from '../../../platform/bridge';
// 설정 창 조각(P2-86c, Phase 2 C9 구간 A) — SettingsModal.tsx에서 옮겼다. 이 창이 쓰는 값의 타입.
/** 설정 값(settingsStore) — 이 창이 읽고 쓰는 필드. 부모는 Record<string, unknown>으로 넘긴다. */
export interface SettingsDraft {
  theme?: string;
  fontSize?: string;
  hospitalName?: string;
  department?: string;
  doctorName?: string;
  autoSaveInterval?: number;
  integrationMode?: string | null;
  apiBaseUrl?: string | null;
  geminiApiKey?: string;
  claudeApiKey?: string;
  [field: string]: unknown;
}

/** 세션 — 이 창이 읽는 필드(나머지 필드는 '연결 확인'의 미리보기 세션에 그대로 펼쳐 넘긴다). */
export interface SettingsSession {
  mode?: string | null;
  apiBaseUrl?: string | null;
}

// integrationStatus.js(JS)의 상태 객체 가운데 이 창이 읽는 필드. 런타임 보장은 없다 — 기존 `?.`·`||`를 지우지 않는다.
export interface DiagnosticStatus {
  connectivity?: string;
  mock?: boolean;
  baseUrl?: string;
  message?: string;
  lastCheckedAt?: string | null;
  lastError?: string | null;
  activeStore?: string;
  sessionInfo?: { userId?: string | null; organizationId?: string | null } | null;
  meDetails?: { userName?: string | null; userRole?: string | null; orgName?: string | null; capabilities?: { ai?: boolean } | null } | null;
  mockDetails?: {
    scopeKey?: string | null;
    userId?: string | null;
    organizationId?: string | null;
    workspaceCount?: number | null;
    hasAutosave?: boolean | null;
    storageFile?: string | null;
  } | null;
  remoteDetails?: { workspaceCount?: number | null } | null;
}

/** 독립형 백업 동작(부르는 쪽 — 작업 공간의 명령: 초안 확인 · 확인 창 · 셸 — src/app/backupFlows.ts). P3-28b */
export interface StandaloneBackupActions {
  exportBackup(password: string): Promise<unknown>;
  importBackup(password: string): Promise<unknown>;
  revert(): Promise<unknown>;
  discardPrevious(): Promise<unknown>;
  openPrepared(p: { gen: number; fileName: string | null; counts: BackupCounts | null }): Promise<unknown>;
  discardGeneration(gen: number): Promise<unknown>;
  recoverItem(gen: number, kind: string, id: string | null): Promise<unknown>;
  loadGenerations(): Promise<BackupGenerationsResult>;
}
/** 설정 창의 독립형 구역(저장 보안 · 백업)이 쓰는 것. 없으면 그 구역을 그리지 않는다(웹·인트라넷·옛 셸). */
export interface StandaloneStorageSettings {
  status: StoreStatus | null;
  resolve(request: Record<string, unknown>): Promise<unknown>;
  deleteArchive(request: Record<string, unknown>): Promise<unknown>;
  backup: StandaloneBackupActions;
}

export interface SettingsModalProps {
  settings: SettingsDraft;
  session: SettingsSession | null | undefined;
  /** 부모(useEnvController)는 unknown으로 들고 있다 — 이 창이 DiagnosticStatus로 읽는다. */
  integrationStatus: unknown;
  onSave: (draft: SettingsDraft) => void;
  onClose: () => void;
  onLogout?: () => Promise<boolean | undefined | void>;
  onMigrate?: () => void;
  onPresetsImported?: (...args: never[]) => unknown;
  /** "이 브라우저에 저장된 데이터 삭제"(게이트 D P2-98e — 초안 확인·확인창·삭제·새로고침은 부르는 쪽). */
  onClearLocalData?: () => void;
  /** 독립형 저장 보안 · 백업 구역(P3-28b). 없으면 그리지 않는다. */
  standaloneStorage?: StandaloneStorageSettings;
}
