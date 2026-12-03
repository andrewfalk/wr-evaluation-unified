// 독립형 저장소의 상태 파일·시작 판정·재부팅 확인(REFACTORING_ROADMAP Phase 3 P3-23d — 미연결 모듈의 시험).
// 계획 3절의 시작 판정 표 · 1절의 세대 분류 · 원칙 4의 영속성 조건(재부팅 확인, 멈춤 ① 사용자 결정).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const {
  createStoreState, decideStart, classifyGens, observeReboot, durabilityRecord, defaultPointer, defaultMeta, validatePointer, REBOOT_MARGIN_MS,
} = require('../main/fs/storeState.js');
const { createAtomicFile } = require('../main/fs/atomicFile.js');
const { createFaultFs } = require('../../scripts/lib/faultFs.cjs');

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-state-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

const gen = (n, o = {}) => ({ n, dir: `gen-${n}`, active: false, prepared: null, hasEncData: true, ...o });
const ok = (pointer) => ({ state: 'ok', pointer });
const gensOk = (gens, secureExists = true) => ({ state: 'ok', secureExists, gens });
const encPointer = (o = {}) => defaultPointer({ mode: 'encrypted', phase: 'done', everEncrypted: true, gen: 1, ...o });

describe('상태 파일', () => {
  it('포인터는 원자적으로 쓰고 되읽어 대조한다 — 모양이 틀리면 쓰지 않는다', () => {
    const st = createStoreState({ atomic: createAtomicFile(), dataDir: tmp });
    expect(st.readPointer()).toEqual({ state: 'absent' });
    st.writePointer(encPointer());
    expect(st.readPointer()).toEqual({ state: 'ok', pointer: encPointer() });
    expect(() => st.writePointer({ ...encPointer(), mode: 'weird' })).toThrow(/invalid pointer/);
    expect(st.readPointer().pointer.mode).toBe('encrypted');
  });

  it('포인터를 읽지 못하면(깨짐·모양 틀림·입출력 오류) 읽지 못함으로 — 다시 만들지 않는다', () => {
    const st = createStoreState({ atomic: createAtomicFile(), dataDir: tmp });
    fs.writeFileSync(path.join(tmp, 'store-pointer.json'), '{ broken');
    expect(st.readPointer()).toEqual({ state: 'unreadable', reason: 'json' });
    fs.writeFileSync(path.join(tmp, 'store-pointer.json'), JSON.stringify({ v: 1 }));
    expect(st.readPointer()).toEqual({ state: 'unreadable', reason: 'shape' });
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op) => op === 'readFileSync', code: 'EIO' } });
    expect(createStoreState({ atomic: createAtomicFile({ fs: ff.fs }), dataDir: tmp }).readPointer()).toEqual({ state: 'unreadable', reason: 'EIO' });
    expect(fs.readFileSync(path.join(tmp, 'store-pointer.json'), 'utf8')).toBe(JSON.stringify({ v: 1 }));
  });

  it('포인터 되읽기가 다르면 던진다', () => {
    let n = 0;
    const real = createAtomicFile();
    const atomic = { ...real, readStrict: (p) => (n++ === 0 ? { state: 'ok', data: Buffer.from('other') } : real.readStrict(p)) };
    expect(() => createStoreState({ atomic, dataDir: tmp }).writePointer(encPointer())).toThrow(/readback/);
  });

  it('메타를 읽지 못하거나 없으면 보수적인 빈 값(대조 해시 없음)으로 다시 만든다', () => {
    const st = createStoreState({ atomic: createAtomicFile(), dataDir: tmp });
    expect(st.readMeta()).toEqual({ meta: defaultMeta(), rebuilt: true, reason: 'absent' });
    fs.writeFileSync(path.join(tmp, 'store-meta.json'), 'x');
    expect(st.readMeta()).toMatchObject({ rebuilt: true, reason: 'json', meta: { verified: {} } });
    st.writeMeta({ ...defaultMeta(), verified: { 'saved/a': 'h' } });
    expect(st.readMeta()).toMatchObject({ rebuilt: false, meta: { verified: { 'saved/a': 'h' } } });
  });

  it('세대 목록: ACTIVE·PREPARED·암호화 데이터 유무', () => {
    const st = createStoreState({ atomic: createAtomicFile(), dataDir: tmp });
    fs.mkdirSync(path.join(tmp, 'secure', 'gen-2', 'saved'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'secure', 'gen-2', 'saved', 'a.enc'), 'x');
    st.writeActive(1, 0);
    st.writePrepared(3, { items: [] });
    fs.mkdirSync(path.join(tmp, 'secure', 'not-a-gen'));
    const l = st.listGens();
    expect(l.state).toBe('ok');
    expect(l.gens.map((g) => [g.n, g.active, !!g.prepared, g.hasEncData])).toEqual([[1, true, false, false], [2, false, false, true], [3, false, true, false]]);
  });

  it('포인터 모양 검사: 두 표식은 true·false·unknown만', () => {
    expect(validatePointer(defaultPointer({ fileStoreInitialized: 'unknown' }))).toBeTruthy();
    expect(validatePointer(defaultPointer({ presetsInitialized: 'maybe' }))).toBeNull();
  });
});

