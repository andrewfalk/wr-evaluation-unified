// window.electron(Electron preload 브리지)을 읽는 **유일한** 파일 — REFACTORING_ROADMAP Phase 2 C1(P2-10).
//
// 다른 코드는 window.electron을 직접 읽지 않고 아래 접근자를 쓴다(P2-15에서 ESLint로 금지, 구조 래칫 0).
// 규칙:
//   - 호출 시점에 읽는다(모듈 로드 시 캐시하지 않음) — 테스트·셸이 window.electron을 나중에 꽂아도 된다.
//   - 기능 접근자는 지금 화면 코드가 하던 "키 존재 검사"와 같은 의미다. 예: getFsBridge()는 예전
//     `isElectronFS = () => !!window.electron?.fsLoadAllPatients`와 같은 조건에서만 브리지를 돌려준다.
//   - 현장의 구 설치본 preload에는 buildTarget이 없고(E0 전), 인트라넷 preload는 허용 안 된 origin에서 {}를
//     노출한다 — 접근자는 키 하나하나를 optional로 다룬다(빌드 타깃 추측은 runtime.ts 한 곳).
// 키 목록·타입은 src/types/global.d.ts의 ElectronBridge(G10 골든 preload-surface.json의 합집합)가 정본이다.

export type Bridge = ElectronBridge;

type Invoke = NonNullable<ElectronBridge['fsLoadItems']>;

/** 독립형 셸의 파일 저장소 IPC. getFsBridge()가 돌려주면 아래 필수 키는 모두 있다(독립형 preload가 함께 노출). */
export interface FsBridge {
  fsLoadAllPatients: Invoke;
  fsLoadItems: Invoke;
  fsSaveItem: Invoke;
  fsDeleteItem: Invoke;
  fsSaveAllPatients: Invoke;
  fsLoadAutoSave: Invoke;
  fsSaveAutoSave: Invoke;
  fsClearAutoSave: Invoke;
  fsLoadSettings: Invoke;
  fsSaveSettings: Invoke;
  fsMigrate: Invoke;
  fsLoadCustomPresets?: Invoke;
  fsSaveCustomPresets?: Invoke;
}

export type EmrBridge = Pick<ElectronBridge, 'injectEMR' | 'extractRecord' | 'extractConsultation'>;
export type MenuBridge = Pick<ElectronBridge, 'onMenuNew' | 'onGotoModule' | 'onOpenStatistics'>;
export type LifecycleBridge = Pick<
  ElectronBridge,
  'setHasUnsavedDraft' | 'setStatsAvailable' | 'setAccessToken' | 'onQuitRequested' | 'notifyQuitLogoutDone'
>;
export type DialogBridge = Pick<ElectronBridge, 'showAlert' | 'showConfirm'>;
export interface AiBridge { analyzeAI: Invoke }
/** readerFormat: 셸의 이관 리더 형식(preload 값 키 migrationReaderFormat — P3-26a). 옛 셸에는 없다(null). */
export interface MigrationBridge { loadLocalMigrationData: Invoke; readerFormat: number | null }
export interface LegacyImportBridge { loadLegacyData: Invoke }

/** window.electron 그대로(웹이면 undefined). 새 코드는 아래 기능 접근자를 쓴다. */
export function getBridge(): Bridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.electron;
}

/** Electron 셸 안인가(브리지 객체가 있는가 — 허용 안 된 origin의 {}도 true). 예전 `!!window.electron`. */
export function hasBridge(): boolean {
  return !!getBridge();
}

/** 독립형 파일 저장소. 예전 `isElectronFS()`(fsLoadAllPatients 존재)와 같은 조건. */
export function getFsBridge(): FsBridge | null {
  const bridge = getBridge();
  return bridge?.fsLoadAllPatients ? (bridge as unknown as FsBridge) : null;
}

/** EMR 연동(주입·추출). 키마다 셸 버전에 따라 없을 수 있어 호출부가 메서드를 확인한다. */
export function getEmrBridge(): EmrBridge | null {
  return getBridge() ?? null;
}

/** 셸 메뉴 이벤트 구독(새로 만들기·모듈 이동·통계). */
export function getMenuBridge(): MenuBridge | null {
  return getBridge() ?? null;
}

/** 창 수명·세션 신호(인트라넷 셸: 미저장 초안·토큰·종료 시 로그아웃, 공통: 통계 메뉴 사용 가능). */
export function getLifecycleBridge(): LifecycleBridge | null {
  return getBridge() ?? null;
}

