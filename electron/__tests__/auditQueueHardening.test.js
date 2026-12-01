// 설치본 EMR 감사 대기열 보강(REFACTORING_ROADMAP Phase 3 E8, P3-19 — flagged): ① 대기열 교체 직전에 잠금이 아직 내 것인지 다시
// 확인하고, 아니면 바꾸지 않고 다음 회차로 ② 서버 Retry-After에 상한 30분 ③ 대기열·보조 파일 쓰기 뒤 fsync(임시 파일은 이름
// 바꾸기 전). 잠금 획득·대기·보조 파일 동작과 기존 시험(auditResend·audit.characterization)은 그대로다.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { createAuditQueueStore } from '../auditQueueStore.js';
import { classifySendFailure, interpretHttpResponse, MAX_RETRY_AFTER_MS } from '../auditLogic.js';

const require = createRequire(import.meta.url);
const { SAFE_PREFIX } = require('../../scripts/lib/fakeElectron.cjs');

let dirs = [];
function tempDir() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-queue-hard-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  dirs = [];
});

const crypt = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(SAFE_PREFIX + s, 'utf8'),
  decryptString: (b) => {
    const s = Buffer.from(b).toString('utf8');
    if (!s.startsWith(SAFE_PREFIX)) throw new Error('bad');
    return s.slice(SAFE_PREFIX.length);
  },
};
const quiet = { error: () => {}, warn: () => {} };
const QUEUE = 'audit-emr-pending.enc';
const makeStore = (dir, extra = {}) => createAuditQueueStore({ file: path.join(dir, QUEUE), ...crypt, log: quiet, ...extra });
const fileLines = (dir) => (fs.existsSync(path.join(dir, QUEUE)) ? fs.readFileSync(path.join(dir, QUEUE), 'utf8').split('\n').filter(Boolean) : []);
const e = (i) => ({ action: 'emr_extract_record', outcome: 'failure', targetId: `t${i}` });

describe('Retry-After 상한(30분)', () => {
  it('상한은 30분이다', () => {
    expect(MAX_RETRY_AFTER_MS).toBe(30 * 60 * 1000);
  });

  it('초로 준 값이 30분을 넘으면 30분까지만 기다린다', () => {
    expect(classifySendFailure(interpretHttpResponse(429, 'Too Many Requests', { 'retry-after': '7200' })).retryAfterMs).toBe(MAX_RETRY_AFTER_MS);
    expect(classifySendFailure(interpretHttpResponse(429, 'Too Many Requests', { 'retry-after': '1800' })).retryAfterMs).toBe(1_800_000);
  });

  it('날짜로 준 값이 30분보다 멀면 30분까지만 기다린다', () => {
    const twoHours = new Date(Date.now() + 2 * 60 * 60_000).toUTCString();
    expect(classifySendFailure(interpretHttpResponse(429, '', { 'retry-after': twoHours })).retryAfterMs).toBe(MAX_RETRY_AFTER_MS);
  });

  it('30분 이하의 값과 기본값(Retry-After 없음)은 그대로다', () => {
    expect(classifySendFailure(interpretHttpResponse(429, '', { 'retry-after': '900' })).retryAfterMs).toBe(900_000);
    expect(classifySendFailure({ status: 429, code: 'RATE_LIMITED' }).retryAfterMs).toBe(60_000);
  });
});

