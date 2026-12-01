// EMR 전달 방식(REFACTORING_ROADMAP Phase 3 L8, P3-20 — flagged, 사용자 결정 7): 환자 정보(주입할 내용·추출할 환자번호·재해일자)는
// 헬퍼의 표준 입력으로만 넘긴다 — 임시 파일을 만들지 않고 실행 인자에 싣지 않는다. 헬퍼가 입력을 읽기 전에 끝나도(파이프 쓰기
// 오류) 셸은 오류 없이 헬퍼의 결과를 돌려준다. 메인 프로세스를 하네스(scripts/lib/mainHarness.cjs)로 띄워 본다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { loadMain } = require('../../scripts/lib/mainHarness.cjs');

const tempDirs = [];
function tempRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-main-emr-stdin-'));
  tempDirs.push(dir);
  return dir;
}
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const PATIENT_NO = 'T-0042';
const INJECT = { patientNo: PATIENT_NO, txtSyth1Cont: '시험 소견 "따옴표"\n둘째 줄', _source: 'edited' };

function setup(target, extra = {}) {
  const root = tempRoot();
  const resourcesPath = path.join(root, 'resources');
  fs.mkdirSync(path.join(resourcesPath, 'emr-helper'), { recursive: true });
  fs.writeFileSync(path.join(resourcesPath, 'emr-helper', 'EmrHelper.exe'), '');
  return loadMain({
    target,
    userDataDir: path.join(root, 'userData'),
    isPackaged: true,
    resourcesPath,
    execFile: () => ({ stdout: JSON.stringify({ success: true, message: 'ok' }) }),
    ...extra,
  });
}

/** 호출 동안 임시 폴더에 새로 생긴 emr 관련 파일 */
function tempFilesDuring(fn) {
  const list = () => new Set(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('emr-')));
  const before = list();
  return fn().then((r) => ({ r, created: [...list()].filter((n) => !before.has(n)) }));
}

describe.each(['intranet', 'standalone'])('EMR 표준 입력 전달 — %s', (target) => {
  it('주입: 표준 입력으로 요청 한 건(command·fields)을 보내고, 실행 인자에는 환자 값이 없고, 임시 파일을 만들지 않는다', async () => {
    const h = setup(target);
    if (target === 'standalone') await h.ready();
    const from = h.log.length;
    const { r, created } = await tempFilesDuring(() => h.invoke('emr-inject', [INJECT]));
    expect(r.value).toEqual({ success: true, message: 'ok' });
    expect(created).toEqual([]);
    const exec = h.log.slice(from).find((x) => x.type === 'child_process.execFile');
    expect(exec.args).toEqual(['--stdin']);
    expect(JSON.stringify(exec.args)).not.toContain(PATIENT_NO);
    expect(exec.argFiles).toBeUndefined();
    const stdin = h.log.slice(from).find((x) => x.type === 'child_process.stdin.end').stdin;
    expect(JSON.parse(stdin)).toEqual({ command: 'inject', fields: { patientNo: PATIENT_NO, txtSyth1Cont: INJECT.txtSyth1Cont } }); // 감사 표식 _source는 빠진다
  });

  it('진료기록 추출: 환자번호·재해일자는 표준 입력으로만', async () => {
    const h = setup(target);
    if (target === 'standalone') await h.ready();
    const from = h.log.length;
    const { r, created } = await tempFilesDuring(() => h.invoke('emr-extract-record', [PATIENT_NO, '2026-01-15']));
    expect(r.value.success).toBe(true);
    expect(created).toEqual([]);
    const exec = h.log.slice(from).find((x) => x.type === 'child_process.execFile');
    expect(exec.args).toEqual(['--stdin']);
    expect(exec.options.timeout).toBe(120000);
    const stdin = JSON.parse(h.log.slice(from).find((x) => x.type === 'child_process.stdin.end').stdin);
    expect(stdin).toEqual({ command: 'extract-record', patientNo: PATIENT_NO, injuryDate: '2026-01-15' });
  });

  it('다학제회신 추출은 환자 정보를 넘기지 않으므로 표준 입력을 쓰지 않는다', async () => {
    const h = setup(target);
    if (target === 'standalone') await h.ready();
    const from = h.log.length;
    await h.invoke('emr-extract-consultation', []);
    const log = h.log.slice(from);
    expect(log.find((x) => x.type === 'child_process.execFile').args).toEqual(['--extract-consultation']);
    expect(log.some((x) => x.type === 'child_process.stdin.end')).toBe(false);
  });

  it('헬퍼가 입력을 읽기 전에 끝나 파이프 쓰기가 실패해도 오류 없이 헬퍼의 결과를 돌려준다', async () => {
    const h = setup(target, {
      stdinError: 'EPIPE',
      execFile: () => ({ stdout: JSON.stringify({ success: false, message: 'No Internet Explorer_Server found. Is EMR running?' }) }),
    });
    if (target === 'standalone') await h.ready();
    const inject = await h.invoke('emr-inject', [INJECT]);
    const extract = await h.invoke('emr-extract-record', [PATIENT_NO, '']);
    expect(inject.value).toMatchObject({ success: false, message: 'No Internet Explorer_Server found. Is EMR running?' });
    expect(extract.value).toMatchObject({ success: false, message: 'No Internet Explorer_Server found. Is EMR running?' });
  });
});
