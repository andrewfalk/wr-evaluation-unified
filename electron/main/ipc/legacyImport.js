'use strict';
// electron/main/ipc/legacyImport.js — 구형 무릎 프로그램(wr-evaluation) 저장 데이터 읽기(독립형 전용, REFACTORING_ROADMAP Phase 3 P3-06)
// Chromium localStorage → LevelDB → WAL(.log) 포맷 파싱 + UTF-16LE 값 추출(파싱은 ../legacyImport/levelDbReader.js).
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { extractFromWal, extractFromRawScan } = require('../legacyImport/levelDbReader');

/** @param {{ handle: Function }} ipc  등록 관문(createIpc) */
function registerLegacyImportIpc(ipc) {
  // IPC: 구형 무릎 프로그램(wr-evaluation) 저장 데이터 읽기
  // Chromium localStorage → LevelDB → WAL(.log) 포맷 파싱 + UTF-16LE 값 추출
  ipc.handle('load-legacy-data', async () => {
    const debug = [];
    try {
      const legacyPath = path.join(app.getPath('appData'), 'wr-evaluation', 'Local Storage', 'leveldb');
      debug.push(`path: ${legacyPath}`);
      debug.push(`exists: ${fs.existsSync(legacyPath)}`);
      if (!fs.existsSync(legacyPath)) return { debug, data: null };

      const targetKey = 'wrEvaluationSavedItems';
      let savedItems = null;

      // .log 파일 우선 (WAL, 비압축), 이후 .ldb (SSTable)
      const files = fs.readdirSync(legacyPath);
      const logFiles = files.filter(f => f.endsWith('.log'));
      const ldbFiles = files.filter(f => f.endsWith('.ldb'));
      debug.push(`files: log=${logFiles.length} ldb=${ldbFiles.length} (${files.join(', ')})`);

      for (const file of [...logFiles, ...ldbFiles]) {
        const buf = fs.readFileSync(path.join(legacyPath, file));
        debug.push(`${file}: ${buf.length} bytes`);
        if (buf.length === 0) continue;

        const value = file.endsWith('.log')
          ? extractFromWal(buf, targetKey)
          : extractFromRawScan(buf, targetKey);

        debug.push(`${file}: value=${value ? `found(${value.length} chars)` : 'null'}`);

        if (value) {
          try {
            savedItems = JSON.parse(value);
            debug.push(`parsed OK: ${Array.isArray(savedItems) ? savedItems.length + ' items' : typeof savedItems}`);
            break;
          } catch (e) {
            debug.push(`JSON parse error: ${e.message}`);
          }
        }
      }

      return { debug, data: savedItems ? { savedItems } : null };
    } catch (e) {
      debug.push(`FATAL: ${e.message}\n${e.stack}`);
      return { debug, data: null };
    }
  });
}

module.exports = { registerLegacyImportIpc };