describe('대기열 교체 직전의 잠금 재확인', () => {
  it('임시 파일을 쓴 뒤 잠금이 다른 프로세스 것으로 바뀌어 있으면 교체하지 않고, 다음 회차에 보낸 줄을 다시 보내지 않고 뺀다', async () => {
    const dir = tempDir();
    const lock = path.join(dir, `${QUEUE}.lock`);
    let stealOnce = true;
    const fsProxy = {
      ...fs,
      writeFileSync: (p, ...a) => {
        const r = fs.writeFileSync(p, ...a);
        // 교체용 임시 파일을 다 쓴 순간, 다른 프로세스가 잠금을 넘겨받았다고 흉내 낸다
        if (stealOnce && String(p).endsWith(`${QUEUE}.tmp`)) { stealOnce = false; fs.writeFileSync(lock, '999999999:other'); }
        return r;
      },
    };
    const store = makeStore(dir, { fs: fsProxy });
    for (let i = 0; i < 3; i += 1) store.enqueue(e(i));
    const before = fs.readFileSync(path.join(dir, QUEUE), 'utf8');

    const sent = [];
    const verdicts = ['ok', 'ok', 'stop'];
    await store.flush(async (entry) => { sent.push(entry.targetId); return verdicts.shift(); });
    expect(sent).toEqual(['t0', 't1', 't2']);
    expect(fs.readFileSync(path.join(dir, QUEUE), 'utf8')).toBe(before); // 바꾸지 않았다
    expect(fs.existsSync(path.join(dir, `${QUEUE}.tmp`))).toBe(false); // 임시 파일은 치웠다
    expect(fs.readFileSync(lock, 'utf8')).toBe('999999999:other'); // 남의 잠금은 건드리지 않는다

    fs.unlinkSync(lock); // 그 프로세스가 잠금을 풀었다
    sent.length = 0;
    await store.flush(async (entry) => { sent.push(entry.targetId); return 'ok'; });
    expect(sent).toEqual(['t2']); // t0·t1은 다시 보내지 않고 이번에 뺀다
    expect(fileLines(dir)).toEqual([]);
  });

  it('남길 줄이 없어 대기열 파일을 지우는 경우도, 지우기 직전에 잠금이 바뀌어 있으면 지우지 않는다', async () => {
    const dir = tempDir();
    const lock = path.join(dir, `${QUEUE}.lock`);
    const queueFile = path.join(dir, QUEUE);
    let queueReads = 0;
    let stealOnce = true;
    const fsProxy = {
      ...fs,
      readFileSync: (p, ...a) => {
        const r = fs.readFileSync(p, ...a);
        // 회차 끝의 다시 읽기(잠금을 잡은 뒤 두 번째 대기열 읽기) 직후 — 다른 프로세스가 잠금을 넘겨받았다고 흉내 낸다
        if (p === queueFile && (queueReads += 1) === 2 && stealOnce) { stealOnce = false; fs.writeFileSync(lock, '999999999:other'); }
        return r;
      },
    };
    const store = makeStore(dir, { fs: fsProxy });
    store.enqueue(e(1));
    const before = fs.readFileSync(queueFile, 'utf8');
    const sent = [];
    await store.flush(async (entry) => { sent.push(entry.targetId); return 'ok'; });
    expect(sent).toEqual(['t1']);
    expect(fs.readFileSync(queueFile, 'utf8')).toBe(before); // 지우지 않았다
    expect(fs.readFileSync(lock, 'utf8')).toBe('999999999:other');

    fs.unlinkSync(lock);
    sent.length = 0;
    await store.flush(async (entry) => { sent.push(entry.targetId); return 'ok'; });
    expect(sent).toEqual([]); // 이미 보낸 줄은 다시 보내지 않고 뺀다
    expect(fileLines(dir)).toEqual([]);
  });
});

