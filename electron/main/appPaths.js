'use strict';
// electron/main/appPaths.js — 셸이 쓰는 파일 경로(REFACTORING_ROADMAP Phase 3 P3-05)
// 기준 폴더는 electron/ 한 곳이다 — main.js를 electron/main/**로 나눠도 경로가 바뀌지 않게 여기서만 계산한다.
// preload 두 파일은 electron/ 루트에 그대로 둔다(샌드박스 preload는 로컬 모듈을 require할 수 없다).
const path = require('path');

const ELECTRON_DIR = path.join(__dirname, '..');

module.exports = {
  PRELOAD_INTRANET: path.join(ELECTRON_DIR, 'preload-intranet.js'),
  PRELOAD_STANDALONE: path.join(ELECTRON_DIR, 'preload-standalone.js'),
  APP_ICON: path.join(ELECTRON_DIR, '../public/icon.ico'),
  // 독립형 화면 묶음(vite build --outDir dist/electron) — 이동 가드의 허용 폴더와 loadFile 대상
  STANDALONE_APP_DIR: path.join(ELECTRON_DIR, '../dist/electron'),
  STANDALONE_INDEX_HTML: path.join(ELECTRON_DIR, '../dist/electron/index.html'),
  // EmrHelper.exe — 개발 실행(bin/Release). 패키지된 앱은 process.resourcesPath 아래(extraResources)
  DEV_EMR_HELPER_EXE: path.join(ELECTRON_DIR, 'emr-helper', 'bin', 'Release', 'EmrHelper.exe'),
  // scripts/set-build-target.mjs가 쓰는 빌드 타깃 파일
  BUILD_TARGET_FILE: path.join(ELECTRON_DIR, 'build-target.json'),
};
