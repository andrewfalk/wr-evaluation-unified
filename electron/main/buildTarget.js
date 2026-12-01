'use strict';
// electron/main/buildTarget.js — 빌드 타깃 판정 · 인트라넷 주소 · 허용 origin(REFACTORING_ROADMAP Phase 3 P3-05)
// 메인 프로세스의 여러 묶음(창·EMR·업데이터·이관·IPC 관문)이 함께 쓰는 값이라 한 곳에서 불러올 때 한 번 정한다.
//
// 빌드 타깃(REFACTORING_ROADMAP Phase 3 E5, P3-14):
//  - 패키지된 설치본: 빌드 메타(package.json의 buildTarget — electron-builder.{standalone,intranet}.yml의 extraMetadata)만 따른다.
//    환경변수로 바뀌지 않는다. 메타가 없거나 알 수 없는 값이면 BUILD_TARGET_ERROR — 시작부(main.js)가 오류 창을 띄우고 끝낸다
//    (독립형으로 넘어가지 않는다).
//  - 개발 실행: WR_BUILD_TARGET(없으면 독립형). 인트라넷 주소는 WR_INTRANET_URL(인트라넷이고 없으면 기본 주소).
const { app } = require('electron');

// 기본 주소는 설정 창(src/core/components/settings/connectionStatus.ts)과 인트라넷 preload의 값과 같아야 한다
// (src/core/components/settings/__tests__/defaultIntranetUrl.consistency.test.ts).
const DEFAULT_INTRANET_URL = 'https://wr.hospital.local:8443';

const BUILD_TARGETS = ['standalone', 'intranet'];

/** 순수 판정 — 시험에서 직접 부른다. @returns {{ target: 'standalone' | 'intranet' | null, error: string | null }} */
function resolveBuildTarget({ isPackaged, packageBuildTarget, envBuildTarget }) {
  if (isPackaged) {
    return BUILD_TARGETS.includes(packageBuildTarget)
      ? { target: packageBuildTarget, error: null }
      : { target: null, error: packageBuildTarget === undefined ? 'missing' : 'unknown' };
  }
  return { target: envBuildTarget === 'intranet' ? 'intranet' : 'standalone', error: null };
}

function readPackageBuildTarget() {
  try {
    return require('../../package.json').buildTarget;
  } catch {
    return undefined;
  }
}

const RESOLVED = resolveBuildTarget({
  isPackaged: app.isPackaged,
  packageBuildTarget: app.isPackaged ? readPackageBuildTarget() : undefined,
  envBuildTarget: process.env.WR_BUILD_TARGET,
});
/** 패키지된 앱에 빌드 메타가 없거나 알 수 없는 값이면 'missing' | 'unknown', 아니면 null */
const BUILD_TARGET_ERROR = RESOLVED.error;
const IS_INTRANET_BUILD = RESOLVED.target === 'intranet';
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

module.exports = {
  DEFAULT_INTRANET_URL, IS_INTRANET_BUILD, INTRANET_URL, ALLOWED_ORIGIN, isAllowedSender,
  BUILD_TARGET_ERROR, resolveBuildTarget,
};
