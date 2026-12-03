'use strict';
// scripts/lib/faultFs.cjs
// 전수 실패 주입 시험(구간 B — P3-23c·23d·27b)을 위한 fs 감싸개. 시험용이다.
//
// 저장소 모듈은 fs를 주입받는다(원칙 5). 이 감싸개를 넘기면 동기 fs 호출을 차례로 세고, 정한 번째 호출에 실패를 넣는다.
//   - 실패 없음      { kind: 'none' }                       호출만 센다(전수 시험의 T를 구할 때)
//   - 프로세스 종료  { kind: 'crashFrom', at: N }           N번째 호출부터 모든 호출이 InjectedCrash를 던진다 — 그 호출은
//                                                          실행되지 않는다. 디스크에는 N-1번째까지의 결과만 남는다(= 그 순간 꺼짐).
//                                                          종료로 바뀌는 순간 이 감싸개로 열고 닫지 않은 파일 핸들을 닫는다
//                                                          (실제 프로세스 종료처럼 — Windows에서 열린 핸들은 이름 바꾸기를 막는다)
//   - 한 번 오류     { kind: 'failAt', at: N, code? }        N번째 호출만 오류(code 기본 'EIO')를 던지고 실행하지 않는다.
//                                                          existsSync는 던지지 않고 false를 돌려준다(실제 fs와 같은 모양).
//                                                          closeSync는 핸들을 실제로 닫은 뒤 오류를 던진다(Windows에서 닫기 오류가
//                                                          나도 핸들은 남지 않는다 — 새면 그 파일의 이름 바꾸기가 계속 막힌다)
//   - 조건 오류      { kind: 'failWhere', match, code? }     match(op, relPath)가 참인 호출마다 오류
// 호출 기록(calls)의 경로는 rootDir 기준 상대 경로로 적는다(PC마다 다른 값이 들어가지 않게).
const path = require('path');
const realFs = require('fs');

/** 세는 동기 호출(저장소 모듈이 쓰는 것). 그 밖의 속성은 원래 fs의 것을 그대로 내준다. */
const COUNTED_OPS = Object.freeze([
  'openSync', 'readSync', 'writeSync', 'fsyncSync', 'fdatasyncSync', 'closeSync', 'ftruncateSync', 'fstatSync',
  'readFileSync', 'writeFileSync', 'appendFileSync', 'copyFileSync',
  'renameSync', 'unlinkSync', 'rmSync', 'rmdirSync', 'mkdirSync', 'readdirSync',
  'existsSync', 'statSync', 'lstatSync', 'realpathSync', 'utimesSync',
]);

class InjectedCrash extends Error {
  constructor(index, op) {
    super(`faultFs: injected crash at call ${index} (${op})`);
    this.name = 'InjectedCrash';
    this.code = 'EFAULTCRASH';
  }
}

function injectedError(code, index, op) {
  const err = new Error(`faultFs: injected ${code} at call ${index} (${op})`);
  err.code = code;
  return err;
}

/**
 * @param {{ fault?: object, rootDir?: string, baseFs?: typeof import('fs') }} [options]
 * @returns {{ fs: object, calls: Array<{ i: number, op: string, path: string|null }>, count: () => number, crashed: () => boolean }}
 */
function createFaultFs(options = {}) {
  const baseFs = options.baseFs ?? realFs;
  const fault = options.fault ?? { kind: 'none' };
  const rootDir = options.rootDir ? path.resolve(options.rootDir) : null;
  const calls = [];
  let index = 0;
  let crashed = false;
  const openFds = new Set(); // 이 감싸개로 열고 아직 닫지 않은 fd

  const crashNow = () => {
    crashed = true;
    for (const fd of openFds) { try { baseFs.closeSync(fd); } catch { /* 이미 닫혔으면 그만 */ } }
    openFds.clear();
  };

  const relPath = (arg) => {
    if (typeof arg !== 'string' && !(arg instanceof URL) && !Buffer.isBuffer(arg)) return null; // fd 등
    const p = String(arg);
    if (!rootDir) return p;
    const rel = path.relative(rootDir, path.resolve(p));
    return rel.split(path.sep).join('/');
  };

  const fs = Object.create(baseFs);
  for (const op of COUNTED_OPS) {
    if (typeof baseFs[op] !== 'function') continue;
    fs[op] = function counted(...args) {
      index += 1;
      const i = index;
      const where = relPath(args[0]);
      const entry = { i, op, path: where };
      if (op === 'renameSync' || op === 'copyFileSync') entry.to = relPath(args[1]);
      calls.push(entry);
      if (crashed || (fault.kind === 'crashFrom' && i >= fault.at)) {
        if (!crashed) crashNow();
        throw new InjectedCrash(i, op);
      }
      const failHere = (fault.kind === 'failAt' && i === fault.at)
        || (fault.kind === 'failWhere' && fault.match(op, where, entry.to));
      if (failHere) {
        if (op === 'existsSync') return false;
        // 닫기 오류: 핸들은 닫힌 채 오류만 알린다(살아 있는 프로세스에 핸들이 새면 그 파일의 이름 바꾸기가 계속 막혀 실제와 달라진다)
        if (op === 'closeSync') {
          try { baseFs.closeSync(args[0]); } catch { /* 이미 닫힘 */ }
          openFds.delete(args[0]);
        }
        throw injectedError(fault.code ?? 'EIO', i, op);
      }
      const result = baseFs[op](...args);
      if (op === 'openSync') openFds.add(result);
      if (op === 'closeSync') openFds.delete(args[0]);
      return result;
    };
  }
  return { fs, calls, count: () => index, crashed: () => crashed };
}

/**
 * 전수 실패 주입의 목록: 실패 없이 돌린 호출 수 total에 대해 N = 1..total마다 "N번째부터 종료"와 "N번째만 오류".
 * @param {number} total
 * @param {{ code?: string }} [opts]
 */
function enumerateFaults(total, opts = {}) {
  const out = [];
  for (let at = 1; at <= total; at += 1) {
    out.push({ kind: 'crashFrom', at });
    out.push({ kind: 'failAt', at, code: opts.code ?? 'EIO' });
  }
  return out;
}

const isInjectedCrash = (err) => err instanceof InjectedCrash || err?.code === 'EFAULTCRASH';

module.exports = { createFaultFs, enumerateFaults, InjectedCrash, isInjectedCrash, COUNTED_OPS };
