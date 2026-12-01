'use strict';
// electron/main/buildTarget.js — 빌드 타깃 판정 · 인트라넷 주소 · 허용 origin(REFACTORING_ROADMAP Phase 3 P3-05)
// 메인 프로세스의 여러 묶음(창·EMR·업데이터·이관·IPC 관문)이 함께 쓰는 값이라 한 곳에서 불러올 때 한 번 정한다.
//
// Build target: 'intranet' or 'standalone' (default)
// Set WR_BUILD_TARGET=intranet + WR_INTRANET_URL=<인트라넷 주소>
// OR run `npm run electron:build:intranet` which writes electron/build-target.json.
const fs = require('fs');
const { BUILD_TARGET_FILE } = require('./appPaths');

// 기본 주소는 설정 창(src/core/components/settings/connectionStatus.ts)과 인트라넷 preload의 값과 같아야 한다
// (src/core/components/settings/__tests__/defaultIntranetUrl.consistency.test.ts).
const DEFAULT_INTRANET_URL = 'https://wr.hospital.local:8443';

function detectBuildTarget() {
  if (process.env.WR_BUILD_TARGET) return process.env.WR_BUILD_TARGET;
  try {
    return JSON.parse(fs.readFileSync(BUILD_TARGET_FILE, 'utf-8')).target || '';
  } catch { return ''; }
}
const IS_INTRANET_BUILD = detectBuildTarget() === 'intranet';
const INTRANET_URL      = (process.env.WR_INTRANET_URL || (IS_INTRANET_BUILD ? DEFAULT_INTRANET_URL : '')).trim().replace(/\/$/, '');

// Allowed origin for intranet build — derived from WR_INTRANET_URL.
// EMR ipc handlers reject requests from any other origin.
function getAllowedOrigin() {
  if (!INTRANET_URL) return null;
  try { return new URL(INTRANET_URL).origin; } catch { return null; }
}
const ALLOWED_ORIGIN = getAllowedOrigin();

function isAllowedSender(url) {
  if (!IS_INTRANET_BUILD) return true; // standalone: no origin gate
  if (!ALLOWED_ORIGIN) return false;
  try { return new URL(url).origin === ALLOWED_ORIGIN; } catch { return false; }
}

module.exports = { DEFAULT_INTRANET_URL, IS_INTRANET_BUILD, INTRANET_URL, ALLOWED_ORIGIN, isAllowedSender };
