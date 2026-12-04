'use strict';
// scripts/lib/storeFixture.cjs — 독립형 저장소 시험의 공통 보조(REFACTORING_ROADMAP Phase 3 P3-23d). 시험용이다.
//   - makeStoreEnv: 주입한 fs·가짜 safeStorage·가짜 시계로 저장소 모듈들을 만든다
//   - writeLegacyFixture: 옛 독립형의 평문 데이터 폴더(합성 값 — 실제 환자 값·이름 없음)를 만든다
//   - tree: 폴더 아래 모든 파일(상대 경로 → 글자)
const fs = require('fs');
const path = require('path');
const { createAtomicFile } = require('../../electron/main/fs/atomicFile.js');
const { createSecureStore } = require('../../electron/main/fs/secureStore.js');
const { createPlainStore } = require('../../electron/main/fs/plainStore.js');
const { createStoreState } = require('../../electron/main/fs/storeState.js');
const { createPlainArchive } = require('../../electron/main/fs/plainArchive.js');
const { createFakeSafeStorage } = require('./fakeElectron.cjs');

/**
 * @param {{ dataDir: string, fs?: typeof import('fs'), keyId?: () => string, clock?: { now: () => number, uptimeMs: () => number, hrMs?: () => number } }} opts
 *   clock.hrMs(재부팅 확인의 원천 ② — 없으면 uptimeMs와 같이 움직인다)
 */
function makeStoreEnv({ dataDir, fs: fsImpl = fs, keyId = () => 'K1', clock } = {}) {
  const atomic = createAtomicFile({ fs: fsImpl, sleepSync: () => {} });
  const ss = createFakeSafeStorage({ keyId });
  const state = createStoreState({ atomic, dataDir });
  const openGen = (n) => createSecureStore({ atomic, genDir: state.paths.genDir(n), encryptString: ss.encryptString, decryptString: ss.decryptString });
  const plain = createPlainStore({ atomic, dataDir });
  const archive = createPlainArchive({ atomic, fs: fsImpl, dataDir });
  const c = clock ?? { now: () => Date.UTC(2026, 11, 3, 9, 0, 0), uptimeMs: () => 3_600_000 };
  return { fs: fsImpl, atomic, ss, state, openGen, plain, archive, now: c.now, uptimeMs: c.uptimeMs, hrMs: c.hrMs ?? c.uptimeMs };
}

/** 합성 환자(실제 값 아님). */
function synthPatient(n) {
  return { id: `p-${n}`, phase: 'evaluation', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: `2026-01-0${(n % 9) + 1}T00:00:00.000Z`, data: { shared: { name: `합성${n}` }, modules: {}, activeModules: [] } };
}

/**
 * 옛 독립형(평문)의 데이터 폴더. 파일 글자는 옛 jsonStore와 같은 모양(JSON.stringify(v, null, 2)).
 * @param {string} dataDir
 * @param {{ patients?: number, items?: number, autosave?: boolean, settings?: boolean, presets?: boolean, extra?: (dir: string) => void }} [o]
 */
function writeLegacyFixture(dataDir, o = {}) {
  const nPatients = o.patients ?? 3;
  const patients = Array.from({ length: nPatients }, (_, i) => synthPatient(i + 1));
  const w = (rel, v) => {
    const p = path.join(dataDir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, typeof v === 'string' ? v : JSON.stringify(v, null, 2), 'utf8');
  };
  for (const p of patients) w(`patients/${p.id}.json`, p);
  w('index.json', patients.map((p) => ({ id: p.id, name: p.data.shared.name, createdAt: p.createdAt, updatedAt: p.updatedAt })));
  for (let i = 1; i <= (o.items ?? 2); i += 1) {
    w(`saved/item-${i}.json`, { id: `item-${i}`, name: `합성 저장 ${i}`, count: patients.length, savedAt: `2026-02-0${i}T00:00:00.000Z`, patients });
  }
  if (o.autosave !== false) w('autosave.json', { patients, savedAt: '2026-03-01T00:00:00.000Z' });
  if (o.settings !== false) w('settings.json', { theme: 'light', apiBaseUrl: '' });
  if (o.presets !== false) w('custom-presets.json', [{ id: 'preset-1', name: '합성 프리셋' }]);
  if (o.extra) o.extra(dataDir);
  return { patients };
}

/** 폴더 아래 모든 파일(상대 경로 '/' → 글자). */
function tree(dir) {
  const out = {};
  const walk = (d) => {
    for (const name of fs.readdirSync(d)) {
      const full = path.join(d, name);
      if (fs.statSync(full).isDirectory()) walk(full);
      else out[path.relative(dir, full).split(path.sep).join('/')] = fs.readFileSync(full, 'utf8');
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out;
}

/** 세대 하나의 항목을 모두 풀어 { '<kind>/<id>'|kind: 글자 }. */
function decryptGen(env, n) {
  const g = env.openGen(n);
  const v = g.verifyAll();
  const out = {};
  for (const it of v.items) {
    const r = g.read(it.kind, it.id ?? undefined);
    out[it.id ? `${it.kind}/${it.id}` : it.kind] = r.state === 'ok' ? r.text : `<${r.state}:${r.reason ?? ''}>`;
  }
  return out;
}

/**
 * 시험의 "다시 시작"은 앞선 프로세스가 끝나고 충분히 지난 뒤라고 본다: 만들다 끊긴 빈 잠금·넘겨받기 표식의 파일 시각을 1분 앞당긴다
 * (그렇지 않으면 실제 시간 30초 동안 store_busy — 그 동작은 잠금 시험이 따로 본다).
 */
function ageLeftoverLocks(dataDir) {
  if (!fs.existsSync(dataDir)) return;
  const past = new Date(Date.now() - 60_000);
  for (const name of fs.readdirSync(dataDir)) {
    if (name === 'store.lock' || name.startsWith('store.lock.reclaim-')) {
      try { fs.utimesSync(path.join(dataDir, name), past, past); } catch { /* 없으면 그만 */ }
    }
  }
}

/**
 * 전수 실패 주입처럼 긴 동기 반복에서 반복마다 한 번 이벤트 루프에 양보한다 — 시험 작업자와 실행기의 통신이 시간 초과로 끊기지
 * 않게(저장소 코드는 그대로 동기다).
 */
const yieldToWorker = () => new Promise((resolve) => setImmediate(resolve));

module.exports = { makeStoreEnv, writeLegacyFixture, synthPatient, tree, decryptGen, ageLeftoverLocks, yieldToWorker };
