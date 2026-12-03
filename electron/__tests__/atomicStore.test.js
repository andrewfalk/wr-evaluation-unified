// 독립형 저장소의 원자적 쓰기·두 백엔드(REFACTORING_ROADMAP Phase 3 P3-23c — 미연결 모듈의 시험).
// 계획 원칙 2(읽지 못한 것을 비어 있음으로 다루지 않는다) · 3(동기, 재시도도 동기) · 4(임시 파일 → fsync → 이름 바꾸기 → 최종 fsync,
// 지우지 않고 옮겨 둔다, 남은 임시 파일은 지우지 않고 온전할 때만 마저 이름을 바꾼다)과 전수 실패 주입.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { createAtomicFile, TMP_SUFFIX } = require('../main/fs/atomicFile.js');
const { createSecureStore, writeKeyCheck, checkKey, KEYCHECK_FILE } = require('../main/fs/secureStore.js');
const { createPlainStore } = require('../main/fs/plainStore.js');
const { createFaultFs, enumerateFaults, isInjectedCrash } = require('../../scripts/lib/faultFs.cjs');
const { createFakeSafeStorage, DECRYPT_ERROR_MESSAGE } = require('../../scripts/lib/fakeElectron.cjs');

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-atomic-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

/** 가짜 시계: sleepSync가 시계를 앞으로 민다(실제로 기다리지 않는다). */
function fakeClock() {
  let t = 0;
  return { now: () => t, sleepSync: (ms) => { t += ms; }, slept: () => t };
}

/** 폴더 아래 모든 파일(상대 경로 → 내용). */
function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const name of fs.readdirSync(d)) {
      const full = path.join(d, name);
      if (fs.statSync(full).isDirectory()) walk(full);
      else out[path.relative(dir, full).split(path.sep).join('/')] = fs.readFileSync(full, 'utf8');
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out;
}
const tmpFilesIn = (dir) => Object.keys(snapshot(dir)).filter((n) => n.endsWith(TMP_SUFFIX));

