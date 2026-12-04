// 독립형 저장소의 상태 파일·시작 판정·재부팅 확인(REFACTORING_ROADMAP Phase 3 P3-23d — 미연결 모듈의 시험).
// 계획 3절의 시작 판정 표 · 1절의 세대 분류 · 원칙 4의 영속성 조건(재부팅 확인, 멈춤 ① 사용자 결정).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const {
  createStoreState, decideStart, classifyGens, observeReboot, durabilityRecord, defaultPointer, defaultMeta, validatePointer,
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

describe('재부팅 확인(원칙 4 — 사용자 결정 "시계에 기대지 않게 강화" · 두 원천 — 2026-12-04 계획 정본)', () => {
  const H = 3_600_000;
  const W = Date.UTC(2026, 11, 3, 9, 0, 0);
  // 쓴 순간: 원천 ①(os.uptime) 부팅 뒤 10시간 · 원천 ②(process.hrtime) 9시간(값의 출발점이 달라도 된다)
  const rec0 = durabilityRecord({ now: W, uptimeMs: 10 * H, hrMs: 9 * H });
  const obs = (uptimeMs, hrMs, now = W + H) => ({ now, uptimeMs, hrMs });

  it('기록은 쓴 시각(하루 조건용) · 두 기준 가동 시간 · 직전 관찰의 두 값뿐이다', () => {
    expect(rec0).toMatchObject({ wallAt: W, uptimeAt: 10 * H, hrAt: 9 * H, lastUptime: 10 * H, lastHr: 9 * H, confirmed: false });
  });
  it('두 원천이 모두 기준보다 줄면 그 한 번의 시작으로 확인된다', () => {
    expect(observeReboot(rec0, obs(5 * 60_000, 4 * 60_000))).toMatchObject({ wallAt: W, uptimeAt: 10 * H, hrAt: 9 * H, confirmed: true });
  });
  it('원천 ①만 줄면(시계를 뒤로 돌림) 확인되지 않는다 — 줄어든 쪽의 기준은 그대로, 다른 쪽은 올린다', () => {
    expect(observeReboot(rec0, obs(1 * H, 9 * H + 60_000))).toMatchObject({ wallAt: W, uptimeAt: 10 * H, hrAt: 9 * H + 60_000, confirmed: false });
  });
  it('원천 ②만 줄면(절전 복귀 때 다시 셈) 확인되지 않는다', () => {
    expect(observeReboot(rec0, obs(11 * H, 60_000))).toMatchObject({ wallAt: W, uptimeAt: 11 * H, hrAt: 9 * H, confirmed: false });
  });
  it('기준은 내려가지 않는다 — 한쪽이 줄었다가 다른 시작에서 다른 쪽이 줄어도 둘이 같은 관찰에서 줄어야 확인된다', () => {
    let r = observeReboot(rec0, obs(1 * H, 9 * H + 60_000)); // ①만 줄어듦
    r = observeReboot(r, obs(10 * H + 60_000, 60_000)); // ②만 줄어듦
    expect(r).toMatchObject({ uptimeAt: 10 * H + 60_000, hrAt: 9 * H + 60_000, confirmed: false });
    expect(observeReboot(r, obs(30_000, 30_000)).confirmed).toBe(true);
  });
  it('두 원천의 감소가 서로 다른 관찰에서 일어나면 합치지 않는다(앞에서 ①만 · 뒤에서 ②만) — 같은 간격에서 둘 다 줄어야 확인', () => {
    let r = observeReboot(rec0, obs(1 * H, 9 * H + 60_000)); // ①만 줄어듦(시계를 뒤로)
    r = observeReboot(r, obs(2 * H, 60_000)); // ①은 직전보다 늘고 ②만 줄어듦(절전 복귀) — 둘 다 기준보다는 작다
    expect(r.confirmed).toBe(false);
    expect(observeReboot(r, obs(30_000, 30_000)).confirmed).toBe(true); // 그 뒤 진짜 재부팅
  });
  it('시계를 크게 앞으로 옮긴 뒤 재부팅 없이 여러 번 시작해도 확인되지 않는다', () => {
    let r = rec0;
    for (let i = 1; i <= 5; i += 1) r = observeReboot(r, obs(10 * H + i * 60_000, 9 * H + i * 60_000, W + 30 * 24 * H + i * 60_000));
    expect(r.confirmed).toBe(false);
  });
  it('둘 다 줄지 않으면 각 기준을 지금 값으로 올린다 · 같으면 그대로(쓰지 않는다)', () => {
    expect(observeReboot(rec0, obs(12 * H, 11 * H))).toMatchObject({ wallAt: W, uptimeAt: 12 * H, hrAt: 11 * H, confirmed: false });
    expect(observeReboot(rec0, obs(10 * H, 9 * H))).toEqual(rec0);
  });
  it('가동 시간이 이어지는 시작(빠른 시작·최대 절전 포함)은 확인되지 않는다', () => {
    let r = rec0;
    for (let i = 1; i <= 5; i += 1) r = observeReboot(r, obs(10 * H + i * 24 * H, 9 * H + i * 24 * H, W + i * 24 * H));
    expect(r.confirmed).toBe(false);
  });
  it('한 번 확인되면 그대로', () => {
    const c = observeReboot(rec0, obs(1000, 1000));
    expect(observeReboot(c, obs(999 * H, 999 * H, W - 100 * H)).confirmed).toBe(true);
  });
  it('원천 ②의 기준이 없는 옛 기록은 확인하지 않고 지금 값으로 채운다(옛 후보 칸은 버린다)', () => {
    const old = { wallAt: W, uptimeAt: 10 * H, candidates: ['s1'], confirmed: false };
    expect(observeReboot(old, obs(60_000, 60_000))).toMatchObject({ wallAt: W, uptimeAt: 10 * H, hrAt: 60_000, confirmed: false });
    expect(observeReboot(old, obs(11 * H, 5 * H))).toMatchObject({ wallAt: W, uptimeAt: 11 * H, hrAt: 5 * H, confirmed: false });
  });
});