/** 네이티브 alert/confirm. */
export function getDialogBridge(): DialogBridge | null {
  return getBridge() ?? null;
}

/** 독립형 셸의 직접 AI 호출. 예전 `window.electron?.analyzeAI` 존재 검사와 같은 조건. */
export function getAiBridge(): AiBridge | null {
  const analyzeAI = getBridge()?.analyzeAI;
  return analyzeAI ? { analyzeAI } : null;
}

/** 인트라넷 셸의 로컬 데이터 → 서버 이관 IPC. */
export function getMigrationBridge(): MigrationBridge | null {
  const loadLocalMigrationData = getBridge()?.loadLocalMigrationData;
  if (typeof loadLocalMigrationData !== 'function') return null;
  const format = getBridge()?.migrationReaderFormat;
  return { loadLocalMigrationData, readerFormat: typeof format === 'number' && Number.isFinite(format) ? format : null };
}

/** 독립형 셸의 옛 앱 데이터 가져오기. */
export function getLegacyImportBridge(): LegacyImportBridge | null {
  const loadLegacyData = getBridge()?.loadLegacyData;
  return loadLegacyData ? { loadLegacyData } : null;
}

// ── 독립형 저장소 상태(REFACTORING_ROADMAP Phase 3 P3-24a, 구간 B 계획 5절) ───────────────────────────────
/** 저장소의 모드. legacy = 새 저장소를 연결하기 전의 셸(옛 방식 — 상태 화면·띠를 보이지 않는다). */
export type StoreMode = 'encrypted' | 'plain' | 'locked' | 'legacy';
export interface StoreUnresolved {
  kind: string;
  id: string | null;
  reason: string;
  detail?: string;
  /** 푸는 동작(P3-24c-2 — store-resolve의 action: reread · import · import_as_copy · discard) */
  actions?: string[];
}
/** store-status의 값(셸 electron/main/fs/storeFacade.js status() — 모르는 칸은 무시한다). */
export interface StoreStatus {
  mode: StoreMode;
  lockedReason: string | null;
  unresolved: StoreUnresolved[];
  writable: { gate: 'open' | 'closed'; reloadPending: boolean };
  /** 이전 전 평문 원본의 보관(P3-24c) — deleteAfter: 자동 삭제가 일어날 수 있는 가장 이른 때 · items/strays: 남은 보관본 수 · unreadable: 보관 목록을 읽지 못함 */
  archive?: { archivedAt: number | null; autoDisabled: boolean; deleteAfter?: number | null; items?: number; strays?: number; unreadable?: boolean };
  /** 암호화로 넘어간 뒤 관리 밖에 남은 평문 지연 삭제함(P3-24c — 암호화 정본에서만, 아니면 null) */
  plainPending?: { batches: number } | { unreadable: true } | null;
  /** 버린 것(plain-archive\discarded) · 들인 원천(plain-archive\strays)의 묶음 이름(P3-24c-2) */
  discarded?: string[];
  strays?: string[];
  /** 잠김 화면의 푸는 동작(P3-24c-3 · P3-24d — retry · choose_generation · detach · restore_key) */
  lockActions?: string[];
  /** 세대 고르기의 후보(store_ambiguous) */
  lockCandidates?: Array<{ gen: number; items: number; lastWriteAt: number | null; current?: boolean; keptPrevGen?: number }>;
  /** 이전 전 평문 원본이 남아 있다(떼어 두고 새로 시작할 때 그것으로 이전을 다시 할 수 있다) */
  lockHasArchive?: boolean;
  /** 남겨 둔 열쇠 사본으로 되돌려 봤지만 열리지 않았다(같은 사본으로는 다시 제안하지 않는다 — P3-24d) */
  lockKeyRestoreFailed?: boolean;
  previous?: { gen: number; at: string | null } | null;
  migratedAt?: number | null;
  lastBackupAt?: number | null;
  backupPromptPending?: boolean;
  pendingSettingsResync?: boolean;
}
export interface SaveNamedPayload {
  item: { id: string } & Record<string, unknown>;
  patients: Array<{ id: string } & Record<string, unknown>>;
  replacesId?: string | null;
}
export interface StoreBridge {
  getStatus(): Promise<StoreStatus>;
  rescan(): Promise<StoreStatus>;
  resolve(request: unknown): Promise<unknown>;
  deleteArchive(request: unknown): Promise<unknown>;
  saveNamed(payload: SaveNamedPayload): Promise<unknown>;
  migrationSnapshot(): Promise<unknown>;
  onStatusChanged(listener: (status: StoreStatus) => void): Unsubscribe;
  /** 세대 전환 뒤 설정을 맞췄다고 알린다(P3-27b — 이 키가 없는 셸이면 null) */
  settingsResynced: (() => Promise<unknown>) | null;
}

