// 구간 B 시험 기반(REFACTORING_ROADMAP Phase 3 P3-23b): 가짜 safeStorage의 열쇠 바뀜·예외, 하네스의 저장·열기 창,
// 전수 실패 주입용 fs 감싸개(scripts/lib/faultFs.cjs). 옵션을 주지 않으면 예전 동작·출력 바이트 그대로인지도 본다.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { createFakeElectron, createFakeSafeStorage, SAFE_PREFIX, DECRYPT_ERROR_MESSAGE } = require('../../scripts/lib/fakeElectron.cjs');
const { loadMain } = require('../../scripts/lib/mainHarness.cjs');
const { createFaultFs, enumerateFaults, isInjectedCrash } = require('../../scripts/lib/faultFs.cjs');

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-testbase-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe('가짜 safeStorage', () => {
  it('옵션이 없으면 예전 바이트 그대로(접두사 + 평문)', () => {
    const { safeStorage } = createFakeElectron({ userDataDir: tmp, send: async () => ({ status: 200, body: '' }) });
    const cipher = safeStorage.encryptString('abc');
    expect(cipher.toString('utf8')).toBe(`${SAFE_PREFIX}abc`);
    expect(safeStorage.decryptString(cipher)).toBe('abc');
    expect(safeStorage.isEncryptionAvailable()).toBe(true);
  });

  it('encryptionAvailable 옵션은 예전처럼 가능 여부만 바꾼다', () => {
    const { safeStorage } = createFakeElectron({ userDataDir: tmp, send: async () => ({}), encryptionAvailable: () => false });
    expect(safeStorage.isEncryptionAvailable()).toBe(false);
  });

  it('열쇠가 바뀌면 옛 암호문이 실제와 같은 문구로 풀리지 않고, 되돌리면 다시 풀린다', () => {
    let key = 'A';
    const ss = createFakeSafeStorage({ keyId: () => key });
    const c = ss.encryptString('비밀');
    expect(ss.decryptString(c)).toBe('비밀');
    key = 'B';
    expect(() => ss.decryptString(c)).toThrow(DECRYPT_ERROR_MESSAGE);
    expect(ss.decryptString(ss.encryptString('새것'))).toBe('새것'); // 새 열쇠의 왕복은 성공(가능 판정으로는 가려낼 수 없다)
    expect(ss.isEncryptionAvailable()).toBe(true);
    key = 'A';
    expect(ss.decryptString(c)).toBe('비밀');
  });

  it('기본 모드는 평문이 무엇이든(열쇠 표시처럼 보여도) 예전처럼 왕복한다', () => {
    const ss = createFakeSafeStorage();
    for (const text of ['[k:A]secret', 'fake-dpapi-k:A:x', '']) expect(ss.decryptString(ss.encryptString(text))).toBe(text);
  });

  it('열쇠 모드의 암호문은 기본 접두사와 겹치지 않고, 열쇠 없이 풀면 실패한다', () => {
    const keyed = createFakeSafeStorage({ keyId: () => 'A' });
    const c = keyed.encryptString('x');
    expect(c.toString('utf8').startsWith(SAFE_PREFIX)).toBe(false);
    expect(() => createFakeSafeStorage().decryptString(c)).toThrow(DECRYPT_ERROR_MESSAGE);
    expect(keyed.decryptString(createFakeSafeStorage().encryptString('옛것'))).toBe('옛것'); // 옵션 없이 쓴 암호문은 그대로 풀린다
  });

  it('암호화·복호화 예외를 부를 때마다 넣을 수 있다', () => {
    let fail = true;
    const ss = createFakeSafeStorage({ encryptError: () => (fail ? new Error('Encryption is not available.') : null), decryptError: () => (fail ? new Error('boom') : null) });
    expect(() => ss.encryptString('x')).toThrow('Encryption is not available.');
    fail = false;
    const c = ss.encryptString('x');
    fail = true;
    expect(() => ss.decryptString(c)).toThrow('boom');
  });
});

describe('main 하네스 — safeStorage 옵션과 저장·열기 창', () => {
  it('safeStorage 옵션이 main이 받는 electron에 들어간다', () => {
    let key = 'k1';
    const h = loadMain({ target: 'standalone', userDataDir: path.join(tmp, 'ud'), safeStorage: { keyId: () => key } });
    const c = h.electron.safeStorage.encryptString('t');
    key = 'k2';
    expect(() => h.electron.safeStorage.decryptString(c)).toThrow(DECRYPT_ERROR_MESSAGE);
  });

  it('encryptionAvailable 옵션', () => {
    const h = loadMain({ target: 'standalone', userDataDir: path.join(tmp, 'ud'), encryptionAvailable: () => false });
    expect(h.electron.safeStorage.isEncryptionAvailable()).toBe(false);
  });

  it('저장·열기 창은 대본대로 돌려주고, 대본이 없으면 취소, 호출을 기록한다', async () => {
    const h = loadMain({
      target: 'standalone',
      userDataDir: path.join(tmp, 'ud'),
      saveDialogResults: [{ canceled: false, filePath: path.join(tmp, 'b.wrbackup') }],
      openDialogResults: [{ canceled: false, filePaths: [path.join(tmp, 'b.wrbackup')] }],
    });
    await expect(h.electron.dialog.showSaveDialog(null, { title: 's' })).resolves.toEqual({ canceled: false, filePath: path.join(tmp, 'b.wrbackup') });
    await expect(h.electron.dialog.showSaveDialog(null, { title: 's2' })).resolves.toEqual({ canceled: true, filePath: undefined });
    await expect(h.electron.dialog.showOpenDialog(null, { title: 'o' })).resolves.toEqual({ canceled: false, filePaths: [path.join(tmp, 'b.wrbackup')] });
    await expect(h.electron.dialog.showOpenDialog(null, { title: 'o2' })).resolves.toEqual({ canceled: true, filePaths: [] });
    expect(h.log.filter((e) => e.type.startsWith('dialog.show') && e.type !== 'dialog.showMessageBox').map((e) => e.type))
      .toEqual(['dialog.showSaveDialog', 'dialog.showSaveDialog', 'dialog.showOpenDialog', 'dialog.showOpenDialog']);
  });
});

