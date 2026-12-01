#!/usr/bin/env node
// scripts/bump-version.mjs — 릴리스 버전 범프(REFACTORING_ROADMAP Phase 3 E6, P3-16)
//
//   node scripts/bump-version.mjs <버전> [--date YYYY-MM-DD] [--root <폴더>]
//
// package.json · package-lock.json(2곳) · README.md(3행 Version · `vX 기준` 줄) · docs/PRD.md(Version · Last Updated)의 버전을 바꾸고,
// docs/UPDATE_<버전>.md가 없으면 스텁을 만든다. README·PRD의 Status 줄과 "변경 이력" 본문, 안내서 내용은 사람이 쓴다.
// 리팩터링 PR에서는 쓰지 않는다 — 버전 범프는 릴리스 PR에서만(로드맵 공통 규칙).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION_RE, readVersions, writeVersion, writeUpdateStub, findMismatches } from './lib/versionFiles.mjs';

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  if (at < 0) return undefined;
  const value = args[at + 1];
  args.splice(at, 2);
  return value;
};
const root = path.resolve(option('--root') ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const date = option('--date') ?? new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }); // KST 오늘
const [version] = args;

if (!version || !VERSION_RE.test(version)) {
  console.error('사용: node scripts/bump-version.mjs <X.Y.Z> [--date YYYY-MM-DD] [--root <폴더>]');
  process.exit(2);
}

const before = findMismatches(root);
if (before.length) {
  console.error('지금 버전 자리가 서로 다르다 — 먼저 맞춘다(check-version-consistency):');
  for (const m of before) console.error(`  ${m.place}: ${m.found ?? '(찾지 못함)'} ≠ ${m.expected}`);
  process.exit(1);
}
const previous = readVersions(root)['package.json'];
if (previous === version) {
  console.error(`이미 ${version}이다.`);
  process.exit(1);
}

try {
  writeVersion(root, version, date); // 자리를 모두 찾은 뒤에만 쓴다(하나라도 없으면 아무 파일도 바꾸지 않는다)
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
const stub = writeUpdateStub(root, version, previous);
const after = findMismatches(root);
if (after.length) {
  console.error('바꾼 뒤에도 자리가 다르다(스크립트 결함):', after);
  process.exit(1);
}
console.log(`${previous} → ${version} (PRD Last Updated ${date})`);
console.log(stub ? `안내서 스텁: ${stub}` : `안내서 docs/UPDATE_${version}.md는 이미 있다 — 그대로 둔다`);
console.log('남은 일(사람): README·PRD의 Status 줄과 "변경 이력", 안내서 본문.');