describe('시작 판정(3절 표)', () => {
  const kc = (state) => ({ state });
  const run = (o) => decideStart({ archiveExists: false, cryptoOk: true, keyCheck: kc('ok'), ...o });

  it('이력 없음 + 암호화 가능 → 이전(평문이 없으면 빈 암호화 저장소)', () => {
    expect(run({ pointerRead: { state: 'absent' }, gensRead: gensOk([], false) })).toEqual({ action: 'migrate', pointer: null });
  });
  it('이력 없음 + 암호화 불가 → 평문(시작 때마다 다시 판정)', () => {
    expect(run({ pointerRead: { state: 'absent' }, gensRead: gensOk([], false), cryptoOk: false })).toEqual({ action: 'plain', pointer: null });
    const plainPtr = defaultPointer();
    expect(run({ pointerRead: ok(plainPtr), gensRead: gensOk([], false), cryptoOk: false })).toEqual({ action: 'plain', pointer: plainPtr });
    expect(run({ pointerRead: ok(plainPtr), gensRead: gensOk([], false), cryptoOk: true })).toEqual({ action: 'migrate', pointer: plainPtr });
  });
  it('이력 있음 + 가능 + 키 맞음 → 암호화로 연다', () => {
    const p = encPointer();
    expect(run({ pointerRead: ok(p), gensRead: gensOk([gen(1, { active: true })]) })).toEqual({ action: 'open_encrypted', pointer: p, rebuiltPointer: false });
  });
  it('이력 있음 + 가능 + 키 다름·못 읽음·없음 → locked(key_changed)', () => {
    for (const s of ['mismatch', 'unreadable', 'absent']) {
      expect(run({ pointerRead: ok(encPointer()), gensRead: gensOk([gen(1, { active: true })]), keyCheck: kc(s) })).toEqual({ action: 'locked', reason: 'key_changed' });
    }
  });
  it('이력 있음 + 암호화 불가 → locked(crypto_unavailable) — 평문으로 열지 않는다', () => {
    expect(run({ pointerRead: ok(encPointer()), gensRead: gensOk([gen(1, { active: true })]), cryptoOk: false })).toEqual({ action: 'locked', reason: 'crypto_unavailable' });
  });
  it('이력 있음 + secure\\ 없음 → locked(store_missing)', () => {
    expect(run({ pointerRead: ok(encPointer()), gensRead: gensOk([], false) })).toEqual({ action: 'locked', reason: 'store_missing' });
    expect(run({ pointerRead: { state: 'absent' }, gensRead: gensOk([], false), archiveExists: true })).toEqual({ action: 'locked', reason: 'store_missing' });
  });
  it('이력의 세 근거: everEncrypted · 암호화 파일이 든 세대(ACTIVE 무관) · 보관 목록', () => {
    const plainPtr = defaultPointer();
    expect(run({ pointerRead: ok(plainPtr), gensRead: gensOk([gen(2)]), cryptoOk: false })).toEqual({ action: 'locked', reason: 'crypto_unavailable' });
    expect(run({ pointerRead: ok(plainPtr), gensRead: gensOk([], true), archiveExists: true, cryptoOk: false })).toEqual({ action: 'locked', reason: 'crypto_unavailable' });
  });
  it('포인터를 읽지 못함 → locked(state_unreadable)', () => {
    expect(run({ pointerRead: { state: 'unreadable', reason: 'json' }, gensRead: gensOk([gen(1, { active: true })]) })).toEqual({ action: 'locked', reason: 'state_unreadable' });
    expect(run({ pointerRead: { state: 'absent' }, gensRead: { state: 'unreadable', reason: 'EIO' } })).toEqual({ action: 'locked', reason: 'state_unreadable' });
  });
  it('포인터 없음 + ACTIVE 세대 하나뿐 → 다시 만든다(두 표식 unknown)', () => {
    const r = run({ pointerRead: { state: 'absent' }, gensRead: gensOk([gen(3, { active: true })]) });
    expect(r).toMatchObject({ action: 'open_encrypted', rebuiltPointer: true, pointer: { gen: 3, everEncrypted: true, fileStoreInitialized: 'unknown', presetsInitialized: 'unknown' } });
  });
  it('포인터 없음 + 세대 여럿이거나 ACTIVE 없는 세대 → locked(store_ambiguous)', () => {
    expect(run({ pointerRead: { state: 'absent' }, gensRead: gensOk([gen(1, { active: true }), gen(2, { active: true })]) })).toEqual({ action: 'locked', reason: 'store_ambiguous' });
    expect(run({ pointerRead: { state: 'absent' }, gensRead: gensOk([gen(1, { active: true }), gen(2)]) })).toEqual({ action: 'locked', reason: 'store_ambiguous' });
    expect(run({ pointerRead: { state: 'absent' }, gensRead: gensOk([gen(1)]) })).toEqual({ action: 'locked', reason: 'store_ambiguous' });
  });
  it('가리키지 않는데 ACTIVE가 있는 세대(포인터가 옛 값으로 돌아간 흔적) → locked(store_ambiguous)', () => {
    expect(run({ pointerRead: ok(encPointer()), gensRead: gensOk([gen(1, { active: true }), gen(2, { active: true })]) })).toEqual({ action: 'locked', reason: 'store_ambiguous' });
  });
  it('정본 전환 전의 만들다 만 gen-1(포인터 migrating · ACTIVE 없음 · 보관 목록 없음)은 이전을 이어 간다 — 암호화 불가면 잠근다', () => {
    const p = defaultPointer({ mode: 'encrypted', phase: 'migrating' });
    expect(run({ pointerRead: ok(p), gensRead: gensOk([gen(1)]) })).toEqual({ action: 'migrate', pointer: p });
    expect(run({ pointerRead: ok(p), gensRead: gensOk([gen(1)]), cryptoOk: false })).toEqual({ action: 'locked', reason: 'crypto_unavailable' });
  });
  it('포인터가 가리키는 세대가 없으면 locked(store_missing)', () => {
    expect(run({ pointerRead: ok(encPointer({ gen: 4 })), gensRead: gensOk([gen(1, { active: true })]) })).toMatchObject({ action: 'locked' });
  });
});

