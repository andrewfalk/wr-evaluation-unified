'use strict';
// electron/main/fs/bootClock.js — 재부팅 확인의 두 가동 시간 원천(REFACTORING_ROADMAP Phase 3, 구간 B 계획 원칙 4 · 위험 14)
//
// 재부팅 확인은 두 원천이 모두 기준보다 줄었을 때만 인정한다(storeState.observeReboot):
//   ① os.uptime()                — Electron 22(libuv 1.43)에서는 "지금 − 부팅 시각"과 같은 값(실측 2026-12-04). 시계를 뒤로
//                                   돌리면 줄 수 있다고 본다
//   ② process.hrtime.bigint()   — 시각과 무관한 단조 카운터(Windows는 부팅부터 세는 시스템 전체 카운터). 드문 기기에서
//                                   절전 복귀 때 다시 셀 수 있다고 본다
// 한쪽이 틀리게 줄어도 다른 쪽이 막는다. 프로세스 가동 시간(process.uptime)은 쓰지 않는다(매 시작이 "확인됨"이 된다).

/**
 * @param {{ os?: { uptime: () => number }, proc?: { hrtime: { bigint: () => bigint } } }} [deps]  시험용 주입
 * @returns {{ uptimeMs: () => number, hrMs: () => number }}
 */
function createBootClock({ os = require('os'), proc = process } = {}) {
  return {
    uptimeMs: () => Math.round(os.uptime() * 1000),
    hrMs: () => Number(proc.hrtime.bigint() / 1000000n),
  };
}

module.exports = { createBootClock };