describe('atomicFile', () => {
  it('쓰기 순서: 임시 파일(wx) 쓰기·fsync·닫기 → 이름 바꾸기 → 최종 이름으로 열어 fsync', () => {
    const ff = createFaultFs({ rootDir: tmp });
    const a = createAtomicFile({ fs: ff.fs, pid: 7, randomHex: () => 'ab' });
    a.writeAtomic(path.join(tmp, 'x.enc'), 'hello');
    expect(ff.calls.map((c) => `${c.op}${c.path ? ` ${c.path}` : ''}${c.to ? ` → ${c.to}` : ''}`)).toEqual([
      'openSync x.enc.7-1-ab.tmp', 'writeSync', 'fsyncSync', 'closeSync',
      'renameSync x.enc.7-1-ab.tmp → x.enc',
      'openSync x.enc', 'fsyncSync', 'closeSync',
    ]);
    expect(fs.readFileSync(path.join(tmp, 'x.enc'), 'utf8')).toBe('hello');
    expect(tmpFilesIn(tmp)).toEqual([]);
  });

  it('이름 바꾸기가 EPERM·EBUSY·EACCES면 10 ms 간격으로 동기 재시도해 성공한다', () => {
    for (const code of ['EPERM', 'EBUSY', 'EACCES']) {
      let left = 3;
      const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op) => op === 'renameSync' && left-- > 0, code } });
      const clock = fakeClock();
      createAtomicFile({ fs: ff.fs, ...clock }).writeAtomic(path.join(tmp, `${code}.enc`), 'v');
      expect(fs.readFileSync(path.join(tmp, `${code}.enc`), 'utf8')).toBe('v');
      expect(clock.slept()).toBe(30);
    }
  });

  it('재시도는 합계 약 1초에서 멈추고 던진다 — 옛 내용 그대로, 이 호출의 임시 파일은 치운다', () => {
    fs.writeFileSync(path.join(tmp, 'x.enc'), 'old');
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op) => op === 'renameSync', code: 'EPERM' } });
    const clock = fakeClock();
    expect(() => createAtomicFile({ fs: ff.fs, ...clock }).writeAtomic(path.join(tmp, 'x.enc'), 'new')).toThrow(expect.objectContaining({ code: 'EPERM' }));
    expect(clock.slept()).toBe(1000);
    expect(snapshot(tmp)).toEqual({ 'x.enc': 'old' });
  });

  it('재시도하지 않는 오류(EIO 등)는 바로 던진다', () => {
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op) => op === 'renameSync', code: 'EIO' } });
    const clock = fakeClock();
    expect(() => createAtomicFile({ fs: ff.fs, ...clock }).writeAtomic(path.join(tmp, 'x.enc'), 'new')).toThrow(expect.objectContaining({ code: 'EIO' }));
    expect(clock.slept()).toBe(0);
  });

  it('최종 이름의 fsync가 실패하면 던지고 err.renamed = true(새 내용은 이미 그 자리에 있다)', () => {
    let n = 0;
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op) => op === 'fsyncSync' && ++n === 2 } });
    let err = null;
    try { createAtomicFile({ fs: ff.fs }).writeAtomic(path.join(tmp, 'x.enc'), 'new'); } catch (e) { err = e; }
    expect(err?.renamed).toBe(true);
    expect(snapshot(tmp)).toEqual({ 'x.enc': 'new' });
  });

  it('남은 임시 파일과 이름이 겹치면(같은 pid·순번으로 다시 시작) 덮지 않고 다른 이름으로 쓴다', () => {
    const left = path.join(tmp, 'x.enc.7-1-aa.tmp');
    fs.writeFileSync(left, 'LEFTOVER');
    const names = ['aa', 'bb'];
    createAtomicFile({ pid: 7, randomHex: () => names.shift() }).writeAtomic(path.join(tmp, 'x.enc'), 'new');
    expect(snapshot(tmp)).toEqual({ 'x.enc': 'new', 'x.enc.7-1-aa.tmp': 'LEFTOVER' });
  });

  it('임시 파일을 만들지 못하면 남의 임시 파일을 건드리지 않고 던진다', () => {
    fs.writeFileSync(path.join(tmp, 'x.enc.7-1-aa.tmp'), 'LEFTOVER');
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op) => op === 'openSync', code: 'EACCES' } });
    expect(() => createAtomicFile({ fs: ff.fs, pid: 7, randomHex: () => 'aa' }).writeAtomic(path.join(tmp, 'x.enc'), 'new')).toThrow(expect.objectContaining({ code: 'EACCES' }));
    expect(ff.calls.map((c) => c.op)).toEqual(['openSync']); // 지우기 시도도 없다
    expect(snapshot(tmp)).toEqual({ 'x.enc.7-1-aa.tmp': 'LEFTOVER' });
  });

  it('엄격 읽기: ENOENT만 absent, 그 밖의 오류는 unreadable', () => {
    fs.writeFileSync(path.join(tmp, 'a'), 'A');
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op, p) => op === 'readFileSync' && p === 'a', code: 'EACCES' } });
    const a = createAtomicFile({ fs: ff.fs });
    expect(a.readStrict(path.join(tmp, 'missing'))).toEqual({ state: 'absent' });
    expect(a.readStrict(path.join(tmp, 'a'))).toEqual({ state: 'unreadable', reason: 'EACCES' });
    expect(createAtomicFile().readStrict(path.join(tmp, 'a')).data.toString()).toBe('A');
  });

  it('moveAside: 옮기고, 없으면 absent, 옮길 자리에 파일이 있으면 덮지 않고 던진다', () => {
    const a = createAtomicFile();
    fs.writeFileSync(path.join(tmp, 'a'), 'A');
    expect(a.moveAside(path.join(tmp, 'a'), path.join(tmp, 'p', 'a'))).toBe('moved');
    expect(a.moveAside(path.join(tmp, 'a'), path.join(tmp, 'p', 'a'))).toBe('absent');
    fs.writeFileSync(path.join(tmp, 'a'), 'A2');
    expect(() => a.moveAside(path.join(tmp, 'a'), path.join(tmp, 'p', 'a'))).toThrow(expect.objectContaining({ code: 'EEXIST' }));
    expect(snapshot(tmp)).toEqual({ a: 'A2', 'p/a': 'A' });
  });

  it('moveAside: 존재 확인이 입출력 오류면 옮기지 않고 던진다(이름 바꾸기가 덮어쓰지 않게)', () => {
    fs.writeFileSync(path.join(tmp, 'a'), 'NEW');
    fs.mkdirSync(path.join(tmp, 'p'));
    fs.writeFileSync(path.join(tmp, 'p', 'a'), 'KEPT');
    for (const which of ['a', 'p/a']) {
      const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op, p) => op === 'lstatSync' && p === which, code: 'EIO' } });
      expect(() => createAtomicFile({ fs: ff.fs }).moveAside(path.join(tmp, 'a'), path.join(tmp, 'p', 'a'))).toThrow(expect.objectContaining({ code: 'EIO' }));
      expect(snapshot(tmp)).toEqual({ a: 'NEW', 'p/a': 'KEPT' });
    }
  });

  it('recoverTemps: 최종 파일의 존재를 확인하지 못하면 덮지 않고 알린다', () => {
    fs.writeFileSync(path.join(tmp, 'x.enc'), 'LATEST');
    fs.writeFileSync(path.join(tmp, 'x.enc.9-1-aa.tmp'), 'GOOD');
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op, p) => op === 'lstatSync' && p === 'x.enc', code: 'EIO' } });
    const r = createAtomicFile({ fs: ff.fs }).recoverTemps(tmp, () => true);
    expect(r).toEqual({ recovered: [], orphans: [{ name: 'x.enc.9-1-aa.tmp', reason: 'EIO' }], unsynced: [], listError: null });
    expect(snapshot(tmp)).toEqual({ 'x.enc': 'LATEST', 'x.enc.9-1-aa.tmp': 'GOOD' });
  });

  it('recoverTemps: 폴더 목록을 읽지 못하면 빈 결과로 숨기지 않고 listError로 알린다', () => {
    fs.writeFileSync(path.join(tmp, 'x.enc.9-1-aa.tmp'), 'GOOD');
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op) => op === 'readdirSync', code: 'EACCES' } });
    expect(createAtomicFile({ fs: ff.fs }).recoverTemps(tmp, () => true)).toEqual({ recovered: [], orphans: [], unsynced: [], listError: 'EACCES' });
  });

  it('recoverTemps: 이름을 바꾼 뒤 최종 이름의 fsync만 실패하면 recovered + unsynced(옛 임시 이름으로 알리지 않는다)', () => {
    fs.writeFileSync(path.join(tmp, 'x.enc.9-1-aa.tmp'), 'GOOD');
    let n = 0;
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op) => op === 'fsyncSync' && ++n === 2, code: 'EIO' } });
    expect(createAtomicFile({ fs: ff.fs }).recoverTemps(tmp, () => true)).toEqual({ recovered: ['x.enc'], orphans: [], unsynced: [{ name: 'x.enc', reason: 'EIO' }], listError: null });
    expect(snapshot(tmp)).toEqual({ 'x.enc': 'GOOD' });
  });

  it('recoverTemps: 임시 파일을 먼저 fsync한 뒤 이름을 바꾸고 최종 이름을 fsync한다', () => {
    fs.writeFileSync(path.join(tmp, 'x.enc.9-1-aa.tmp'), 'GOOD');
    const ff = createFaultFs({ rootDir: tmp });
    createAtomicFile({ fs: ff.fs }).recoverTemps(tmp, () => true);
    expect(ff.calls.map((c) => `${c.op}${c.path ? ` ${c.path}` : ''}${c.to ? ` → ${c.to}` : ''}`)).toEqual([
      'readdirSync', 'lstatSync x.enc', 'readFileSync x.enc.9-1-aa.tmp',
      'openSync x.enc.9-1-aa.tmp', 'fsyncSync', 'closeSync',
      'renameSync x.enc.9-1-aa.tmp → x.enc',
      'openSync x.enc', 'fsyncSync', 'closeSync',
    ]);
  });

  it('recoverTemps: 임시 파일의 fsync가 실패하면 승격하지 않고 지우지 않고 알린다', () => {
    fs.writeFileSync(path.join(tmp, 'x.enc.9-1-aa.tmp'), 'GOOD');
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op) => op === 'fsyncSync', code: 'EIO' } });
    expect(createAtomicFile({ fs: ff.fs }).recoverTemps(tmp, () => true)).toEqual({ recovered: [], orphans: [{ name: 'x.enc.9-1-aa.tmp', reason: 'EIO' }], unsynced: [], listError: null });
    expect(snapshot(tmp)).toEqual({ 'x.enc.9-1-aa.tmp': 'GOOD' });
  });

  it('recoverTemps: 최종 파일이 없고 온전하면 마저 이름을 바꾸고, 그 밖에는 지우지 않고 알린다', () => {
    fs.writeFileSync(path.join(tmp, 'ok.enc.9-1-aa.tmp'), 'GOOD');
    fs.writeFileSync(path.join(tmp, 'both.enc'), 'OLD');
    fs.writeFileSync(path.join(tmp, 'both.enc.9-2-aa.tmp'), 'GOOD');
    fs.writeFileSync(path.join(tmp, 'bad.enc.9-3-aa.tmp'), 'BROKEN');
    fs.writeFileSync(path.join(tmp, 'odd.tmp'), 'GOOD');
    const r = createAtomicFile().recoverTemps(tmp, (data) => data.toString() === 'GOOD');
    expect(r.recovered).toEqual(['ok.enc']);
    expect(r.orphans).toEqual([
      { name: 'bad.enc.9-3-aa.tmp', reason: 'invalid' },
      { name: 'both.enc.9-2-aa.tmp', reason: 'final_exists' },
      { name: 'odd.tmp', reason: 'bad_name' },
    ]);
    expect(snapshot(tmp)).toEqual({ 'ok.enc': 'GOOD', 'both.enc': 'OLD', 'both.enc.9-2-aa.tmp': 'GOOD', 'bad.enc.9-3-aa.tmp': 'BROKEN', 'odd.tmp': 'GOOD' });
  });
});

