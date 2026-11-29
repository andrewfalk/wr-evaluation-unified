// @vitest-environment jsdom
// 관리 키 통로(게이트 D P2-98a) — 지우는 키의 목록과, 통로가 저장소 오류를 그대로 던지는지.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../keys';
import { MANAGED_KEYS, removeManagedItem, setManagedItem } from '../localDataGate';

beforeEach(() => localStorage.clear());
afterEach(() => { vi.restoreAllMocks(); });

describe('localDataGate', () => {
  it('관리 키 = 환자 데이터 셋 + 설정 + 프리셋 + 세션(기기 식별 값·세대 키·sessionStorage 키는 넣지 않는다)', () => {
    expect([...MANAGED_KEYS].sort()).toEqual([
      STORAGE_KEYS.autoSave,
      STORAGE_KEYS.savedItems,
      STORAGE_KEYS.legacySavedItems,
      STORAGE_KEYS.settings,
      STORAGE_KEYS.customPresets,
      STORAGE_KEYS.authSession,
    ].sort());
    for (const key of [STORAGE_KEYS.deviceId, STORAGE_KEYS.localDataEpoch, STORAGE_KEYS.localDataPending,
      STORAGE_KEYS.localDataReloadCount, STORAGE_KEYS.lockClientInstanceId]) {
      expect(MANAGED_KEYS as readonly string[]).not.toContain(key);
    }
  });

  it('쓰기·삭제는 그 키에 그대로 반영된다', () => {
    setManagedItem(STORAGE_KEYS.autoSave, '{"patients":[]}');
    expect(localStorage.getItem(STORAGE_KEYS.autoSave)).toBe('{"patients":[]}');
    removeManagedItem(STORAGE_KEYS.autoSave);
    expect(localStorage.getItem(STORAGE_KEYS.autoSave)).toBeNull();
  });

  it('저장소 오류는 바꾸지 않고 던진다(사용자 문구는 호출부)', () => {
    const quota = Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw quota; });
    expect(() => setManagedItem(STORAGE_KEYS.savedItems, '[]')).toThrow(quota);
  });
});