describe('세대 분류(1절)', () => {
  it('가리킴 · retired · ACTIVE 있는데 가리키지 않음(모호) · ACTIVE 없음(적용 전)', () => {
    const p = encPointer({ gen: 3, prevGen: 2, retired: [1] });
    expect(classifyGens(p, [gen(1, { active: true }), gen(2, { active: true }), gen(3, { active: true }), gen(4), gen(5, { active: true })]))
      .toEqual({ pointed: [2, 3], retired: [1], ambiguous: [5], unapplied: [4] });
  });
});

describe('재부팅 확인(원칙 4 — 멈춤 ① 사용자 결정)', () => {
  const H = 3_600_000;
  const W = Date.UTC(2026, 11, 3, 9, 0, 0);
  const rec0 = durabilityRecord({ now: W, uptimeMs: 10 * H }); // 쓴 순간: 부팅 뒤 10시간

  it('가동 시간이 적어 둔 값보다 작으면 그 시작만으로 확실', () => {
    expect(observeReboot(rec0, { now: W + H, uptimeMs: 5 * 60_000, startId: 's1' }).confirmed).toBe(true);
  });
  it('부팅 시각이 쓴 시각보다 뒤인 것을 서로 다른 두 시작에서 봐야 인정한다', () => {
    const r1 = observeReboot(rec0, { now: W + 20 * H, uptimeMs: 11 * H, startId: 's1' }); // 부팅 = W+9h > W
    expect(r1).toMatchObject({ confirmed: false, candidates: ['s1'] });
    expect(observeReboot(r1, { now: W + 21 * H, uptimeMs: 12 * H, startId: 's1' }).confirmed).toBe(false); // 같은 시작은 한 번
    expect(observeReboot(r1, { now: W + 21 * H, uptimeMs: 12 * H, startId: 's2' }).confirmed).toBe(true);
  });
  it('시계가 뒤로 갔으면 보류(아무것도 바꾸지 않는다)', () => {
    const r1 = observeReboot(rec0, { now: W + 20 * H, uptimeMs: 11 * H, startId: 's1' });
    expect(observeReboot(r1, { now: W - H, uptimeMs: 30 * H, startId: 's2' })).toEqual(r1);
  });
  it('시계가 앞으로 튄 한 번의 관찰은 이어 붙이지 않는다(그 뒤 재부팅 없음이 보이면 후보를 비운다)', () => {
    // 재부팅 없이 시계만 +2일 튄 시작 → 후보
    const r1 = observeReboot(rec0, { now: W + 48 * H + 5 * 60_000, uptimeMs: 10 * H + 5 * 60_000, startId: 's1' });
    expect(r1.candidates).toEqual(['s1']);
    // 시계가 바로잡힌 다음 시작(재부팅 없음) → 부팅 시각이 쓴 시각보다 앞 → 후보 비움
    const r2 = observeReboot(r1, { now: W + 2 * H, uptimeMs: 12 * H, startId: 's2' });
    expect(r2).toMatchObject({ candidates: [], confirmed: false });
  });
  it('빠른 시작·최대 절전(가동 시간이 이어짐)은 재부팅으로 세지 않는다', () => {
    let r = rec0;
    for (let i = 1; i <= 5; i += 1) r = observeReboot(r, { now: W + i * 24 * H, uptimeMs: 10 * H + i * 24 * H, startId: `s${i}` });
    expect(r.confirmed).toBe(false);
  });
  it('여유(5초) 안의 차이는 후보가 아니다', () => {
    expect(observeReboot(rec0, { now: W + REBOOT_MARGIN_MS, uptimeMs: 0 + 1, startId: 's1' }).confirmed).toBe(true); // 가동 시간 감소는 확실
    const r = durabilityRecord({ now: W, uptimeMs: 1000 });
    expect(observeReboot(r, { now: W + 10 * H, uptimeMs: 10 * H - 3000, startId: 's1' }).candidates).toEqual([]);
  });
  it('한 번 확인되면 그대로', () => {
    const c = observeReboot(rec0, { now: W + H, uptimeMs: 1000, startId: 's1' });
    expect(observeReboot(c, { now: W - 100 * H, uptimeMs: 999 * H, startId: 's2' }).confirmed).toBe(true);
  });
});

