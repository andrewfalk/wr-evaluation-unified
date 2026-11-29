// 이 브라우저의 데이터 삭제 세대와 환자 기록의 유효 규칙 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98b).
//
// 삭제는 세대 키(`wrEvalUnifiedLocalDataEpoch` = `{ id, clearedAt }`)를 바꾸는 것으로 확정된다. 이 번들이 쓰는 환자 기록
// (자동저장 객체, 저장 목록의 각 항목)에는 탭이 시작할 때 읽은 세대(부팅 세대)의 id를 `epoch`로 넣는다 — 삭제한 적 없는
// 브라우저에서도 `genesis`를 넣는다. 기록이 유효한지는 **읽을 때** 지금 세대와 견주어 정한다(누가 언제 썼든):
//   - 태그가 있으면: 태그 == 지금 세대 id일 때만 유효.
//   - 태그가 없으면(이 기능 전의 번들이 쓴 것): 세대 키가 없거나 `savedAt > clearedAt + 90초`일 때 유효. 90초는 자동저장
//     최대 주기 60초 + 여유다. `savedAt`이 없거나 읽을 수 없으면 세대 키가 있는 한 무효.
//   - 삭제의 뒤처리가 덜 끝난 동안(미완료 표식의 id == 지금 세대 id)에는 시간 규칙을 쓰지 않는다 — 지금 세대의 태그가
//     있는 기록만 유효(삭제가 지우려던 태그 없는 기록이 아직 남아 있을 수 있다).
//   - 세대 키의 값이 깨져 있으면 낯선 세대로 본다(어떤 태그와도 같지 않고, 태그 없는 기록도 무효).
// 읽기 함수는 태그를 떼고 돌려준다(메모리의 모양·내보내기·서버 이전 결과는 그대로다). 옛 앱 목록에는 규칙을 두지 않는다.
//
// 부팅 세대는 모듈 로드 때가 아니라 initLocalDataEpoch()(main.jsx가 첫 렌더 전에 부른다)에서 읽는다. 부르지 않은 채 쓰이면
// 첫 사용 때 읽는다. 테스트는 resetLocalDataEpochForTests()로 되돌린다(src/testing/renderApp.jsx resetAppEnvironment).
import { STORAGE_KEYS } from './keys';

/** 세대 키가 없을 때(삭제한 적 없음)의 세대 id. */
export const GENESIS_EPOCH_ID = 'genesis';
/** 태그 없는 기록을 삭제 뒤 무효로 보는 시간(자동저장 최대 주기 60초 + 여유). */
export const UNTAGGED_GRACE_MS = 90_000;

export type LocalDataEpoch =
  /** 세대 키 없음 — 삭제한 적 없다. */
  | { kind: 'none' }
  | { kind: 'set'; id: string; clearedAt: number }
  /** 세대 키가 있는데 읽을 수 없다 — 낯선 세대. */
  | { kind: 'broken' };

/** 세대 키 원문 해석. */
export function parseLocalDataEpoch(raw: string | null): LocalDataEpoch {
  if (raw === null) return { kind: 'none' };
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === 'object') {
      const { id, clearedAt } = value as { id?: unknown; clearedAt?: unknown };
      if (typeof id === 'string' && id !== '' && typeof clearedAt === 'number' && Number.isFinite(clearedAt)) {
        return { kind: 'set', id, clearedAt };
      }
    }
  } catch {
    // 아래 broken
  }
  return { kind: 'broken' };
}

/** 세대 id — 없으면 genesis, 깨졌으면 null(어떤 태그와도 같지 않다). */
export function epochIdOf(epoch: LocalDataEpoch): string | null {
  if (epoch.kind === 'none') return GENESIS_EPOCH_ID;
  if (epoch.kind === 'set') return epoch.id;
  return null;
}

