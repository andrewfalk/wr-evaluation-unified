'use strict';
// electron/main/emr/helperRunner.js — EmrHelper.exe 실행(REFACTORING_ROADMAP Phase 3 P3-08 이동 · P3-20 통합·표준 입력 전달)
//
// 실행 함수는 runHelper 하나다. 환자 정보(주입할 내용·추출 대상)는 임시 파일이나 실행 인자가 아니라 표준 입력으로 넘긴다
// (`--stdin` + JSON 한 건, UTF-8). 헬퍼가 입력을 읽기 전에 끝나도(EMR 창이 없을 때 등) 쓰기 오류를 흡수하고 헬퍼의 결과를
// 그대로 돌려준다. 화면이 받는 결과 모양은 채널마다 그대로다(variant: 'inject' | 'extract').
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { app } = require('electron');
const appPaths = require('../appPaths');

// EmrHelper.exe 경로 해석 (개발: bin/Release, 패키징: extraResources)
function getHelperExe() {
  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
  return isDev
    ? appPaths.DEV_EMR_HELPER_EXE
    : path.join(process.resourcesPath, 'emr-helper', 'EmrHelper.exe');
}

/**
 * EmrHelper를 한 번 실행한다.
 * @param {{
 *   args: string[],              실행 인자(환자 정보 없음)
 *   stdinRequest?: object,       표준 입력으로 넘길 요청 한 건(있으면 args에 '--stdin'을 넣어 부른다)
 *   timeoutMs: number,
 *   variant: 'inject' | 'extract',  결과 모양(주입 채널은 errorCode·진단 로그를 더 싣는다 — 지금 화면이 받는 모양 그대로)
 * }} options
 */
function runHelper({ args, stdinRequest, timeoutMs, variant }) {
  const helperExe = getHelperExe();
  if (!fs.existsSync(helperExe)) {
    return Promise.resolve({ success: false, message: 'EmrHelper.exe not found: ' + helperExe });
  }
  const isInject = variant === 'inject';
  return new Promise((resolve) => {
    let child;
    try {
      child = execFile(
        helperExe, args,
        { timeout: timeoutMs, windowsHide: true, encoding: 'utf-8' },
        (error, stdout, stderr) => resolve(interpretHelperRun({ error, stdout, stderr, timeoutMs, isInject, helperExe })),
      );
    } catch (err) {
      // 실행 자체가 바로 던지는 경우 — 지금처럼 주입은 실패 결과로, 추출은 그대로 던진다(IPC 호출이 거부된다).
      if (!isInject) throw err;
      resolve({ success: false, message: 'EMR inject failed: ' + err.message });
      return;
    }
    if (stdinRequest !== undefined) {
      // 헬퍼가 먼저 끝나면(입력을 읽기 전) 파이프 쓰기가 EPIPE 등으로 실패한다 — 결과는 위 콜백이 정하므로 오류만 흡수한다.
      child.stdin.on('error', (err) => console.warn('[emr-helper] stdin write failed:', err?.code || err?.message));
      child.stdin.end(JSON.stringify(stdinRequest), 'utf-8');
    }
  });
}

function interpretHelperRun({ error, stdout, stderr, timeoutMs, isInject, helperExe }) {
  const trimmed = (stdout || '').trim();
  const trimmedStderr = (stderr || '').trim();

  if (error && error.killed && !trimmed) {
    return { success: false, message: `EmrHelper timeout (${timeoutMs / 1000}s)`, errorCode: error.code || null };
  }

  if (trimmed) {
    try {
      const result = JSON.parse(trimmed);
      if (isInject && !result.success) {
        console.warn('[emr-inject:debug]', {
          candidateWindows: result.candidateWindows || [],
          debugSummary: result.debugSummary,
          stderr: trimmedStderr,
          errorCode: error?.code || null,
          errorMessage: error?.message || null
        });
      }
      return result;
    } catch {
      if (isInject) {
        console.error('[emr-inject:parse-error]', { stdout: trimmed, stderr: trimmedStderr, errorCode: error?.code || null });
        return {
          success: false,
          message: 'EmrHelper response parse error',
          rawStdout: trimmed,
          rawStderr: trimmedStderr || undefined,
          errorCode: error?.code || null
        };
      }
      return { success: false, message: 'EmrHelper response parse error', rawStdout: trimmed, rawStderr: trimmedStderr || undefined };
    }
  }

  if (error) {
    if (isInject) {
      console.error('[emr-inject:startup-error]', { errorCode: error.code || null, errorMessage: error.message, helperExe });
      return {
        success: false,
        message: error.message || trimmedStderr || 'EmrHelper returned no output',
        rawStdout: undefined,
        rawStderr: trimmedStderr || undefined,
        errorCode: error.code || null
      };
    }
    return { success: false, message: error.message || trimmedStderr || 'EmrHelper returned no output', rawStderr: trimmedStderr || undefined, errorCode: error.code || null };
  }

  return isInject
    ? { success: false, message: trimmedStderr || 'EmrHelper returned no output', rawStdout: undefined, rawStderr: trimmedStderr || undefined }
    : { success: false, message: trimmedStderr || 'EmrHelper returned no output' };
}

module.exports = { getHelperExe, runHelper };
