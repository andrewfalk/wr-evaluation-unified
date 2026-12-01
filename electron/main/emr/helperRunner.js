'use strict';
// electron/main/emr/helperRunner.js — EmrHelper.exe 실행(REFACTORING_ROADMAP Phase 3 P3-08)
// 두 실행 함수(runHelper · execEmrInject)는 지금 그대로 옮겼다 — 하나로 합치는 일은 전달 방식 변경(P3-20)과 함께.
const fs = require('fs');
const os = require('os');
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

// EmrHelper 실행 공통 래퍼 (args: string[], timeoutMs: number)
function runHelper(args, timeoutMs = 15000) {
  const helperExe = getHelperExe();
  if (!fs.existsSync(helperExe)) {
    return Promise.resolve({ success: false, message: 'EmrHelper.exe not found: ' + helperExe });
  }
  return new Promise((resolve) => {
    execFile(
      helperExe, args,
      { timeout: timeoutMs, windowsHide: true, encoding: 'utf-8' },
      (error, stdout, stderr) => {
        const trimmed = (stdout || '').trim();
        const trimmedStderr = (stderr || '').trim();

        if (error && error.killed && !trimmed) {
          resolve({ success: false, message: `EmrHelper timeout (${timeoutMs / 1000}s)`, errorCode: error.code || null });
          return;
        }

        if (trimmed) {
          try {
            resolve(JSON.parse(trimmed));
          } catch {
            resolve({ success: false, message: 'EmrHelper response parse error', rawStdout: trimmed, rawStderr: trimmedStderr || undefined });
          }
          return;
        }

        if (error) {
          resolve({ success: false, message: error.message || trimmedStderr || 'EmrHelper returned no output', rawStderr: trimmedStderr || undefined, errorCode: error.code || null });
          return;
        }

        resolve({ success: false, message: trimmedStderr || 'EmrHelper returned no output' });
      }
    );
  });
}

async function execEmrInject(fieldData) {
  const tmpJson   = path.join(os.tmpdir(), `emr-inject-${Date.now()}.json`);
  const helperExe = getHelperExe();

  if (!fs.existsSync(helperExe)) {
    return { success: false, message: 'EmrHelper.exe not found: ' + helperExe };
  }

  try {
    fs.writeFileSync(tmpJson, JSON.stringify(fieldData), 'utf-8');

    const helperRun = await new Promise((resolve) => {
      execFile(
        helperExe,
        ['--json', tmpJson],
        { timeout: 15000, windowsHide: true, encoding: 'utf-8' },
        (error, stdout, stderr) => {
          resolve({ error: error || null, stdout: stdout || '', stderr: stderr || '' });
        }
      );
    });

    const { error, stdout, stderr } = helperRun;
    const trimmed       = stdout.trim();
    const trimmedStderr = stderr.trim();

    if (error && error.killed && !trimmed) {
      return { success: false, message: 'EmrHelper timeout (15s)', errorCode: error.code || null };
    }

    if (trimmed) {
      try {
        const result = JSON.parse(trimmed);
        if (!result.success) {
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
        console.error('[emr-inject:parse-error]', { stdout: trimmed, stderr: trimmedStderr, errorCode: error?.code || null });
        return {
          success: false,
          message: 'EmrHelper response parse error',
          rawStdout: trimmed,
          rawStderr: trimmedStderr || undefined,
          errorCode: error?.code || null
        };
      }
    }

    if (error) {
      console.error('[emr-inject:startup-error]', { errorCode: error.code || null, errorMessage: error.message, helperExe });
      return {
        success: false,
        message: error.message || trimmedStderr || 'EmrHelper returned no output',
        rawStdout: undefined,
        rawStderr: trimmedStderr || undefined,
        errorCode: error.code || null
      };
    }

    return { success: false, message: trimmedStderr || 'EmrHelper returned no output', rawStdout: undefined, rawStderr: trimmedStderr || undefined };
  } catch (err) {
    return { success: false, message: 'EMR inject failed: ' + err.message };
  } finally {
    try { fs.unlinkSync(tmpJson); } catch { /* 이미 없거나 지울 수 없다 — 다음 정리에 맡긴다 */ }
  }
}

module.exports = { getHelperExe, runHelper, execEmrInject };