/** 독립형 셸의 저장소 상태 채널. 일곱 키가 모두 있을 때만(옛 셸·인트라넷·웹이면 null — 화면은 아무것도 하지 않는다). */
export function getStoreBridge(): StoreBridge | null {
  const b = getBridge();
  if (!b) return null;
  const { storeGetStatus, storeRescan, storeResolve, storeDeleteArchive, storeSaveNamed, storeMigrationSnapshot, onStoreStatusChanged } = b;
  if (!storeGetStatus || !storeRescan || !storeResolve || !storeDeleteArchive || !storeSaveNamed || !storeMigrationSnapshot || !onStoreStatusChanged) {
    return null;
  }
  return {
    getStatus: () => storeGetStatus(),
    rescan: () => storeRescan(),
    resolve: (request) => storeResolve(request),
    deleteArchive: (request) => storeDeleteArchive(request),
    saveNamed: (payload) => storeSaveNamed(payload),
    migrationSnapshot: () => storeMigrationSnapshot(),
    onStatusChanged: (listener) => onStoreStatusChanged(listener),
    settingsResynced: typeof b.storeSettingsResynced === 'function' ? () => b.storeSettingsResynced!() : null,
  };
}

// ── 독립형 AI API 키 저장소(REFACTORING_ROADMAP Phase 3 P3-25b, 구간 B 계획 7절) ─────────────────────────────────
export type AiKeyProvider = 'gemini' | 'claude';
export type AiKeyState = 'unset' | 'set' | 'cleared';
/** ai-key-status의 값 — 키 값은 들어 있지 않다(상태만) */
export interface AiKeyStatus {
  available: boolean;
  reason?: string;
  mode?: string;
  unreadable?: boolean;
  keys?: Record<AiKeyProvider, { state: AiKeyState }>;
}
/** ai-key-adopt-legacy의 값 — removable: localStorage에서 지워도 되는 키 · leftover: 정해진 키와 다른 값이 남은 키 */
export interface AiKeyAdoptResult {
  ok: boolean;
  reason?: string;
  adopted?: AiKeyProvider[];
  keys?: Record<AiKeyProvider, { state: AiKeyState }>;
  removable?: AiKeyProvider[];
  leftover?: AiKeyProvider[];
}
export interface AiKeyBridge {
  status(): Promise<AiKeyStatus>;
  set(provider: AiKeyProvider, key: string): Promise<{ ok: boolean; reason?: string }>;
  clear(provider: AiKeyProvider): Promise<{ ok: boolean; reason?: string }>;
  adoptLegacy(local: Partial<Record<AiKeyProvider, string>>): Promise<AiKeyAdoptResult>;
  /** 읽지 못하는 키 저장소를 비운다(셸이 확인 창을 띄운다 — P3-28b). 이 키가 없는 셸이면 null */
  reset: (() => Promise<{ ok: boolean; reason?: string }>) | null;
}

/** 독립형 셸의 AI 키 저장소. 네 키가 모두 있을 때만(웹·인트라넷·옛 셸이면 null — 화면은 예전 키 입력란을 쓴다). */
export function getAiKeyBridge(): AiKeyBridge | null {
  const b = getBridge();
  if (!b) return null;
  const { aiKeyStatus, aiKeySet, aiKeyClear, aiKeyAdoptLegacy } = b;
  if (!aiKeyStatus || !aiKeySet || !aiKeyClear || !aiKeyAdoptLegacy) return null;
  return {
    status: () => aiKeyStatus() as Promise<AiKeyStatus>,
    set: (provider, key) => aiKeySet({ provider, key }) as Promise<{ ok: boolean; reason?: string }>,
    clear: (provider) => aiKeyClear({ provider }) as Promise<{ ok: boolean; reason?: string }>,
    adoptLegacy: (local) => aiKeyAdoptLegacy(local) as Promise<AiKeyAdoptResult>,
    reset: typeof b.aiKeyReset === 'function' ? () => b.aiKeyReset!() as Promise<{ ok: boolean; reason?: string }> : null,
  };
}