const BACKENDS = {
  secure: (atomic, dir, key = () => 'K1') => {
    const ss = createFakeSafeStorage({ keyId: key });
    return createSecureStore({ atomic, genDir: dir, encryptString: ss.encryptString, decryptString: ss.decryptString });
  },
  plain: (atomic, dir) => createPlainStore({ atomic, dataDir: dir }),
};

describe.each(Object.keys(BACKENDS))('%s 백엔드', (name) => {
  const make = (fsImpl, opts = {}) => BACKENDS[name](createAtomicFile({ fs: fsImpl }), tmp, ...(opts.key ? [opts.key] : []));

  it('종류별 왕복과 경로', () => {
    const s = make(fs);
    s.write('saved', 'item-1', { id: 'item-1', name: '합성' });
    s.write('patients', 'p1', { id: 'p1' });
    for (const kind of ['index', 'autosave', 'settings', 'presets']) s.write(kind, undefined, { kind });
    expect(s.read('saved', 'item-1')).toMatchObject({ state: 'ok', value: { id: 'item-1', name: '합성' } });
    expect(s.read('presets')).toMatchObject({ state: 'ok', value: { kind: 'presets' } });
    const ext = name === 'secure' ? 'enc' : 'json';
    expect(Object.keys(snapshot(tmp)).sort()).toEqual([`autosave.${ext}`, `custom-presets.${ext}`, `index.${ext}`, `patients/p1.${ext}`, `saved/item-1.${ext}`, `settings.${ext}`]);
  });

  it('id 규칙 밖이면 경로를 만들지 않는다', () => {
    expect(() => make(fs).write('saved', '../x', {})).toThrow(/Invalid id/);
    expect(() => make(fs).read('kinds-unknown')).toThrow(/unknown kind/);
  });

  it('읽기: 없음 · 해석 실패 · 입출력 오류를 구분한다(빈 값으로 숨기지 않는다)', () => {
    const s = make(fs);
    expect(s.read('autosave')).toEqual({ state: 'absent' });
    s.write('saved', 'a', { id: 'a' });
    fs.writeFileSync(s.pathOf('autosave'), '{ not json');
    expect(s.read('autosave')).toEqual({ state: 'unreadable', reason: name === 'secure' ? 'envelope' : 'json' });
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op) => op === 'readFileSync', code: 'EACCES' } });
    expect(make(ff.fs).read('saved', 'a')).toEqual({ state: 'unreadable', reason: 'EACCES' });
  });

  it('writeText는 원본 글자 그대로 남기고(바이트 대조용), 해석되지 않는 글자는 쓰지 않는다', () => {
    const s = make(fs);
    const text = '{\n  "id": "a",  "x": [1,2]\n}';
    s.writeText('saved', 'a', text);
    expect(s.read('saved', 'a').text).toBe(text);
    expect(() => s.writeText('saved', 'b', '{ broken')).toThrow();
    expect(s.read('saved', 'b')).toEqual({ state: 'absent' });
  });

  it('최상위가 객체·배열이 아닌 값은 쓰지 않는다', () => {
    const s = make(fs);
    for (const text of ['123456', '"x"', 'true', 'null']) expect(() => s.writeText('settings', undefined, text)).toThrow(/object or array/);
    expect(s.read('settings')).toEqual({ state: 'absent' });
  });

  it('recoverTemps: 잘린 임시 파일의 앞부분이 해석되는 값(숫자 등)이어도 승격하지 않는다', () => {
    const s = make(fs);
    s.write('settings', undefined, { n: 123456 });
    const full = fs.readFileSync(s.pathOf('settings'));
    fs.renameSync(s.pathOf('settings'), path.join(tmp, 'gone'));
    // 평문: 잘린 앞부분 '123'은 JSON으로 해석된다 — 객체·배열이 아니므로 승격하지 않는다
    fs.writeFileSync(`${s.pathOf('settings')}.5-1-cc.tmp`, name === 'plain' ? '123' : full.subarray(0, 20));
    const r = s.recoverTemps();
    expect(r.recovered).toEqual([]);
    expect(r.orphans.map((o) => o.reason)).toEqual(['invalid']);
    expect(s.read('settings')).toEqual({ state: 'absent' });
  });

  it('목록: 규칙에 맞는 id와 맞지 않는 이름을 나누고, 임시 파일·다른 확장자는 빼고, 목록 오류는 unreadable', () => {
    const s = make(fs);
    s.write('saved', 'a', {});
    const ext = s.ext;
    fs.writeFileSync(path.join(tmp, 'saved', `bad name${ext}`), '{}');
    fs.writeFileSync(path.join(tmp, 'saved', `a${ext}.1-1.tmp`), '{}');
    fs.writeFileSync(path.join(tmp, 'saved', 'other.txt'), '{}');
    expect(s.list('saved')).toEqual({ state: 'ok', ids: ['a'], badNames: [`bad name${ext}`] });
    expect(s.list('patients')).toEqual({ state: 'ok', ids: [], badNames: [] });
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op) => op === 'readdirSync', code: 'EIO' } });
    expect(make(ff.fs).list('saved')).toEqual({ state: 'unreadable', reason: 'EIO' });
  });

  it('verifyAll: 모든 항목을 엄격하게 읽어 읽지 못한 것을 알린다', () => {
    const s = make(fs);
    s.write('saved', 'a', {});
    s.write('saved', 'b', {});
    s.write('index', undefined, []);
    fs.writeFileSync(s.pathOf('saved', 'b'), 'garbage');
    const v = s.verifyAll();
    expect(v.items.map((i) => [i.kind, i.id, i.state])).toEqual([['saved', 'a', 'ok'], ['saved', 'b', 'unreadable'], ['index', null, 'ok']]);
  });

  it('moveToPending: 지우지 않고 같은 상대 경로로 옮긴다', () => {
    const s = make(fs);
    s.write('saved', 'a', { v: 1 });
    expect(s.moveToPending('saved', 'a', path.join(tmp, 'pending', '1'))).toBe('moved');
    expect(s.read('saved', 'a')).toEqual({ state: 'absent' });
    expect(fs.existsSync(path.join(tmp, 'pending', '1', 'saved', `a${s.ext}`))).toBe(true);
  });

  it('recoverTemps: 해석되는 임시 파일만 마저 이름을 바꾼다', () => {
    const s = make(fs);
    s.write('saved', 'a', { v: 1 });
    const good = fs.readFileSync(s.pathOf('saved', 'a'));
    fs.renameSync(s.pathOf('saved', 'a'), `${s.pathOf('saved', 'a')}.5-1-cc.tmp`);
    fs.writeFileSync(`${s.pathOf('saved', 'b')}.5-2-cc.tmp`, 'torn');
    const r = s.recoverTemps();
    expect(r.recovered).toEqual(['saved/a' + s.ext]);
    expect(r.orphans).toEqual([{ name: `saved/b${s.ext}.5-2-cc.tmp`, reason: 'invalid' }]);
    expect(fs.readFileSync(s.pathOf('saved', 'a'))).toEqual(good);
    expect(r.listErrors).toEqual([]);
  });

  it('moveToPending: 그 항목의 남은 임시 파일도 함께 옮긴다 — 다음 복구가 지운 항목을 되살리지 않는다', () => {
    const s = make(fs);
    s.write('saved', 'a', { v: 'old' });
    s.write('saved', 'ab', { v: 'other' });
    const leftover = `${s.pathOf('saved', 'a')}.5-1-cc.tmp`; // 끊긴 덮어쓰기
    fs.copyFileSync(s.pathOf('saved', 'a'), leftover);
    const otherTmp = `${s.pathOf('saved', 'ab')}.5-2-cc.tmp`; // 다른 항목의 임시 파일은 건드리지 않는다
    fs.copyFileSync(s.pathOf('saved', 'ab'), otherTmp);
    expect(s.recoverTemps().orphans.map((o) => o.reason)).toEqual(['final_exists', 'final_exists']);
    expect(s.moveToPending('saved', 'a', path.join(tmp, 'pending'))).toBe('moved');
    expect(s.recoverTemps().recovered).toEqual([]);
    expect(s.read('saved', 'a')).toEqual({ state: 'absent' });
    expect(fs.existsSync(path.join(tmp, 'pending', 'saved', path.basename(leftover)))).toBe(true);
    expect(fs.existsSync(otherTmp)).toBe(true);
  });

  it('moveToPending: 대소문자만 다른 임시 파일(같은 최종 파일을 가리킴)도 함께 옮긴다', () => {
    const s = make(fs);
    s.write('saved', 'a', { v: 'old' });
    const variant = path.join(tmp, 'saved', `A${s.ext}.5-1-cc.tmp`);
    fs.copyFileSync(s.pathOf('saved', 'a'), variant);
    expect(s.moveToPending('saved', 'a', path.join(tmp, 'pending'))).toBe('moved');
    expect(fs.existsSync(variant)).toBe(false);
    expect(s.recoverTemps().recovered).toEqual([]);
    expect(s.read('saved', 'a')).toEqual({ state: 'absent' });
  });

  it('moveToPending: 남은 임시 파일을 옮기지 못하면 최종 파일을 그 자리에 두고 던진다', () => {
    const s = make(fs);
    s.write('saved', 'a', { v: 'old' });
    fs.copyFileSync(s.pathOf('saved', 'a'), `${s.pathOf('saved', 'a')}.5-1-cc.tmp`);
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op, p) => op === 'renameSync' && p.endsWith('.tmp'), code: 'EIO' } });
    expect(() => make(ff.fs).moveToPending('saved', 'a', path.join(tmp, 'pending'))).toThrow(expect.objectContaining({ code: 'EIO' }));
    expect(s.read('saved', 'a')).toMatchObject({ state: 'ok', value: { v: 'old' } });
  });

  it('recoverTemps: 목록을 읽지 못한 폴더를 listErrors로 알린다', () => {
    const s0 = make(fs);
    s0.write('saved', 'a', {});
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op, p) => op === 'readdirSync' && p === 'saved', code: 'EIO' } });
    expect(make(ff.fs).recoverTemps().listErrors).toEqual([{ dir: 'saved', reason: 'EIO' }]);
  });

  // ── 전수 실패 주입 ─────────────────────────────────────────────────────────
  // 연산 하나(덮어쓰기 · 새로 쓰기 · 옮겨 두기)를 N = 1..T마다 "N번째부터 종료"·"N번째만 오류"로 끊은 뒤, 실패 없이 다시 시작해
  // (남은 임시 파일 복구 → 같은 연산을 다시 함) 단언한다.
  //   ① 끊긴 직후: 항목이 옛 값 또는 새 값으로 온전히 읽힌다(새로 쓰기는 없음 또는 새 값) — 읽지 못함이 없다
  //   ② 다시 시작해 연산을 다시 하면 끝 상태가 중단 없는 실행과 같다
  //   ③ 남은 임시 파일은 모두 복구되거나 orphans로 알려진다(조용히 남지 않는다). "N번째만 오류"(프로세스는 산다)는 임시 파일을 남기지 않는다
  //   ④·⑤(상태 파일·포인터)는 P3-23d의 저장소 시험에서 본다
  const OPS = {
    overwrite: { setup: (s) => s.write('saved', 'a', { v: 'old' }), run: (s) => s.write('saved', 'a', { v: 'new' }), okValues: ['old', 'new'], allowAbsent: false },
    create: { setup: () => {}, run: (s) => s.write('saved', 'a', { v: 'new' }), okValues: ['new'], allowAbsent: true },
    moveToPending: {
      setup: (s) => s.write('saved', 'a', { v: 'old' }),
      run: (s) => s.moveToPending('saved', 'a', path.join(tmp, 'pending')),
      check: (s) => {
        const here = s.read('saved', 'a');
        const pendingFile = path.join(tmp, 'pending', 'saved', `a${s.ext}`);
        const there = fs.existsSync(pendingFile) ? s.decodeItem(fs.readFileSync(pendingFile)) : { state: 'absent' };
        expect([here.state, there.state].filter((st) => st === 'ok')).toHaveLength(1); // 정확히 한 곳에 온전히
        expect([here, there].find((r) => r.state === 'ok').value).toEqual({ v: 'old' });
      },
    },
  };

  describe.each(Object.keys(OPS))('전수 실패 주입 — %s', (opName) => {
    const op = OPS[opName];
    it('모든 지점에서 끊어도 잃지 않고, 다시 하면 같은 끝 상태가 된다', () => {
      // 중단 없는 실행의 호출 수와 끝 상태
      op.setup(make(fs));
      const counter = createFaultFs({ rootDir: tmp });
      op.run(make(counter.fs));
      const total = counter.count();
      const expected = snapshot(tmp);
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.mkdirSync(tmp);
      expect(total).toBeGreaterThan(3);

      for (const fault of enumerateFaults(total)) {
        op.setup(make(fs));
        const ff = createFaultFs({ rootDir: tmp, fault });
        let error = null;
        try { op.run(make(ff.fs)); } catch (e) { error = e; }
        if (fault.kind === 'crashFrom') expect(isInjectedCrash(error) || error === null).toBe(true);

        const s = make(fs); // 다시 시작
        if (fault.kind === 'failAt') expect(tmpFilesIn(tmp)).toEqual([]); // ③ 산 프로세스는 임시 파일을 남기지 않는다
        const recovered = s.recoverTemps();
        const reported = new Set(recovered.orphans.map((o) => o.name));
        for (const left of tmpFilesIn(tmp)) expect(reported.has(left)).toBe(true); // ③ 남은 것은 알려진다
        // ①
        if (op.check) op.check(s);
        else {
          const r = s.read('saved', 'a');
          if (r.state === 'absent') expect(op.allowAbsent).toBe(true);
          else {
            expect(r.state).toBe('ok');
            expect(op.okValues).toContain(r.value.v);
          }
        }
        // ② 연산을 다시 하면 중단 없는 실행과 같다(알려진 임시 파일은 사용자가 고를 때까지 남는다 — 그것만 빼고 비교)
        if (opName !== 'moveToPending' || s.read('saved', 'a').state === 'ok') op.run(s);
        const end = snapshot(tmp);
        for (const name of reported) delete end[name];
        expect(end, JSON.stringify(fault)).toEqual(expected);

        fs.rmSync(tmp, { recursive: true, force: true });
        fs.mkdirSync(tmp);
      }
    });
  });
});

