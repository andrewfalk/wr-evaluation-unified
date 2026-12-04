'use strict';
// electron/main/fs/atomicFile.js — 독립형 저장소의 원자적 쓰기·엄격 읽기·남은 임시 파일 복구(REFACTORING_ROADMAP Phase 3 P3-23c)
//
// 구간 B 계획의 원칙 3·4를 따른다.
//   - 모든 연산은 동기다(재시도 대기도 동기). 채널 핸들러 안에서 다른 연산이 끼어들지 않게.
//   - 쓰기 = 같은 폴더의 임시 파일(.tmp로 끝남)에 쓰고 fsync → 이름 바꾸기(EPERM·EBUSY·EACCES는 10 ms 간격, 합계 약 1초 재시도)
//     → 최종 이름으로 다시 열어 fsync. 최종 fsync가 실패하면 던진다(그때 새 내용은 이미 최종 이름에 있다 — err.renamed = true).
//   - 읽기는 ENOENT만 "없음", 그 밖의 오류는 "읽지 못함"(조용히 기본값으로 바꾸지 않는다).
//   - 지우지 않는다: 옛 사본은 옮겨 둔다(moveAside). 시작 때 남은 임시 파일도 지우지 않고, 최종 파일이 없고 임시 파일이 온전할 때만
//     이름 바꾸기를 마저 한다(그 밖에는 그대로 두고 알린다).
// fs·대기·시계는 주입받는다(전기 없이 시험 — 원칙 5). 이 파일은 아직 어디에도 연결하지 않는다(원칙 6).
const nodeFs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TMP_SUFFIX = '.tmp';
const RETRY_CODES = Object.freeze(['EPERM', 'EBUSY', 'EACCES']);
const RETRY_INTERVAL_MS = 10;
const RETRY_BUDGET_MS = 1000;

function defaultSleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * 임시 파일 이름: <최종 이름>.<pid>-<순번>-<무작위>.tmp — 최종 이름을 되찾을 수 있다. `.json`·`.enc`로 끝나지 않는다(옛 리더가 줍지
 * 않게). 무작위 조각은 다시 시작한 프로세스가 같은 pid·순번을 받아도 남아 있는 임시 파일과 겹치지 않게 한다(pid는 재사용된다).
 */
const TMP_PATTERN = /^(.+)\.(\d+)-(\d+)-([0-9a-f]+)\.tmp$/;
const TMP_CREATE_ATTEMPTS = 5;

/**
 * @param {{
 *   fs?: typeof import('fs'),
 *   sleepSync?: (ms: number) => void,
 *   now?: () => number,
 *   pid?: number,
 *   retryBudgetMs?: number,
 *   randomHex?: () => string,   임시 파일 이름의 무작위 조각(시험에서 고정)
 * }} [options]
 */
