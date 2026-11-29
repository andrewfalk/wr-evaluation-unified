// @vitest-environment jsdom
// storage.js의 세대 태그와 읽기 필터(게이트 D P2-98b, 계획 규칙 1·2) — 저장본에 태그, 읽은 결과는 지금과 같은 모양,
// 다른 세대의 기록은 읽지 않음, 독립형(fs) 경로는 그대로, 서버 이전 읽기(S8)도 같은 필터, 옛 번들과의 호환.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import goldenPatients from '../../fixtures/goldenPatients.json';
import { makeBridgeStub } from '../../../testing/bridgeStub';
import { STORAGE_KEYS } from '../../storage/keys';
import { resetLocalDataEpochForTests } from '../../storage/localDataEpoch';
import { deleteSavedItem, loadAutoSave, loadSavedItems, saveAutoSave, savePatientsData } from '../storage';
import { migratePatients } from '../data';
import { collectLocalPatients } from '../../services/localToServerMigrator';

const AUTO = STORAGE_KEYS.autoSave;
const SAVED = STORAGE_KEYS.savedItems;
const EPOCH = STORAGE_KEYS.localDataEpoch;
const PENDING = STORAGE_KEYS.localDataPending;
const CLEARED_AT = Date.parse('2026-11-30T03:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();
const DAY = 86_400_000;
const stored = (key: string) => JSON.parse(localStorage.getItem(key) as string);
const setEpoch = (id: string, clearedAt = CLEARED_AT) => localStorage.setItem(EPOCH, JSON.stringify({ id, clearedAt }));
const P1 = goldenPatients[1];
const P2 = goldenPatients[2];

beforeEach(() => {
  localStorage.clear();
  delete (window as { electron?: unknown }).electron;
  resetLocalDataEpochForTests();
});
afterEach(() => {
  delete (window as { electron?: unknown }).electron;
  resetLocalDataEpochForTests();
});

describe('쓰기에 태그(규칙 1)', () => {
  it('삭제한 적 없는 브라우저에서도 genesis 태그를 넣고, 읽은 결과는 태그가 없는 지금 모양', async () => {
    await saveAutoSave([P1]);
    expect(stored(AUTO).epoch).toBe('genesis');
    const auto = await loadAutoSave();
    expect(Object.keys(auto)).toEqual(['savedAt', 'patients']);
    expect(auto.patients).toEqual(migratePatients([P1]));

    const items = await savePatientsData('A', [P1], []);
    expect(items.map((x: object) => Object.keys(x))).toEqual([['id', 'name', 'count', 'savedAt', 'patients']]); // 메모리 모양 그대로
    expect(stored(SAVED).map((x: { epoch: string }) => x.epoch)).toEqual(['genesis']);
    const loaded = await loadSavedItems();
    expect(loaded.map((x: object) => Object.keys(x))).toEqual([['id', 'name', 'count', 'savedAt', 'patients']]);
    const after = await deleteSavedItem('nope', loaded);
    expect(after.map((x: object) => Object.keys(x))).toEqual([['id', 'name', 'count', 'savedAt', 'patients']]);
    expect(stored(SAVED).map((x: { epoch: string }) => x.epoch)).toEqual(['genesis']);
  });

  it('태그는 이 탭의 부팅 세대 — 저장 목록을 다시 쓰면 옛 번들이 남긴 항목에도 넣는다(삭제한 적 없는 브라우저)', async () => {
    localStorage.setItem(SAVED, JSON.stringify([{ id: 'old', name: '옛', count: 1, savedAt: iso(CLEARED_AT), patients: [P1] }]));
    const loaded = await loadSavedItems();
    expect(loaded.map((x: { name: string }) => x.name)).toEqual(['옛']);
    await savePatientsData('새', [P2], loaded);
    expect(stored(SAVED).map((x: { name: string; epoch: string }) => [x.name, x.epoch])).toEqual([['옛', 'genesis'], ['새', 'genesis']]);
  });

  it('태그는 이 탭의 부팅 세대 — 삭제 뒤에 시작한 탭은 그 세대 id를 넣는다', async () => {
    setEpoch('e1');
    await savePatientsData('새', [P2], []);
    expect(stored(SAVED).map((x: { name: string; epoch: string }) => [x.name, x.epoch])).toEqual([['새', 'e1']]);
  });
});

describe('읽기 필터(규칙 2)', () => {
  it('다른 세대의 태그가 붙은 기록은 읽지 않는다(저장소에서 지우지는 않는다 — 정리는 따로)', async () => {
    await savePatientsData('A', [P1], []); // (이름 붙여 저장은 자동저장을 지우므로 먼저)
    await saveAutoSave([P1]);
    setEpoch('e2'); // 다른 탭이 삭제했다
    await expect(loadAutoSave()).resolves.toBeNull();
    await expect(loadSavedItems()).resolves.toEqual([]);
    expect(localStorage.getItem(AUTO)).not.toBeNull();
    expect(localStorage.getItem(SAVED)).not.toBeNull();
  });

  it('태그 없는 기록(옛 번들): 세대 키가 없으면 읽고, 있으면 언제 썼든 읽지 않는다', async () => {
    localStorage.setItem(AUTO, JSON.stringify({ savedAt: iso(CLEARED_AT), patients: [P1] }));
    await expect(loadAutoSave()).resolves.toEqual({ savedAt: iso(CLEARED_AT), patients: migratePatients([P1]) });
    setEpoch('e1');
    for (const savedAt of [iso(CLEARED_AT + 1000), iso(CLEARED_AT + DAY), iso(CLEARED_AT - DAY)]) {
      localStorage.setItem(AUTO, JSON.stringify({ savedAt, patients: [P1] }));
      await expect(loadAutoSave()).resolves.toBeNull();
    }
  });

  it('뒤처리가 덜 끝난 동안(표식 == 지금 세대)에도 지금 세대의 태그가 있는 기록만 읽는다', async () => {
    setEpoch('e1');
    localStorage.setItem(PENDING, 'e1');
    localStorage.setItem(SAVED, JSON.stringify([
      { id: 'u', name: '태그 없음', count: 1, savedAt: iso(CLEARED_AT + DAY), patients: [P1] },
      { id: 't', name: '지금 세대', count: 1, savedAt: iso(CLEARED_AT + 1000), patients: [P2], epoch: 'e1' },
    ]));
    expect((await loadSavedItems()).map((x: { name: string }) => x.name)).toEqual(['지금 세대']);
  });

  it('깨진 JSON은 예전처럼 그 키를 지운다 · 세대 키가 깨져 있으면 아무 기록도 읽지 않는다', async () => {
    localStorage.setItem(AUTO, 'null');
    await expect(loadAutoSave()).resolves.toBeNull();
    expect(localStorage.getItem(AUTO)).toBeNull();
    localStorage.setItem(SAVED, '[null]');
    await expect(loadSavedItems()).resolves.toEqual([]);
    expect(localStorage.getItem(SAVED)).toBeNull();

    await saveAutoSave([P1]);
    localStorage.setItem(EPOCH, '{bad');
    await expect(loadAutoSave()).resolves.toBeNull();
  });

  it('서버 이전의 로컬 읽기(collectLocalPatients, 셸 IPC 없음)도 다른 세대의 기록을 모으지 않는다', async () => {
    await savePatientsData('A', [P2], []);
    await saveAutoSave([P1]);
    expect((await collectLocalPatients()).map((p: { id: string }) => p.id).sort()).toEqual([P1.id, P2.id].sort());
    setEpoch('e2');
    await expect(collectLocalPatients()).resolves.toEqual([]);
  });
});

describe('독립형(fs 브리지) 경로는 그대로(규칙 10)', () => {
  it('파일에 태그를 넣지 않고, 세대 키가 있어도 걸러 읽지 않는다', async () => {
    const files: { autoSave: unknown } = { autoSave: null };
    (window as { electron?: unknown }).electron = makeBridgeStub('standalone', {
      overrides: {
        fsSaveAutoSave: async (data: unknown) => { files.autoSave = structuredClone(data); },
        fsLoadAutoSave: async () => structuredClone(files.autoSave),
      },
    });
    await saveAutoSave([P1]);
    expect(Object.keys(files.autoSave as object)).toEqual(['savedAt', 'patients']);
    setEpoch('e2');
    expect((await loadAutoSave()).patients).toEqual(migratePatients([P1]));
  });
});

describe('옛 번들과의 호환(되돌린 버전이 태그 있는 저장소를 읽고 다시 쓴다)', () => {
  // 기준 커밋(867c5c9) storage.js의 웹 경로 그대로 — loadSavedItems의 `{ ...item }`와 savePatientsData의 목록 다시 쓰기.
  function oldLoadSavedItems() {
    const s = localStorage.getItem(SAVED);
    if (!s) return [];
    return JSON.parse(s).map((item: { patients?: unknown[] }) => ({ ...item, patients: item.patients ? migratePatients(item.patients) : [] }));
  }
  function oldSavePatientsData(saveName: string, patients: unknown[], savedItems: { name: string }[]) {
    const item = { id: crypto.randomUUID(), name: saveName, count: patients.length, savedAt: new Date().toISOString(), patients };
    const existingIndex = savedItems.findIndex((x) => x.name === saveName);
    const items = existingIndex >= 0 ? savedItems.map((x, i) => (i === existingIndex ? item : x)) : [...savedItems, item];
    localStorage.setItem(SAVED, JSON.stringify(items));
    localStorage.removeItem(AUTO);
    return items;
  }

  it('옛 읽기·쓰기를 거쳐도 이 번들이 넣은 태그가 남고, 옛 번들이 새로 쓴 항목에는 태그가 없다', async () => {
    await savePatientsData('새 번들', [P1], []);
    const oldLoaded = oldLoadSavedItems();
    oldSavePatientsData('옛 번들', [P2], oldLoaded);
    expect(stored(SAVED).map((x: { name: string; epoch?: string }) => [x.name, x.epoch])).toEqual([['새 번들', 'genesis'], ['옛 번들', undefined]]);
    // 삭제한 적 없는 브라우저 — 이 번들은 둘 다 읽는다(모양은 지금과 같다)
    expect((await loadSavedItems()).map((x: object) => Object.keys(x))).toEqual([
      ['id', 'name', 'count', 'savedAt', 'patients'],
      ['id', 'name', 'count', 'savedAt', 'patients'],
    ]);
  });
});