describe('키 확인', () => {
  it('ok · 열쇠가 바뀌면 mismatch(되돌리면 다시 ok) · 없음 · 봉투가 깨지면 unreadable', () => {
    let key = 'A';
    const ss = createFakeSafeStorage({ keyId: () => key });
    const atomic = createAtomicFile();
    const secureDir = path.join(tmp, 'secure');
    expect(checkKey({ atomic, secureDir, decryptString: ss.decryptString })).toEqual({ state: 'absent' });
    writeKeyCheck({ atomic, secureDir, encryptString: ss.encryptString });
    expect(checkKey({ atomic, secureDir, decryptString: ss.decryptString })).toEqual({ state: 'ok' });
    key = 'B';
    expect(checkKey({ atomic, secureDir, decryptString: ss.decryptString })).toEqual({ state: 'mismatch' });
    key = 'A';
    expect(checkKey({ atomic, secureDir, decryptString: ss.decryptString })).toEqual({ state: 'ok' });
    fs.writeFileSync(path.join(secureDir, KEYCHECK_FILE), 'x');
    expect(checkKey({ atomic, secureDir, decryptString: ss.decryptString })).toEqual({ state: 'unreadable', reason: 'envelope' });
  });

  it('열쇠가 바뀐 항목은 실제와 같은 문구를 삼키고 unreadable(decrypt)로 알린다', () => {
    let key = 'A';
    const ss = createFakeSafeStorage({ keyId: () => key });
    const s = createSecureStore({ atomic: createAtomicFile(), genDir: tmp, encryptString: ss.encryptString, decryptString: ss.decryptString });
    s.write('settings', undefined, { a: 1 });
    key = 'B';
    expect(() => ss.decryptString(ss.encryptString('x'))).not.toThrow();
    expect(DECRYPT_ERROR_MESSAGE).toMatch(/decrypting/);
    expect(s.read('settings')).toEqual({ state: 'unreadable', reason: 'decrypt' });
  });

  it('봉투의 잘린 앞부분은 어느 것도 온전한 것으로 읽히지 않는다(끝 줄바꿈만 빠진 경우는 같은 값)', () => {
    const ss = createFakeSafeStorage({ keyId: () => 'A' });
    const s = createSecureStore({ atomic: createAtomicFile(), genDir: tmp, encryptString: ss.encryptString, decryptString: ss.decryptString });
    for (const v of [{ n: 123456 }, [1, 2, 3], { a: '가나다'.repeat(30) }]) {
      s.write('settings', undefined, v);
      const full = fs.readFileSync(s.pathOf('settings'));
      for (let i = 0; i < full.length; i += 1) {
        const r = s.decodeItem(full.subarray(0, i));
        if (r.state === 'ok') {
          expect(i).toBe(full.length - 1); // 끝의 줄바꿈 하나만 빠진 것 — 객체를 닫는 따옴표·중괄호는 끝에 있다
          expect(r.value).toEqual(v);
        }
      }
    }
  });

  it('암호화본 봉투는 한 줄 JSON {v:1, enc:"safeStorage", data}이고 평문이 드러나지 않는다(가짜 암호의 열쇠 접두사만 빼고)', () => {
    const ss = createFakeSafeStorage({ keyId: () => 'A' });
    const s = createSecureStore({ atomic: createAtomicFile(), genDir: tmp, encryptString: ss.encryptString, decryptString: ss.decryptString });
    s.write('settings', undefined, { secretField: '값' });
    const raw = fs.readFileSync(s.pathOf('settings'), 'utf8');
    expect(raw.endsWith('\n')).toBe(true);
    expect(raw.trim().split('\n')).toHaveLength(1);
    const env = JSON.parse(raw);
    expect(Object.keys(env)).toEqual(['v', 'enc', 'data']);
    expect(env).toMatchObject({ v: 1, enc: 'safeStorage' });
    expect(raw).not.toContain('secretField');
  });
});

describe('평문 백엔드의 모양', () => {
  it('값 쓰기는 예전 jsonStore와 같은 모양(JSON.stringify(value, null, 2))', () => {
    const p = createPlainStore({ atomic: createAtomicFile(), dataDir: tmp });
    p.write('settings', undefined, { a: 1, b: [1] });
    expect(fs.readFileSync(path.join(tmp, 'settings.json'), 'utf8')).toBe(JSON.stringify({ a: 1, b: [1] }, null, 2));
  });
});