// 전수 점검(4회차 전): 상태 파일의 남은 임시 파일 — 지우는 길(상태 파일만) × 최종 파일 있음·없음 × 온전함
describe('상태 파일의 남은 임시 파일 복구(시작 때)', () => {
  const { recoverStateTemps } = require('../main/fs/storeState.js');
  it('최종 파일이 있으면 임시 파일을 버리고(옛 최종이 정본), 없고 온전하면 이름 바꾸기를 마저 하며, 깨졌으면 버린다 — 데이터 항목의 임시 파일은 건드리지 않는다', () => {
    const dataDir = path.join(tmp, 'd');
    const atomic = createAtomicFile();
    const state = createStoreState({ atomic, dataDir });
    fs.mkdirSync(path.join(dataDir, 'secure', 'gen-2', 'saved'), { recursive: true });
    fs.mkdirSync(path.join(dataDir, 'secure', 'gen-1', 'pending-delete', 'b1'), { recursive: true });
    const w = (rel, text) => fs.writeFileSync(path.join(dataDir, ...rel.split('/')), text);
    w('store-meta.json', '{"v":1,"old":true}');
    w('store-meta.json.1-1-aa.tmp', '{"v":1,"new":true}'); // 최종 있음 → 버림
    w('store-pointer.json.1-2-bb.tmp', '{"v":1}'); // 최종 없음 + 온전 → 마저 함
    w('secure/gen-2/ACTIVE.1-3-cc.tmp', '{"gen":2'); // 깨짐 → 버림
    w('secure/gen-1/pending-delete/b1/BATCH.json.1-4-dd.tmp', '{"v":1,"items":[]}'); // 최종 없음 + 온전 → 마저 함
    w('secure/gen-2/saved/a.enc.1-5-ee.tmp', 'partial'); // 데이터 항목 — 그대로
    w('secure/gen-2/index.enc.1-6-ff.tmp', 'partial'); // 데이터 항목 — 그대로
    const r = recoverStateTemps({ atomic, fs, state });
    expect(r.errors).toEqual([]);
    expect(r.recovered.sort()).toEqual(['secure/gen-1/pending-delete/b1/BATCH.json.1-4-dd.tmp', 'store-pointer.json.1-2-bb.tmp']);
    expect(r.discarded.sort()).toEqual(['secure/gen-2/ACTIVE.1-3-cc.tmp', 'store-meta.json.1-1-aa.tmp']);
    expect(fs.readFileSync(path.join(dataDir, 'store-meta.json'), 'utf8')).toBe('{"v":1,"old":true}');
    expect(fs.readFileSync(path.join(dataDir, 'store-pointer.json'), 'utf8')).toBe('{"v":1}');
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-2', 'ACTIVE'))).toBe(false);
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-2', 'saved', 'a.enc.1-5-ee.tmp'))).toBe(true);
    expect(fs.existsSync(path.join(dataDir, 'secure', 'gen-2', 'index.enc.1-6-ff.tmp'))).toBe(true);
  });
});