describe('쓰기 뒤 fsync', () => {
  function recordingFs() {
    const events = [];
    const fsProxy = {
      ...fs,
      writeFileSync: (p, ...a) => { events.push(['write', path.basename(String(p))]); return fs.writeFileSync(p, ...a); },
      appendFileSync: (p, ...a) => { events.push(['append', path.basename(String(p))]); return fs.appendFileSync(p, ...a); },
      openSync: (p, ...a) => { const fd = fs.openSync(p, ...a); events.push(['open', path.basename(String(p)), fd]); return fd; },
      fsyncSync: (fd) => { events.push(['fsync', fd]); return fs.fsyncSync(fd); },
      renameSync: (from, to) => { events.push(['rename', path.basename(String(from)), path.basename(String(to))]); return fs.renameSync(from, to); },
    };
    // fsync 이벤트를 연 파일 이름으로 바꿔 읽는다
    const named = () => {
      const fdName = new Map();
      return events.flatMap((ev) => {
        if (ev[0] === 'open') { fdName.set(ev[2], ev[1]); return []; }
        if (ev[0] === 'fsync') return [['fsync', fdName.get(ev[1])]];
        return [ev];
      });
    };
    return { fsProxy, named, events };
  }

  it('대기열에 덧붙인 뒤 그 파일을 fsync한다', () => {
    const dir = tempDir();
    const { fsProxy, named } = recordingFs();
    makeStore(dir, { fs: fsProxy }).enqueue(e(1));
    const seq = named().filter(([k, name]) => (k === 'append' || k === 'fsync') && name === QUEUE);
    expect(seq).toEqual([['append', QUEUE], ['fsync', QUEUE]]);
  });

  it('교체용 임시 파일은 쓰고 → fsync → 이름 바꾸기 순서다', async () => {
    const dir = tempDir();
    const store = makeStore(dir);
    for (let i = 0; i < 2; i += 1) store.enqueue(e(i));
    const { fsProxy, named } = recordingFs();
    const store2 = makeStore(dir, { fs: fsProxy });
    await store2.flush(async (entry) => (entry.targetId === 't0' ? 'ok' : 'stop'));
    const tmp = `${QUEUE}.tmp`;
    const seq = named().filter((ev) => ev[1] === tmp);
    expect(seq).toEqual([['write', tmp], ['fsync', tmp], ['rename', tmp, QUEUE]]);
  });

  it('잠금을 못 잡은 추가의 보조 파일(spool)도 쓰고 → fsync → 게시(이름 바꾸기) 순서다', () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, `${QUEUE}.lock`), `${process.ppid}:live`); // 살아 있는 다른 프로세스의 잠금
    const { fsProxy, named } = recordingFs();
    makeStore(dir, { fs: fsProxy, now: (() => { let t = Date.now(); return () => (t += 1000); })() }).enqueue(e(1));
    const spoolTmp = named().find((ev) => ev[0] === 'write' && /\.spool-.*\.tmp$/.test(ev[1]))?.[1];
    expect(spoolTmp).toBeTruthy();
    const seq = named().filter((ev) => ev[1] === spoolTmp);
    expect(seq.map((ev) => ev[0])).toEqual(['write', 'fsync', 'rename']);
  });

  const spoolFiles = (dir) => fs.readdirSync(dir).filter((n) => n.includes('.spool-'));

  it('덧붙인 뒤 fsync만 한 번 실패해도 같은 기록을 보조 파일에 다시 쓰지 않는다 — 한 번만 보낸다', async () => {
    const dir = tempDir();
    let failNext = true;
    const fsProxy = { ...fs, fsyncSync: (fd) => { if (failNext) { failNext = false; throw Object.assign(new Error('EIO'), { code: 'EIO' }); } return fs.fsyncSync(fd); } };
    const store = makeStore(dir, { fs: fsProxy });
    expect(() => store.enqueue(e(1))).not.toThrow();
    expect(fileLines(dir)).toHaveLength(1);
    expect(spoolFiles(dir)).toEqual([]);
    const sent = [];
    await store.flush(async (entry) => { sent.push(entry.targetId); return 'ok'; });
    expect(sent).toEqual(['t1']);
    expect(fileLines(dir)).toEqual([]);
  });

  it('fsync가 계속 실패해도 교체는 원본을 지키고, 보낸 기록은 다시 보내지 않으며, 보조 파일·대기열에 다시 생기지 않는다', async () => {
    const dir = tempDir();
    const fsProxy = { ...fs, fsyncSync: () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }); } };
    const store = makeStore(dir, { fs: fsProxy });
    store.enqueue(e(1));
    store.enqueue(e(2));
    expect(fileLines(dir)).toHaveLength(2);
    expect(spoolFiles(dir)).toEqual([]);
    const before = fs.readFileSync(path.join(dir, QUEUE), 'utf8');
    const sent = [];
    // 첫 회차: t1은 보내고 t2에서 멈춤 → t2를 남기는 교체가 필요하다 → 교체용 임시 파일의 fsync가 실패 → 원본을 그대로 두고
    // 임시 파일을 치우고, 보낸 t1을 기억한다
    await store.flush(async (entry) => { sent.push(entry.targetId); return entry.targetId === 't1' ? 'ok' : 'stop'; });
    expect(fs.readFileSync(path.join(dir, QUEUE), 'utf8')).toBe(before);
    expect(fs.existsSync(path.join(dir, `${QUEUE}.tmp`))).toBe(false);
    // 다음 회차: t1은 다시 보내지 않고 t2만 보낸다 — 남길 줄이 없으니 대기열 파일을 지운다(지우기는 fsync와 무관)
    await store.flush(async (entry) => { sent.push(entry.targetId); return 'ok'; });
    expect(sent).toEqual(['t1', 't2', 't2']);
    expect(fileLines(dir)).toEqual([]);
    expect(spoolFiles(dir)).toEqual([]);
  });

  it('잠금을 못 잡은 추가는 보조 파일의 fsync가 실패해도 게시한다(기록을 남기는 것이 먼저)', () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, `${QUEUE}.lock`), `${process.ppid}:live`);
    const fsProxy = { ...fs, fsyncSync: () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }); } };
    makeStore(dir, { fs: fsProxy, now: (() => { let t = Date.now(); return () => (t += 1000); })() }).enqueue(e(1));
    expect(spoolFiles(dir).filter((n) => n.endsWith('.enc'))).toHaveLength(1);
  });
});
