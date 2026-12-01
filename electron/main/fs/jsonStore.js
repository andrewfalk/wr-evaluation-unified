'use strict';
// electron/main/fs/jsonStore.js — 독립형 파일 저장소의 평문 JSON 읽기·쓰기 헬퍼(REFACTORING_ROADMAP Phase 3 P3-07)
// 지금 동작 그대로다: 읽기 실패(없음·깨짐)는 기본값, 쓰기는 그 자리에 바로 쓴다. 구간 B에서 암호화 저장소로 바뀐다.
const fs = require('fs');
const path = require('path');

function sanitizeId(id) {
  const str = String(id);
  if (!/^[\w-]+$/.test(str)) {
    throw new Error('Invalid id: ' + str.slice(0, 50));
  }
  return str;
}

/** @param {{ dataDir: string, patientsDir: string, savedDir: string }} dirs  electron/paths.js의 getDataPaths(app) */
function createJsonStore({ dataDir, patientsDir, savedDir }) {
  function ensureDirs() {
    for (const dir of [dataDir, patientsDir, savedDir]) {
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    }
  }

  function readJsonFile(filePath, fallback = null) {
    try {
      if (!fs.existsSync(filePath)) return fallback;
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    } catch { return fallback; }
  }

  function writeJsonFile(filePath, data) {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  }

  // index.json: 환자 메타 목록
  function loadIndex() {
    return readJsonFile(path.join(dataDir, 'index.json'), []);
  }

  function saveIndex(index) {
    writeJsonFile(path.join(dataDir, 'index.json'), index);
  }

  return { ensureDirs, readJsonFile, writeJsonFile, loadIndex, saveIndex };
}

module.exports = { createJsonStore, sanitizeId };