function createAtomicFile(options = {}) {
  const fs = options.fs ?? nodeFs;
  const sleepSync = options.sleepSync ?? defaultSleepSync;
  const now = options.now ?? (() => Date.now());
  const pid = options.pid ?? process.pid;
  const retryBudgetMs = options.retryBudgetMs ?? RETRY_BUDGET_MS;
  const randomHex = options.randomHex ?? (() => crypto.randomBytes(4).toString('hex'));
  let seq = 0;

  /** 이름 바꾸기 — 열린 파일 때문에 잠시 실패하는 경우(EPERM·EBUSY·EACCES)만 동기로 다시 한다. */
  function renameWithRetry(from, to) {
    const start = now();
    for (;;) {
      try {
        fs.renameSync(from, to);
        return;
      } catch (err) {
        if (!RETRY_CODES.includes(err?.code) || now() - start >= retryBudgetMs) throw err;
        sleepSync(RETRY_INTERVAL_MS);
      }
    }
  }

  function fsyncPath(target) {
    const fd = fs.openSync(target, 'r+');
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  }

  function tmpPathFor(finalPath) {
    seq += 1;
    return `${finalPath}.${pid}-${seq}-${randomHex()}${TMP_SUFFIX}`;
  }

  /** 새 임시 파일을 만든다(이미 있으면 덮지 않고 다른 이름으로 — 남아 있는 임시 파일은 복구 대상이다). */
  function openNewTmp(finalPath) {
    for (let attempt = 1; ; attempt += 1) {
      const tmp = tmpPathFor(finalPath);
      try {
        return { tmp, fd: fs.openSync(tmp, 'wx') };
      } catch (err) {
        if (err?.code !== 'EEXIST' || attempt >= TMP_CREATE_ATTEMPTS) throw err;
      }
    }
  }

  /**
   * 원자적 쓰기. 끝나면 새 내용이 최종 이름에 있고 최종 이름으로 fsync까지 됐다.
   * 이름 바꾸기 전에 실패하면 그 임시 파일을 치우고(이 호출이 만든 미완성 파일이다) 던진다 — 최종 이름의 옛 내용은 그대로다.
   * 이름 바꾼 뒤(최종 fsync) 실패하면 err.renamed = true로 던진다.
   * verify(선택): 임시 파일을 디스크에 내린 뒤 **다시 읽은 내용**으로 부른다 — 참이 아니거나 던지면 이름을 바꾸지 않고(최종 이름의 옛 내용은
   * 그대로) 임시 파일을 치운 뒤 던진다(code VERIFY). 백업 내보내기가 쓴다(P3-27b — 다시 읽어 풀어 본 뒤에만 넣는다).
   * @param {string} finalPath
   * @param {string|Buffer} data
   * @param {{ verify?: (written: Buffer) => boolean }} [opts]
   */
  function writeAtomic(finalPath, data, opts = {}) {
    const { tmp, fd } = openNewTmp(finalPath); // 만들지 못하면 여기서 던진다(남의 임시 파일을 건드리지 않는다)
    let renamed = false;
    try {
      try {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
        let off = 0;
        while (off < buf.length) off += fs.writeSync(fd, buf, off, buf.length - off);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      if (opts.verify) {
        let ok = false;
        try { ok = !!opts.verify(fs.readFileSync(tmp)); } catch { ok = false; }
        if (!ok) throw Object.assign(new Error('atomic: written content failed verification'), { code: 'VERIFY' });
      }
      renameWithRetry(tmp, finalPath);
      renamed = true;
      fsyncPath(finalPath);
    } catch (err) {
      if (!renamed) {
        try { fs.unlinkSync(tmp); } catch { /* 없거나 지울 수 없다 — 시작 때 복구 대상 */ }
      } else if (err && typeof err === 'object') {
        err.renamed = true;
      }
      throw err;
    }
  }

  /**
   * 엄격 읽기. ENOENT만 absent.
   * @returns {{ state: 'absent' } | { state: 'ok', data: Buffer } | { state: 'unreadable', reason: string }}
   */
  function readStrict(filePath) {
    try {
      return { state: 'ok', data: fs.readFileSync(filePath) };
    } catch (err) {
      if (err?.code === 'ENOENT') return { state: 'absent' };
      return { state: 'unreadable', reason: err?.code || 'EIO' };
    }
  }

  /**
   * 폴더 목록(엄격). ENOENT는 빈 목록.
   * @returns {{ state: 'ok', names: string[] } | { state: 'unreadable', reason: string }}
   */
  function listDir(dir) {
    try {
      return { state: 'ok', names: fs.readdirSync(dir).sort() };
    } catch (err) {
      if (err?.code === 'ENOENT') return { state: 'ok', names: [] };
      return { state: 'unreadable', reason: err?.code || 'EIO' };
    }
  }

  function ensureDir(dir) {
    fs.mkdirSync(dir, { recursive: true });
  }

  /**
   * 엄격한 존재 확인: ENOENT만 "없음", 그 밖의 오류는 던진다. Windows의 이름 바꾸기는 대상을 덮어쓰므로, "덮지 않는다"를 지키는
   * 확인에서 입출력 오류를 "없음"으로 읽으면 안 된다(existsSync는 모든 오류를 false로 돌려준다).
   */
  function existsStrict(p) {
    try {
      fs.lstatSync(p);
      return true;
    } catch (err) {
      if (err?.code === 'ENOENT') return false;
      throw err;
    }
  }

  /**
   * 옛 사본을 지우지 않고 옮겨 둔다(같은 볼륨 이름 바꾸기). 옮길 자리에 파일이 있으면 덮지 않고 던진다(EEXIST).
   * 존재 확인을 하지 못하면 옮기지 않고 던진다.
   * @returns {'moved' | 'absent'}
   */
  function moveAside(fromPath, toPath) {
    if (!existsStrict(fromPath)) return 'absent';
    ensureDir(path.dirname(toPath));
    if (existsStrict(toPath)) {
      const err = new Error(`moveAside: target exists: ${path.basename(toPath)}`);
      err.code = 'EEXIST';
      throw err;
    }
    renameWithRetry(fromPath, toPath);
    return 'moved';
  }

  /**
   * 폴더에 남은 임시 파일을 복구한다 — 지우지 않는다.
   * 최종 파일이 없고 validate(임시 파일 내용)가 참이면 이름 바꾸기를 마저 하고 최종 이름으로 fsync한다.
   * 그 밖(최종 파일이 있음 · 최종 파일의 존재를 확인하지 못함 · 내용이 온전하지 않음 · 읽지 못함 · 이름 규칙 밖)은 그 자리에 두고
   * orphans로 돌려준다. 폴더 목록을 읽지 못하면 listError로 알린다(빈 폴더와 구분한다). 이름을 바꾼 뒤 최종 이름의 fsync만
   * 실패하면 recovered에 넣고 unsynced에도 알린다(파일은 최종 이름에 있다).
   * @param {string} dir
   * @param {(data: Buffer, finalName: string) => boolean} validate
   * @returns {{ recovered: string[], orphans: Array<{ name: string, reason: string }>, unsynced: Array<{ name: string, reason: string }>, listError: string|null }}
   */
  function recoverTemps(dir, validate) {
    const out = { recovered: [], orphans: [], unsynced: [], listError: null };
    const listed = listDir(dir);
    if (listed.state !== 'ok') { out.listError = listed.reason; return out; }
    for (const name of listed.names) {
      if (!name.endsWith(TMP_SUFFIX)) continue;
      const m = TMP_PATTERN.exec(name);
      if (!m) { out.orphans.push({ name, reason: 'bad_name' }); continue; }
      const finalName = m[1];
      const tmpPath = path.join(dir, name);
      const finalPath = path.join(dir, finalName);
      let finalExists;
      try { finalExists = existsStrict(finalPath); } catch (err) { out.orphans.push({ name, reason: err?.code || 'EIO' }); continue; }
      if (finalExists) { out.orphans.push({ name, reason: 'final_exists' }); continue; }
      const read = readStrict(tmpPath);
      if (read.state !== 'ok') { out.orphans.push({ name, reason: read.state === 'unreadable' ? read.reason : 'absent' }); continue; }
      let valid = false;
      try { valid = !!validate(read.data, finalName); } catch { valid = false; }
      if (!valid) { out.orphans.push({ name, reason: 'invalid' }); continue; }
      // 쓰기와 같은 순서: 임시 파일을 먼저 디스크에 내린다(캐시에서만 온전히 읽히는 내용을 최종 이름으로 올리지 않게)
      try {
        fsyncPath(tmpPath);
      } catch (err) {
        out.orphans.push({ name, reason: err?.code || 'EIO' });
        continue;
      }
      try {
        renameWithRetry(tmpPath, finalPath);
      } catch (err) {
        out.orphans.push({ name, reason: err?.code || 'EIO' });
        continue;
      }
      try {
        fsyncPath(finalPath);
        out.recovered.push(finalName);
      } catch (err) {
        // 이름은 이미 바뀌었다 — 파일은 최종 이름에 있고, 디스크에 내려 썼는지만 확인하지 못했다
        out.recovered.push(finalName);
        out.unsynced.push({ name: finalName, reason: err?.code || 'EIO' });
      }
    }
    return out;
  }

  return { writeAtomic, readStrict, listDir, ensureDir, existsStrict, moveAside, recoverTemps, renameWithRetry, fsyncPath };
}

module.exports = { createAtomicFile, TMP_SUFFIX, TMP_PATTERN, RETRY_CODES, RETRY_INTERVAL_MS, RETRY_BUDGET_MS };