describe('faultFs', () => {
  const writeTwo = (f) => {
    f.writeFileSync(path.join(tmp, 'a.txt'), 'A');
    f.renameSync(path.join(tmp, 'a.txt'), path.join(tmp, 'b.txt'));
    f.writeFileSync(path.join(tmp, 'c.txt'), 'C');
  };

  it('실패 없이 호출을 세고 경로를 rootDir 기준으로 적는다', () => {
    const ff = createFaultFs({ rootDir: tmp });
    writeTwo(ff.fs);
    expect(ff.count()).toBe(3);
    expect(ff.calls).toEqual([
      { i: 1, op: 'writeFileSync', path: 'a.txt' },
      { i: 2, op: 'renameSync', path: 'a.txt', to: 'b.txt' },
      { i: 3, op: 'writeFileSync', path: 'c.txt' },
    ]);
    expect(fs.readdirSync(tmp).sort()).toEqual(['b.txt', 'c.txt']);
  });

  it('crashFrom: 그 호출부터 모두 실패하고 실행되지 않는다(앞선 결과만 남는다)', () => {
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'crashFrom', at: 2 } });
    let caught = null;
    try { writeTwo(ff.fs); } catch (e) { caught = e; }
    expect(isInjectedCrash(caught)).toBe(true);
    expect(() => ff.fs.writeFileSync(path.join(tmp, 'z.txt'), 'Z')).toThrow(/injected crash/); // 종료 뒤의 호출도 실패
    expect(ff.crashed()).toBe(true);
    expect(fs.readdirSync(tmp)).toEqual(['a.txt']);
  });

  it('crashFrom: 종료 순간 열린 핸들을 닫는다 — 종료 뒤 그 파일 위로 이름 바꾸기가 된다', () => {
    const target = path.join(tmp, 'target.enc');
    fs.writeFileSync(target, 'old');
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'crashFrom', at: 2 } });
    ff.fs.openSync(target, 'r+'); // 1번째 — 열고 닫지 않은 채 종료된다
    expect(() => ff.fs.readFileSync(target)).toThrow(/injected crash/);
    fs.writeFileSync(path.join(tmp, 'new.tmp'), 'new');
    fs.renameSync(path.join(tmp, 'new.tmp'), target); // 핸들이 남아 있으면 Windows에서 EPERM
    expect(fs.readFileSync(target, 'utf8')).toBe('new');
  });

  it('failAt: 그 호출 하나만 오류이고 실행되지 않는다, existsSync는 false', () => {
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failAt', at: 2, code: 'EPERM' } });
    ff.fs.writeFileSync(path.join(tmp, 'a.txt'), 'A');
    expect(() => ff.fs.renameSync(path.join(tmp, 'a.txt'), path.join(tmp, 'b.txt'))).toThrow(expect.objectContaining({ code: 'EPERM' }));
    ff.fs.writeFileSync(path.join(tmp, 'c.txt'), 'C');
    expect(fs.readdirSync(tmp).sort()).toEqual(['a.txt', 'c.txt']);
    const ff2 = createFaultFs({ rootDir: tmp, fault: { kind: 'failAt', at: 1 } });
    expect(ff2.fs.existsSync(path.join(tmp, 'a.txt'))).toBe(false);
    expect(ff2.fs.existsSync(path.join(tmp, 'a.txt'))).toBe(true);
  });

  it('닫기 오류는 핸들을 닫은 채 오류만 알린다 — 그 파일 위로 이름 바꾸기가 된다', () => {
    const target = path.join(tmp, 'target.enc');
    fs.writeFileSync(target, 'old');
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failAt', at: 2 } });
    const fd = ff.fs.openSync(target, 'r+');
    expect(() => ff.fs.closeSync(fd)).toThrow(expect.objectContaining({ code: 'EIO' }));
    fs.writeFileSync(path.join(tmp, 'new.tmp'), 'new');
    fs.renameSync(path.join(tmp, 'new.tmp'), target);
    expect(fs.readFileSync(target, 'utf8')).toBe('new');
  });

  it('failWhere: 조건에 맞는 호출마다 오류', () => {
    const ff = createFaultFs({ rootDir: tmp, fault: { kind: 'failWhere', match: (op, p) => op === 'readFileSync' && p === 'a.txt', code: 'EACCES' } });
    fs.writeFileSync(path.join(tmp, 'a.txt'), 'A');
    fs.writeFileSync(path.join(tmp, 'b.txt'), 'B');
    expect(() => ff.fs.readFileSync(path.join(tmp, 'a.txt'))).toThrow(expect.objectContaining({ code: 'EACCES' }));
    expect(ff.fs.readFileSync(path.join(tmp, 'b.txt'), 'utf8')).toBe('B');
  });

  it('세지 않는 속성은 원래 fs의 것을 내준다', () => {
    const ff = createFaultFs();
    expect(ff.fs.constants).toBe(fs.constants);
  });

  it('enumerateFaults: N = 1..T마다 종료와 한 번 오류', () => {
    expect(enumerateFaults(2)).toEqual([
      { kind: 'crashFrom', at: 1 }, { kind: 'failAt', at: 1, code: 'EIO' },
      { kind: 'crashFrom', at: 2 }, { kind: 'failAt', at: 2, code: 'EIO' },
    ]);
  });
});
