#!/usr/bin/env node
// scripts/check-version-consistency.mjs — 버전 자리가 모두 같은지(REFACTORING_ROADMAP Phase 3 E6, P3-16; `npm run check` 단계)
//
//   node scripts/check-version-consistency.mjs [--root <폴더>]
//
// package.json · package-lock.json(2곳) · README.md(Version · `vX 기준`) · docs/PRD.md(Version). 바꾸려면 scripts/bump-version.mjs.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findMismatches, readVersions } from './lib/versionFiles.mjs';

const at = process.argv.indexOf('--root');
const root = path.resolve(at >= 0 ? process.argv[at + 1] : path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));

const mismatches = findMismatches(root);
if (mismatches.length) {
  console.error('버전 자리가 서로 다르다:');
  for (const m of mismatches) console.error(`  ${m.place}: ${m.found ?? '(찾지 못함)'} ≠ package.json ${m.expected}`);
  console.error('scripts/bump-version.mjs로 맞춘다.');
  process.exit(1);
}
console.log(`version consistency: ${readVersions(root)['package.json']} (${Object.keys(readVersions(root)).length}곳)`);
