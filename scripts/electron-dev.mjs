#!/usr/bin/env node
// scripts/electron-dev.mjs — 개발 실행(`electron .`)을 타깃을 정해 띄운다(REFACTORING_ROADMAP Phase 3 E5, P3-14).
//
//   node scripts/electron-dev.mjs standalone|intranet [electron 인자…]
//   (npm run electron:dev / electron:dev:intranet이 부른다)
//
// 개발 실행의 타깃은 환경변수 WR_BUILD_TARGET 하나로 정한다 — 예전처럼 electron/build-target.json을 쓰지 않는다
// (패키지된 설치본은 빌드 메타만 따른다: electron/main/buildTarget.js). 인트라넷 주소는 WR_INTRANET_URL을 그대로 넘긴다.
// 이 PC에 설치본이 깔려 있으면 같은 userData를 쓰게 되므로, 설치본 데이터와 섞지 않으려면 `--user-data-dir=<빈 폴더>`를 넘긴다.
// 독립형은 --user-data-dir을 주지 않으면 설치본과 다른 개발용 데이터 폴더를 기본으로 준다(구간 B 원칙 8 — 개발 실행이 설치본의
// 저장소를 열지 않게. 셸도 기본 경로의 개발 실행이면 저장소를 열지 않는다: electron/main/fs/storeRuntime.js).
import os from 'node:os';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [target, ...electronArgs] = process.argv.slice(2);
if (target !== 'standalone' && target !== 'intranet') {
  console.error('사용: node scripts/electron-dev.mjs standalone|intranet [electron 인자…]');
  process.exit(2);
}
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const electronBinary = createRequire(import.meta.url)('electron'); // npm의 electron 패키지는 실행 파일 경로를 내보낸다
/** 독립형 개발 실행의 기본 데이터 폴더 — 설치본의 userData(appData\wr-evaluation-unified)와 다른 자리 */
function devUserDataDir(env = process.env) {
  const base = env.LOCALAPPDATA || os.tmpdir();
  return path.join(base, 'wr-evaluation-unified-dev', 'standalone');
}
const hasUserDataDir = electronArgs.some((a) => a === '--user-data-dir' || a.startsWith('--user-data-dir='));
const args = target === 'standalone' && !hasUserDataDir ? [`--user-data-dir=${devUserDataDir()}`, ...electronArgs] : electronArgs;
if (args !== electronArgs) console.log(`[electron-dev] 독립형 개발 데이터 폴더: ${devUserDataDir()}`);
const child = spawn(electronBinary, ['.', ...args], {
  cwd: repo,
  stdio: 'inherit',
  env: { ...process.env, WR_BUILD_TARGET: target },
});
child.on('exit', (code, signal) => process.exit(signal ? 1 : (code ?? 0)));