function readKey(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** 저장소의 세대 키 원문(읽을 수 없으면 null). */
export function readLocalDataEpochRaw(): string | null {
  return readKey(STORAGE_KEYS.localDataEpoch);
}

/** 저장소의 미완료 표식(삭제 중인 세대 id). 없거나 읽을 수 없으면 null. */
export function readLocalDataPendingId(): string | null {
  const raw = readKey(STORAGE_KEYS.localDataPending);
  return raw === null || raw === '' ? null : raw;
}

export interface ValidityContext {
  /** 지금 저장소의 세대. */
  epoch: LocalDataEpoch;
  /** 지금 저장소의 미완료 표식(없으면 null). */
  pendingId: string | null;
  /** 시간 규칙을 쓰지 않는다(마무리·뒤처리 중의 읽기). 미완료 표식의 id == 지금 세대 id이면 저절로 켜진다. */
  strict?: boolean;
}

/** 지금 저장소의 읽기 문맥. */
export function readValidityContext(): ValidityContext {
  return { epoch: parseLocalDataEpoch(readLocalDataEpochRaw()), pendingId: readLocalDataPendingId() };
}

/**
 * 환자 기록(자동저장 객체·저장 목록 항목) 하나가 유효한가 — 위 규칙. 기록이 null·undefined면 던진다(읽기 함수가 예전처럼 깨진
 * 값으로 다뤄 그 키를 지운다 — 예전에는 `item.patients`가 던졌다).
 */
export function isLocalRecordValid(record: unknown, context: ValidityContext): boolean {
  const currentId = epochIdOf(context.epoch);
  if (Object.prototype.hasOwnProperty.call(record, 'epoch')) {
    return currentId !== null && (record as { epoch?: unknown }).epoch === currentId;
  }
  const strict = context.strict === true || (context.pendingId !== null && context.pendingId === currentId);
  if (strict) return false;
  if (context.epoch.kind === 'none') return true;
  if (context.epoch.kind === 'broken') return false;
  const savedAt = (record as { savedAt?: unknown }).savedAt;
  const time = typeof savedAt === 'string' ? Date.parse(savedAt) : Number.NaN;
  return Number.isFinite(time) && time > context.epoch.clearedAt + UNTAGGED_GRACE_MS;
}

// ── 부팅 세대 ───────────────────────────────────────────────────────────────────────────────

let bootEpochRaw: string | null | undefined;

/** 부팅 세대를 읽는다(main.jsx가 첫 렌더 전에). 이미 읽었으면 그대로 둔다. */
export function initLocalDataEpoch(): void {
  if (bootEpochRaw === undefined) bootEpochRaw = readLocalDataEpochRaw();
}

/** 부팅 세대 원문(부르지 않은 채 쓰이면 첫 사용 때 읽는다). */
export function getBootEpochRaw(): string | null {
  initLocalDataEpoch();
  return bootEpochRaw ?? null;
}

/** 이 탭이 쓰는 기록에 넣을 태그 — 부팅 세대 id(깨진 세대면 어떤 세대와도 같지 않은 값). */
export function bootEpochTag(): string {
  return epochIdOf(parseLocalDataEpoch(getBootEpochRaw())) ?? BROKEN_EPOCH_TAG;
}

/** 깨진 세대에서 시작한 탭의 태그(세대 id는 UUID라 겹치지 않는다 — 이 태그의 기록은 늘 무효). */
const BROKEN_EPOCH_TAG = 'broken';

/** 테스트용 — 부팅 세대를 잊는다(다음 사용 때 다시 읽는다). */
export function resetLocalDataEpochForTests(): void {
  bootEpochRaw = undefined;
}

/**
 * 읽은 환자 기록(자동저장 객체·저장 목록 항목)의 모양 — 필드는 호출부(storage.js)가 다룬다. 깨진 기록(객체가 아닌 값)은 예전처럼
 * 그대로 넘기므로 실제로는 객체가 아닐 수 있다(그때 storage.js의 필드 접근은 예전과 같이 undefined).
 */
export type StoredRecord = Record<string, unknown>;

// ── 태그 넣기·떼기 ──────────────────────────────────────────────────────────────────────────

/** 저장할 기록의 사본에 부팅 세대 태그를 넣는다(원본은 그대로 — 메모리의 모양을 바꾸지 않는다). */
export function withEpochTag<T extends object>(record: T): T & { epoch: string } {
  return { ...record, epoch: bootEpochTag() };
}

/** 읽은 기록에서 태그를 뗀 사본. */
export function withoutEpochTag<T extends object>(record: T): Omit<T, 'epoch'> {
  const { epoch: _tag, ...rest } = record as T & { epoch?: unknown };
  return rest;
}

/**
 * 저장 목록 원문(JSON.parse 결과)에서 유효한 항목만, 태그를 떼고. 배열이 아니거나 null 항목이 있으면 던진다(예전 `items.map`·
 * `item.patients`와 같이 깨진 값 — 읽기 함수가 그 키를 지운다).
 */
export function readValidSavedItems(parsed: unknown): StoredRecord[] {
  const context = readValidityContext();
  return (parsed as unknown[])
    .filter((item) => isLocalRecordValid(item, context))
    .map((item) => stripIfObject(item) as StoredRecord);
}

/** 자동저장 원문(JSON.parse 결과)이 유효하면 태그를 뗀 사본, 무효면 null. null이면 던진다(예전 `data.patients`와 같이). */
export function readValidAutoSave(parsed: unknown): StoredRecord | null {
  return isLocalRecordValid(parsed, readValidityContext()) ? (stripIfObject(parsed) as StoredRecord) : null;
}

// 객체가 아닌 값(깨진 기록)은 예전처럼 그대로 넘긴다.
function stripIfObject(value: unknown): unknown {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? withoutEpochTag(value) : value;
}
