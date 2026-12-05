#!/usr/bin/env node
// CATALOG_VERSION 범프 누락 검사(REFACTORING_ROADMAP Phase 4 K2, P4-01). Run by `npm run check`.
//
//   node scripts/check-catalog-version.mjs [--base <ref>]     (default: origin/main)
//
// packages/analytics-core/catalog.digest.json(작업 폴더)을 <ref>와의 merge-base에 있는 같은 파일과
// 견준다. 가드 시험(catalogVersion.guard.test.ts)은 "지금 계산한 지문 = 파일"만 보므로, 카탈로그를 바꾸고
// 버전은 그대로 둔 채 파일만 다시 만들면(또는 손으로 고치면) 그 시험은 통과한다 — 그 경우를 여기서 막는다.
//   - 메타데이터 지문이 달라졌거나, 기준에도 있던 환자의 추출 지문이 하나라도 달라졌는데
//     catalogVersion의 앞 번호(vNN)가 기준보다 커지지 않았으면 실패.
//   - 기준에 있던 환자가 빠지면 실패(입력 픽스처 src/core/fixtures/goldenPatients.json은 사례를 더하기만 한다).
//   - 기준에 없던 환자가 더해진 것만으로는 범프 없이 통과.
//   - 앞 번호가 줄어들면 실패.
//   - 기준 커밋에 지문 파일이 없으면 통과(파일을 처음 넣는 커밋).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIGEST_PATH = 'packages/analytics-core/catalog.digest.json';

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function parseArgs(argv) {
  let base = 'origin/main';
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--base' && argv[i + 1]) {
      base = argv[i + 1];
      i += 1;
    } else {
      throw new Error(`unknown argument: ${argv[i]}`);
    }
  }
  return { base };
}

function versionNumber(version) {
  const m = /^v(\d+)(?:-|$)/.exec(String(version));
  return m ? Number(m[1]) : null;
}

function readBaseFile(mergeBase) {
  try {
    return git(['show', `${mergeBase}:${DIGEST_PATH}`]);
  } catch {
    return null;
  }
}

/**
 * 기준(previous)과 지금(current) 지문 파일을 견준다. problems가 비어 있어야 통과.
 * @returns {{ problems: string[], changes: string[], added: string[] }}
 */
export function compareCatalogDigests(previous, current) {
  const problems = [];
  const curNo = versionNumber(current.catalogVersion);
  const prevNo = versionNumber(previous.catalogVersion);
  if (curNo === null) problems.push(`catalogVersion "${current.catalogVersion}" does not start with vNN-`);
  if (prevNo !== null && curNo !== null && curNo < prevNo) {
    problems.push(`catalogVersion went down: ${previous.catalogVersion} → ${current.catalogVersion}`);
  }

  const changes = [];
  if (current.metadataDigest !== previous.metadataDigest) changes.push('metadata digest changed');
  const prevPatients = previous.extractionByPatient ?? {};
  const curPatients = current.extractionByPatient ?? {};
  for (const id of Object.keys(prevPatients)) {
    if (!Object.hasOwn(curPatients, id)) {
      problems.push(`patient ${id} was removed from the extraction table (golden inputs only grow)`);
    } else if (curPatients[id] !== prevPatients[id]) {
      changes.push(`extraction digest changed for patient ${id}`);
    }
  }
  const added = Object.keys(curPatients).filter((id) => !Object.hasOwn(prevPatients, id));

  const bumped = curNo !== null && prevNo !== null && curNo > prevNo;
  if (changes.length > 0 && !bumped) {
    problems.push(
      `the catalog changed but CATALOG_VERSION was not bumped (${previous.catalogVersion} → ${current.catalogVersion}):`,
      ...changes.map((c) => `  - ${c}`),
    );
  }
  return { problems, changes, added };
}

function main() {
  const { base } = parseArgs(process.argv.slice(2));
  const currentPath = path.join(root, DIGEST_PATH);
  if (!existsSync(currentPath)) {
    console.error(`check-catalog-version: ${DIGEST_PATH} is missing — run \`npm run catalog:snapshot\`.`);
    return 1;
  }
  try {
    git(['rev-parse', '--verify', '--quiet', `${base}^{commit}`]);
  } catch {
    console.error(`check-catalog-version: base "${base}" not found — run \`git fetch origin main\` or pass --base <ref>.`);
    return 1;
  }
  const mergeBase = git(['merge-base', base, 'HEAD']);
  const baseText = readBaseFile(mergeBase);
  if (baseText === null) {
    console.log(`check-catalog-version: OK (${base} has no ${DIGEST_PATH} yet — nothing to compare).`);
    return 0;
  }
  const current = JSON.parse(readFileSync(currentPath, 'utf8'));
  const previous = JSON.parse(baseText);
  const { problems, changes, added } = compareCatalogDigests(previous, current);

  if (problems.length > 0) {
    console.error(`check-catalog-version: FAILED (base ${base} @ ${mergeBase.slice(0, 7)})`);
    for (const p of problems) console.error(`  ${p}`);
    console.error('Bump CATALOG_VERSION (packages/analytics-core/catalog.ts), note it in docs/CATALOG_CHANGELOG.md,');
    console.error('then run `npm run catalog:snapshot`.');
    return 1;
  }
  const summary = changes.length > 0 ? `${changes.length} change(s) with a version bump` : 'no catalog change';
  console.log(`check-catalog-version: OK (${summary}; ${added.length} new patient(s); base ${base} @ ${mergeBase.slice(0, 7)}).`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
