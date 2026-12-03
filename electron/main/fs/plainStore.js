'use strict';
// electron/main/fs/plainStore.js — 독립형 저장소의 평문 백엔드(REFACTORING_ROADMAP Phase 3 P3-23c)
//
// 옛 경로 그대로(wr-eval-data\ 아래 saved\<id>.json · patients\<id>.json · index.json · autosave.json · settings.json ·
// custom-presets.json)를 암호화 백엔드(secureStore.js)와 같은 인터페이스·같은 엄격 읽기로 다룬다.
//   - 평문 유지 모드(처음부터 암호화를 쓸 수 없는 PC)의 정본이고, 이전 때 옛 평문을 읽는 원천이다.
//   - 읽기: ENOENT만 absent, JSON 해석 실패·입출력 오류는 unreadable(예전 jsonStore처럼 기본값으로 숨기지 않는다).
//   - 쓰기: atomicFile의 원자적 쓰기. 값 쓰기는 예전과 같은 모양(JSON.stringify(value, null, 2)).
// 이 파일은 아직 어디에도 연결하지 않는다(원칙 6).
const { createItemBackend } = require('./secureStore');

/**
 * @param {{ atomic: ReturnType<import('./atomicFile').createAtomicFile>, dataDir: string }} opts
 */
function createPlainStore({ atomic, dataDir }) {
  return createItemBackend({
    atomic,
    rootDir: dataDir,
    ext: '.json',
    encodeText: (text) => text,
    decode: (buf) => ({ ok: true, text: buf.toString('utf8') }),
    formatValue: (value) => JSON.stringify(value, null, 2),
  });
}

module.exports = { createPlainStore };