// ── 독립형 백업(REFACTORING_ROADMAP Phase 3 P3-27b · P3-28a, 구간 B 계획 8절) ─────────────────────────────────
/** 셸이 돌려주는 거부 — 사유만(user_canceled는 사용자가 창을 닫은 것) */
export interface BackupFail { ok: false; reason: string; detail?: string }
export type BackupCounts = Partial<Record<'saved' | 'patients' | 'index' | 'autosave' | 'settings' | 'presets', number>>;
export type BackupExportResult = { ok: true; fileName: string; at: number; recorded: boolean } | BackupFail;
export type BackupPrepareResult = { ok: true; gen: number; fileName: string; counts: BackupCounts } | BackupFail;
export type BackupOkResult = { ok: true } | BackupFail;
export interface BackupPreparedGeneration { gen: number; fileName: string | null; preparedAt: number | null; counts: BackupCounts | null; thisRun: boolean }
export interface BackupRecoveryItem { kind: string; id: string | null; state: string; recoverable: boolean; label?: string }
export interface BackupRecoverySource { gen: number; items: BackupRecoveryItem[]; listErrors: number; badNames: number }
export type BackupGenerationsResult = { ok: true; prepared: BackupPreparedGeneration[]; recovery: BackupRecoverySource[] } | BackupFail;
export type BackupRecoverResult = { ok: true; added: string } | BackupFail;
/** 화면의 localStorage에 남은 옛 AI 키 값(셸이 "키 정리가 끝났는가"를 판정한다 — 7절) */
export type LocalAiKeys = Partial<Record<AiKeyProvider, string>>;

export interface BackupBridge {
  exportBackup(password: string): Promise<BackupExportResult>;
  promptDismiss(): Promise<BackupOkResult>;
  importPrepare(password: string, local: LocalAiKeys): Promise<BackupPrepareResult>;
  importApply(gen: number, local: LocalAiKeys): Promise<BackupOkResult>;
  importDiscard(gen: number): Promise<BackupOkResult>;
  revert(local: LocalAiKeys): Promise<BackupOkResult>;
  generations(): Promise<BackupGenerationsResult>;
  generationDiscard(gen: number): Promise<BackupOkResult>;
  recoverItem(gen: number, kind: string, id: string | null): Promise<BackupRecoverResult>;
  /** 직전 상태 바로 지우기(셸이 확인 창을 띄운다 — P3-28b) */
  previousDiscard(): Promise<BackupOkResult>;
}

/** 독립형 셸의 백업 채널. 열 키가 모두 있을 때만(웹·인트라넷·옛 셸이면 null — 화면은 백업 구역을 그리지 않는다). */
export function getBackupBridge(): BackupBridge | null {
  const b = getBridge();
  if (!b) return null;
  const { backupExport, backupPromptDismiss, backupImportPrepare, backupImportApply, backupImportDiscard, backupRevert, backupGenerations, backupGenerationDiscard, backupRecoverItem, backupPreviousDiscard } = b;
  if (!backupExport || !backupPromptDismiss || !backupImportPrepare || !backupImportApply || !backupImportDiscard || !backupRevert || !backupGenerations || !backupGenerationDiscard || !backupRecoverItem || !backupPreviousDiscard) {
    return null;
  }
  return {
    exportBackup: (password) => backupExport({ password }) as Promise<BackupExportResult>,
    promptDismiss: () => backupPromptDismiss() as Promise<BackupOkResult>,
    importPrepare: (password, local) => backupImportPrepare({ password, local }) as Promise<BackupPrepareResult>,
    importApply: (gen, local) => backupImportApply({ gen, local }) as Promise<BackupOkResult>,
    importDiscard: (gen) => backupImportDiscard({ gen }) as Promise<BackupOkResult>,
    revert: (local) => backupRevert({ local }) as Promise<BackupOkResult>,
    generations: () => backupGenerations() as Promise<BackupGenerationsResult>,
    generationDiscard: (gen) => backupGenerationDiscard({ gen }) as Promise<BackupOkResult>,
    recoverItem: (gen, kind, id) => backupRecoverItem({ gen, kind, id }) as Promise<BackupRecoverResult>,
    previousDiscard: () => backupPreviousDiscard() as Promise<BackupOkResult>,
  };
}