describe('가동 시간 원천(연결부가 넣는 값 — 위험 14)', () => {
  const { createBootClock } = require('../main/fs/bootClock.js');
  it('원천 ① os.uptime(초 → ms) · ② process.hrtime.bigint(ns → ms) — 프로세스 가동 시간(process.uptime)은 쓰지 않는다', () => {
    const fakeOs = { uptime: () => 12.5 };
    const fakeProc = { hrtime: { bigint: () => 7_000_000_000n }, uptime: () => { throw new Error('process.uptime 금지'); } };
    const c = createBootClock({ os: fakeOs, proc: fakeProc });
    expect(c.uptimeMs()).toBe(12_500);
    expect(c.hrMs()).toBe(7_000);
  });
  it('기본값은 실제 os·process(이 실행의 값 — 둘 다 양수, hrtime은 줄지 않는다)', () => {
    const c = createBootClock();
    const a = c.hrMs();
    expect(c.uptimeMs()).toBeGreaterThan(0);
    expect(c.hrMs()).toBeGreaterThanOrEqual(a);
  });
  it('저장소 모듈은 프로세스 가동 시간을 읽지 않는다', () => {
    const dir = fileURLToPath(new URL('../main/fs/', import.meta.url));
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js'))) {
      expect(fs.readFileSync(path.join(dir, f), 'utf8'), f).not.toMatch(/process\.uptime\s*\(/);
    }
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

describe('상태 파일의 남은 임시 파일 — 최종 파일이 깨졌을 때(계획 세션 확인 R6)', () => {
  const { recoverStateTemps } = require('../main/fs/storeState.js');
  it('최종 파일을 읽지 못하거나 모양이 틀리면 온전한 임시 파일을 지우지 않는다(승격도 하지 않는다)', () => {
    const dataDir = path.join(tmp, 'd');
    const atomic = createAtomicFile();
    const state = createStoreState({ atomic, dataDir });
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'store-meta.json'), '{ broken');
    fs.writeFileSync(path.join(dataDir, 'store-meta.json.1-1-aa.tmp'), '{"v":1,"new":true}');
    fs.writeFileSync(path.join(dataDir, 'store-pointer.json'), '[1,2]'); // JSON이지만 객체가 아님
    fs.writeFileSync(path.join(dataDir, 'store-pointer.json.1-2-bb.tmp'), '{"v":1}');
    const r = recoverStateTemps({ atomic, fs, state });
    expect(r.discarded).toEqual([]);
    expect(r.recovered).toEqual([]);
    expect(fs.readFileSync(path.join(dataDir, 'store-meta.json.1-1-aa.tmp'), 'utf8')).toBe('{"v":1,"new":true}');
    expect(fs.readFileSync(path.join(dataDir, 'store-meta.json'), 'utf8')).toBe('{ broken');
    expect(fs.existsSync(path.join(dataDir, 'store-pointer.json.1-2-bb.tmp'))).toBe(true);
  });
});
