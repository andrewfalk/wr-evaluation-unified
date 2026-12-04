// 세대 전환 뒤 설정 맞추기(REFACTORING_ROADMAP Phase 3 P3-27b — 구간 B 계획 8절 2단계 · 3단계, 멈춤 ② 넘김).
//
// 가져오기 · 되돌리기 · 세대 고르기로 정본 세대가 바뀌면 셸은 쓰기 관문을 닫고 pendingSettingsResync를 세운다. 화면은 셸의 설정
// (복원된 세대의 settings)으로 localStorage 사본을 맞추고 → 셸에 알린다(store-settings-resynced). 셸이 관찰을 켠 뒤 직접 창을 다시
// 불러오고, 그 불러오기가 끝난 것을 보고서야 쓰기를 연다. 이 표시가 남은 채 다시 켜져도 시작할 때 이것을 먼저 한다.
// 옛 AI 키 칸(정리 전 localStorage)은 지우지 않는다(keepLocalAiKeys — P3-25b).
import { writeStoredSettings } from '../storage/settingsStore';
import { runLocalDataWrite } from '../storage/localDataGate';
import { keepLocalAiKeys } from './aiKeys';

export interface SettingsResyncDeps {
  /** 셸의 설정 읽기(fs-load-settings — 키 칸은 셸이 빼고 준다). 없으면 null */
  loadShellSettings: () => Promise<unknown>;
  /** store-settings-resynced(셸이 이어서 창을 다시 불러온다) */
  notifyResynced: () => Promise<unknown>;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * 셸의 설정으로 localStorage 사본을 맞추고 알린다. 셸이 거부하면 false — 쓰기는 닫힌 채로 남는다(화면의 다시 시도 · 다음 시작).
 */
export async function resyncSettings(deps: SettingsResyncDeps): Promise<boolean> {
  const shell = await deps.loadShellSettings();
  // 복원된 세대에 설정이 없으면 기본값으로(빈 설정) — 옛 세대의 설정 사본을 그대로 두지 않는다
  const next = isPlainObject(shell) ? shell : {};
  await runLocalDataWrite(() => writeStoredSettings(keepLocalAiKeys(next)));
  const r = await deps.notifyResynced();
  return isPlainObject(r) && r.ok === true;
}
