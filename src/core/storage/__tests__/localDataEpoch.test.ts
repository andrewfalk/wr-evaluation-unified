// @vitest-environment jsdom
// 삭제 세대와 환자 기록의 유효 규칙(게이트 D P2-98b, 계획 규칙 1·2) — 순수 판정 표 + 부팅 세대 + 태그 넣기·떼기.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '../keys';
import {
  GENESIS_EPOCH_ID, UNTAGGED_GRACE_MS, bootEpochTag, epochIdOf, getBootEpochRaw, initLocalDataEpoch, isLocalRecordValid,
  parseLocalDataEpoch, readValidAutoSave, readValidSavedItems, readValidityContext, resetLocalDataEpochForTests,
  withEpochTag, withoutEpochTag, type LocalDataEpoch, type ValidityContext,
} from '../localDataEpoch';

const CLEARED_AT = Date.parse('2026-11-30T03:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();
const NONE: LocalDataEpoch = { kind: 'none' };
const SET: LocalDataEpoch = { kind: 'set', id: 'epoch-b', clearedAt: CLEARED_AT };
const BROKEN: LocalDataEpoch = { kind: 'broken' };
const ctx = (epoch: LocalDataEpoch, pendingId: string | null = null, strict?: boolean): ValidityContext => ({ epoch, pendingId, strict });

beforeEach(() => {
  localStorage.clear();
  resetLocalDataEpochForTests();
});
afterEach(() => {
  resetLocalDataEpochForTests();
});

describe('parseLocalDataEpoch', () => {
  it('없으면 none, { id, clearedAt }이면 set', () => {
    expect(parseLocalDataEpoch(null)).toEqual({ kind: 'none' });
    expect(parseLocalDataEpoch(JSON.stringify({ id: 'x', clearedAt: 5 }))).toEqual({ kind: 'set', id: 'x', clearedAt: 5 });
  });

  it.each([
    ['깨진 JSON', '{bad'],
    ['객체 아님', '5'],
    ['null', 'null'],
    ['id 없음', '{"clearedAt":5}'],
    ['id 빈 문자열', '{"id":"","clearedAt":5}'],
    ['id가 문자열 아님', '{"id":7,"clearedAt":5}'],
    ['clearedAt 없음', '{"id":"x"}'],
    ['clearedAt이 문자열', '{"id":"x","clearedAt":"5"}'],
    ['빈 문자열', ''],
  ])('%s → broken(낯선 세대)', (_label, raw) => {
    expect(parseLocalDataEpoch(raw)).toEqual({ kind: 'broken' });
  });

  it('세대 id: none → genesis, set → id, broken → null', () => {
    expect(epochIdOf(NONE)).toBe(GENESIS_EPOCH_ID);
    expect(epochIdOf(SET)).toBe('epoch-b');
    expect(epochIdOf(BROKEN)).toBeNull();
  });
});

describe('isLocalRecordValid — 유효 규칙 표', () => {
  const tagged = (epoch: unknown) => ({ savedAt: iso(CLEARED_AT + 10 * UNTAGGED_GRACE_MS), patients: [], epoch });
  const untagged = (savedAt?: unknown) => (savedAt === undefined ? { patients: [] } : { savedAt, patients: [] });

  it.each([
    // [설명, 기록, 문맥, 기대]
    ['태그 genesis × 세대 없음 → 유효', tagged('genesis'), ctx(NONE), true],
    ['태그 다른 값 × 세대 없음 → 무효', tagged('epoch-b'), ctx(NONE), false],
    ['태그 == 지금 세대 → 유효', tagged('epoch-b'), ctx(SET), true],
    ['태그 genesis × 세대 있음 → 무효(삭제 전 기록)', tagged('genesis'), ctx(SET), false],
    ['태그 옛 세대 × 세대 있음 → 무효', tagged('epoch-a'), ctx(SET), false],
    ['태그 null × 세대 없음 → 무효(태그가 있는 것으로 본다)', tagged(null), ctx(NONE), false],
    ['태그 있음 × 깨진 세대 → 무효', tagged('broken'), ctx(BROKEN), false],
    ['태그 없음 × 세대 없음 → 유효(옛 번들, 삭제한 적 없음)', untagged(iso(0)), ctx(NONE), true],
    ['태그 없음 · savedAt 없음 × 세대 없음 → 유효', untagged(), ctx(NONE), true],
    ['태그 없음 × 세대 있음 · 삭제 + 90초 뒤 → 유효(되돌린 버전이 쓴 정상 데이터)', untagged(iso(CLEARED_AT + UNTAGGED_GRACE_MS + 1)), ctx(SET), true],
    ['태그 없음 × 세대 있음 · 삭제 + 정확히 90초 → 무효', untagged(iso(CLEARED_AT + UNTAGGED_GRACE_MS)), ctx(SET), false],
    ['태그 없음 × 세대 있음 · 삭제 직후 → 무효(옛 번들 탭의 늦은 쓰기)', untagged(iso(CLEARED_AT + 1000)), ctx(SET), false],
    ['태그 없음 × 세대 있음 · 삭제 전 → 무효', untagged(iso(CLEARED_AT - 1000)), ctx(SET), false],
    ['태그 없음 · savedAt 없음 × 세대 있음 → 무효', untagged(), ctx(SET), false],
    ['태그 없음 · savedAt 읽을 수 없음 × 세대 있음 → 무효', untagged('x'), ctx(SET), false],
    ['태그 없음 · savedAt 숫자 × 세대 있음 → 무효', untagged(CLEARED_AT + 10 * UNTAGGED_GRACE_MS), ctx(SET), false],
    ['태그 없음 × 깨진 세대 → 무효', untagged(iso(CLEARED_AT + 10 * UNTAGGED_GRACE_MS)), ctx(BROKEN), false],
    ['태그 없음 × 미래의 clearedAt(시계) → 무효', untagged(iso(CLEARED_AT)), ctx({ kind: 'set', id: 'epoch-b', clearedAt: CLEARED_AT + 3_600_000 }), false],
    ['태그 없음 × 뒤처리 중(표식 == 지금 세대) → 90초 뒤여도 무효', untagged(iso(CLEARED_AT + 10 * UNTAGGED_GRACE_MS)), ctx(SET, 'epoch-b'), false],
    ['태그 == 지금 세대 × 뒤처리 중 → 유효', tagged('epoch-b'), ctx(SET, 'epoch-b'), true],
    ['태그 없음 × 표식이 다른 id(확정 전 흔적) → 시간 규칙대로 유효', untagged(iso(CLEARED_AT + 10 * UNTAGGED_GRACE_MS)), ctx(SET, 'epoch-c'), true],
    ['태그 없음 × strict(마무리·뒤처리의 읽기) → 무효', untagged(iso(CLEARED_AT + 10 * UNTAGGED_GRACE_MS)), ctx(SET, null, true), false],
    ['태그 없음 × strict · 세대 없음 → 무효', untagged(iso(0)), ctx(NONE, null, true), false],
  ])('%s', (_label, record, context, expected) => {
    expect(isLocalRecordValid(record, context)).toBe(expected);
  });

  it('null·undefined 기록은 던진다(읽기 함수가 깨진 값으로 다뤄 키를 지운다)', () => {
    expect(() => isLocalRecordValid(null, ctx(NONE))).toThrow(TypeError);
    expect(() => isLocalRecordValid(undefined, ctx(NONE))).toThrow(TypeError);
  });
});

describe('저장소의 문맥과 부팅 세대', () => {
  it('readValidityContext는 지금 세대 키와 미완료 표식을 읽는다', () => {
    expect(readValidityContext()).toEqual({ epoch: { kind: 'none' }, pendingId: null });
    localStorage.setItem(STORAGE_KEYS.localDataEpoch, JSON.stringify({ id: 'e1', clearedAt: 1 }));
    localStorage.setItem(STORAGE_KEYS.localDataPending, 'e1');
    expect(readValidityContext()).toEqual({ epoch: { kind: 'set', id: 'e1', clearedAt: 1 }, pendingId: 'e1' });
  });

  it('부팅 세대는 처음 읽은 값을 유지하고(init은 한 번만), 되돌리면 다시 읽는다', () => {
    initLocalDataEpoch();
    expect(getBootEpochRaw()).toBeNull();
    expect(bootEpochTag()).toBe('genesis');
    localStorage.setItem(STORAGE_KEYS.localDataEpoch, JSON.stringify({ id: 'e1', clearedAt: 1 }));
    initLocalDataEpoch();
    expect(bootEpochTag()).toBe('genesis');
    resetLocalDataEpochForTests();
    expect(bootEpochTag()).toBe('e1'); // 부르지 않은 채 쓰이면 첫 사용 때 읽는다
  });

  it('깨진 세대에서 시작한 탭의 태그는 어떤 세대와도 같지 않다', () => {
    localStorage.setItem(STORAGE_KEYS.localDataEpoch, '{bad');
    const record = withEpochTag({ savedAt: iso(0) });
    expect(isLocalRecordValid(record, readValidityContext())).toBe(false);
    expect(isLocalRecordValid(record, ctx(NONE))).toBe(false);
  });
});

describe('태그 넣기·떼기', () => {
  it('넣기는 사본에만 부팅 세대 id를, 떼기는 epoch만 뺀 사본', () => {
    const original = { savedAt: 'x', patients: [1] };
    const tagged = withEpochTag(original);
    expect(tagged).toEqual({ savedAt: 'x', patients: [1], epoch: 'genesis' });
    expect(original).toEqual({ savedAt: 'x', patients: [1] });
    expect(withoutEpochTag(tagged)).toEqual(original);
    expect(Object.keys(withoutEpochTag(tagged))).toEqual(['savedAt', 'patients']);
  });

  it('readValidSavedItems: 유효한 항목만 태그를 떼고, 배열이 아니거나 null 항목이면 던진다', () => {
    localStorage.setItem(STORAGE_KEYS.localDataEpoch, JSON.stringify({ id: 'e1', clearedAt: CLEARED_AT }));
    const items = [
      { id: 'a', savedAt: iso(CLEARED_AT), patients: [], epoch: 'e1' },
      { id: 'b', savedAt: iso(CLEARED_AT), patients: [], epoch: 'genesis' },
      { id: 'c', savedAt: iso(CLEARED_AT + 1000), patients: [] },
      { id: 'd', savedAt: iso(CLEARED_AT + 2 * UNTAGGED_GRACE_MS), patients: [] },
    ];
    expect(readValidSavedItems(items)).toEqual([
      { id: 'a', savedAt: iso(CLEARED_AT), patients: [] },
      { id: 'd', savedAt: iso(CLEARED_AT + 2 * UNTAGGED_GRACE_MS), patients: [] },
    ]);
    expect(() => readValidSavedItems(5)).toThrow(TypeError);
    expect(() => readValidSavedItems(null)).toThrow(TypeError);
    expect(() => readValidSavedItems([null])).toThrow(TypeError);
  });

  it('readValidAutoSave: 유효하면 태그를 뗀 사본, 무효면 null, null이면 던진다', () => {
    expect(readValidAutoSave({ savedAt: 'x', patients: [], epoch: 'genesis' })).toEqual({ savedAt: 'x', patients: [] });
    expect(readValidAutoSave({ savedAt: 'x', patients: [], epoch: 'other' })).toBeNull();
    expect(() => readValidAutoSave(null)).toThrow(TypeError);
  });
});
