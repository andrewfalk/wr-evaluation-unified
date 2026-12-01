// scripts/lib/versionFiles.mjs — 버전이 적힌 자리(REFACTORING_ROADMAP Phase 3 E6, P3-16)
// bump-version.mjs(바꾸기)와 check-version-consistency.mjs(같은지 보기)가 함께 쓴다. 변경 이력 본문은 사람이 쓴다.
//   package.json "version" · package-lock.json 맨 위 "version"과 packages[""].version
//   README.md 3행 `> **Version:** X | …` · README.md `> **vX 기준** —` 줄 · docs/PRD.md `> **Version:** X`(3행)와 `> **Last Updated:** 날짜`(4행)
import fs from 'node:fs';
import path from 'node:path';

// X.Y.Z — 각 자리는 0 또는 0으로 시작하지 않는 수(SemVer·npm 규칙)
export const VERSION_RE = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;

const README_VERSION = /^> \*\*Version:\*\* (\d+\.\d+\.\d+)( \|.*)$/m;
const README_BASIS = /^> \*\*v(\d+\.\d+\.\d+) 기준\*\* —/m;
const PRD_VERSION = /^> \*\*Version:\*\* (\d+\.\d+\.\d+)$/m;
const PRD_UPDATED = /^> \*\*Last Updated:\*\* (\d{4}-\d{2}-\d{2})$/m;

const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');

/** 각 자리의 지금 버전. 자리를 찾지 못하면 null. */
export function readVersions(root) {
  const pkg = JSON.parse(read(root, 'package.json'));
  const lock = JSON.parse(read(root, 'package-lock.json'));
  const readme = read(root, 'README.md');
  const prd = read(root, 'docs/PRD.md');
  return {
    'package.json': pkg.version ?? null,
    'package-lock.json (version)': lock.version ?? null,
    'package-lock.json (packages[""])': lock.packages?.['']?.version ?? null,
    'README.md (Version)': readme.match(README_VERSION)?.[1] ?? null,
    'README.md (vX 기준)': readme.match(README_BASIS)?.[1] ?? null,
    'docs/PRD.md (Version)': prd.match(PRD_VERSION)?.[1] ?? null,
  };
}

/** 같지 않은 자리 목록(빈 배열이면 모두 같다). 기준은 package.json. */
export function findMismatches(root) {
  const versions = readVersions(root);
  const expected = versions['package.json'];
  return Object.entries(versions)
    .filter(([, v]) => v === null || v !== expected)
    .map(([place, v]) => ({ place, found: v, expected }));
}

// 문자열의 해당 자리만 바꾼다(나머지 글자·줄끝 그대로).
function replaceOnce(text, re, replacer, label) {
  if (!re.test(text)) throw new Error(`${label}: 버전 자리를 찾지 못했다`);
  return text.replace(re, replacer);
}

/**
 * package.json·lock·README·PRD의 버전을 바꾼다. PRD의 Last Updated는 date로.
 * 네 파일의 새 내용을 모두 메모리에서 만든 뒤에만 쓴다 — 자리 하나라도 찾지 못하면 아무 파일도 바꾸지 않는다.
 */
export function writeVersion(root, version, date) {
  if (!VERSION_RE.test(version)) throw new Error(`버전 형식이 아니다: ${version}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`날짜 형식이 아니다: ${date}`);

  // package.json: 맨 위 "version" 한 줄만
  const pkg = replaceOnce(read(root, 'package.json'), /^( {2}"version": ")[^"]*(",?)$/m, (_m, a, b) => `${a}${version}${b}`, 'package.json');
  // package-lock.json: 맨 위 "version"(2칸)과 packages[""]의 "version"(6칸) — npm이 쓰는 모양
  let lock = read(root, 'package-lock.json');
  lock = replaceOnce(lock, /^( {2}"version": ")[^"]*(",?)$/m, (_m, a, b) => `${a}${version}${b}`, 'package-lock.json(version)');
  lock = replaceOnce(lock, /( {4}"": \{\r?\n(?: {6}.*\r?\n)*? {6}"version": ")[^"]*(")/, (_m, a, b) => `${a}${version}${b}`, 'package-lock.json(packages[""])');

  let readme = read(root, 'README.md');
  readme = replaceOnce(readme, README_VERSION, (_m, _v, rest) => `> **Version:** ${version}${rest}`, 'README.md(Version)');
  readme = replaceOnce(readme, README_BASIS, () => `> **v${version} 기준** —`, 'README.md(vX 기준)');

  let prd = read(root, 'docs/PRD.md');
  prd = replaceOnce(prd, PRD_VERSION, () => `> **Version:** ${version}`, 'docs/PRD.md(Version)');
  prd = replaceOnce(prd, PRD_UPDATED, () => `> **Last Updated:** ${date}`, 'docs/PRD.md(Last Updated)');

  const write = (rel, text) => fs.writeFileSync(path.join(root, rel), text, 'utf8');
  write('package.json', pkg);
  write('package-lock.json', lock);
  write('README.md', readme);
  write('docs/PRD.md', prd);
}

/** docs/UPDATE_<버전>.md 스텁(없을 때만). 만들었으면 경로, 이미 있으면 null. */
export function writeUpdateStub(root, version, previous) {
  const rel = `docs/UPDATE_${version}.md`;
  const file = path.join(root, rel);
  if (fs.existsSync(file)) return null;
  fs.writeFileSync(file, [
    `# v${previous} → v${version} 업데이트 절차`,
    '',
    `이미 v${previous}가 운영 중인 인트라넷 서버(와 설치본)를 v${version}으로 올리는 절차. 형식은 앞 버전 안내서를 따른다.`,
    '',
    '> 이 문서는 `scripts/bump-version.mjs`가 만든 스텁이다 — 아래 절을 채운 뒤 릴리스한다.',
    '',
    '## 무엇이 바뀌나',
    '',
    '## 배포 전 점검',
    '',
    '## 업데이트',
    '',
    '## 되돌리기',
    '',
    '## 사전 검증한 것 / 확인하지 못한 것',
    '',
  ].join('\n'), 'utf8');
  return rel;
}
