#!/usr/bin/env node
/**
 * scripts/verify-css-rules.mjs — 전역 스타일의 구조 규칙(REFACTORING_ROADMAP Phase 2 C10 P2-89a).
 *
 * C10 P2-90a에서 src/index.css를 src/styles/의 조각으로 나눴다. 규칙의 순서가 화면을 정하는 곳이 있으므로
 * (반응형 블록 뒤의 기본 정의, 두 번 정의된 선택자) 조각의 순서는 src/index.css의 @import 목록 하나가 정한다.
 * 이 스크립트는 그 구조가 흐트러지지 않게 막는다(stylelint는 쓰지 않는다 — scripts/arch-metrics.mjs 머리 주석).
 *
 *   1. src/index.css에는 @import(와 주석)만 있다.
 *   2. src/styles/*.css는 src/index.css의 목록에 정확히 한 번씩 있고, 목록은 src/styles/ 바로 아래의 있는 파일만 가리킨다.
 *   3. 그 밖의 CSS 파일(조각, 화면 옆 CSS)에는 @import가 없다 — 순서가 숨은 경로로 바뀌지 않게.
 *   4. 커스텀 속성(--x) 정의는 src/styles/tokens.css에만 둔다. 예외는 스코프 토큰 블록(SCOPED_TOKEN_SELECTORS)뿐이다.
 *
 * 색 리터럴·정의 없는 변수·fallback·다크 후손 규칙의 "수"는 scripts/arch-metrics.mjs의 래칫이 센다.
 *
 * Usage: node scripts/verify-css-rules.mjs   (also run by `npm run check`)
 * Exit codes: 0 = pass, 1 = violation.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripComments } from './verify-browser-compat.mjs';
import { cssDeclarations } from './arch-metrics.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENTRY = 'src/index.css';
export const STYLES_DIR = 'src/styles';
export const TOKENS = 'src/styles/tokens.css';
// 전역 토큰이 아닌 스코프 토큰 블록 — 통계 워크벤치·차트가 .swb-root 아래에서만 쓰는 색(선택자 글자 그대로 비교).
export const SCOPED_TOKEN_SELECTORS = new Set(['.swb-root', '[data-theme="dark"] .swb-root']);

const IMPORT = /@import\s+(?:url\(\s*)?(['"])([^'"]+)\1\s*\)?\s*;/g;

const lineAt = (code, index) => code.slice(0, index).split('\n').length;
// 문자열 내용을 같은 길이의 공백으로 — `content: "@import"`가 지시문으로 보이지 않게(#507 Codex 권고). 줄 번호는 그대로다.
const blankStrings = (code) => code.replace(/(["'])(?:\\[\s\S]|(?!\1)[^\\\n])*\1/g, (m) => ' '.repeat(m.length));

/** 진입 파일(src/index.css)과 src/styles/ 파일 목록을 맞춘다. 반환: 위반 문장 배열. */
export function checkEntry(content, styleFiles) {
  const problems = [];
  const code = stripComments(content, '.css');
  const stray = code.replace(IMPORT, '').trim();
  if (stray) problems.push(`${ENTRY}: @import 밖의 글자가 있다 — 규칙은 ${STYLES_DIR}/의 조각에 둔다 (${stray.split('\n')[0].trim().slice(0, 60)})`);
  const seen = new Map();
  for (const m of code.matchAll(IMPORT)) {
    const spec = m[2];
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(ENTRY), spec));
    if (path.posix.dirname(target) !== STYLES_DIR || !target.endsWith('.css')) {
      problems.push(`${ENTRY}:${lineAt(code, m.index)}: '${spec}'는 ${STYLES_DIR}/ 바로 아래의 .css가 아니다`);
      continue;
    }
    seen.set(target, (seen.get(target) || 0) + 1);
    if (!styleFiles.includes(target)) problems.push(`${ENTRY}:${lineAt(code, m.index)}: '${spec}' 파일이 없다`);
  }
  for (const [target, n] of seen) if (n > 1) problems.push(`${ENTRY}: '${target}'를 ${n}번 불러온다`);
  for (const file of styleFiles) if (!seen.has(file)) problems.push(`${file}: ${ENTRY}의 @import 목록에 없다 — 자리를 정해 목록에 넣는다`);
  return problems;
}

/** 진입 파일이 아닌 CSS 한 파일의 위반(@import · 허용되지 않은 자리의 커스텀 속성 정의). */
export function checkSheet(rel, content) {
  const problems = [];
  const code = stripComments(content, '.css');
  for (const m of blankStrings(code).matchAll(/@import\b/g)) problems.push(`${rel}:${lineAt(code, m.index)}: @import는 ${ENTRY}에만 둔다`);
  if (rel === TOKENS) return problems;
  for (const d of cssDeclarations(code)) {
    if (!d.prop.startsWith('--') || SCOPED_TOKEN_SELECTORS.has(d.selector)) continue;
    problems.push(`${rel}:${lineAt(code, d.offset)}: 커스텀 속성 ${d.prop} 정의는 ${TOKENS}에 둔다 (자리: ${d.selector.slice(0, 60)})`);
  }
  return problems;
}

function collectCss(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules') continue;
      out.push(...collectCss(full));
    } else if (entry.endsWith('.css')) {
      out.push(path.relative(root, full).replace(/\\/g, '/'));
    }
  }
  return out.sort();
}

/** 저장소 전체 검사. 반환: { files, styleFiles, problems }. */
export function verifyCssRules(files, read) {
  const styleFiles = files.filter((f) => path.posix.dirname(f) === STYLES_DIR);
  const problems = [];
  if (!files.includes(ENTRY)) problems.push(`${ENTRY}가 없다`);
  else problems.push(...checkEntry(read(ENTRY), styleFiles));
  if (!styleFiles.includes(TOKENS)) problems.push(`${TOKENS}가 없다`);
  for (const rel of files) if (rel !== ENTRY) problems.push(...checkSheet(rel, read(rel)));
  return { styleFiles, problems };
}

function main() {
  const files = collectCss(path.join(root, 'src'));
  const { styleFiles, problems } = verifyCssRules(files, (rel) => readFileSync(path.join(root, rel), 'utf8'));
  if (problems.length) {
    console.error(`\nverify-css-rules: ${problems.length} problem(s):\n`);
    for (const p of problems) console.error(`  ${p}`);
    console.error(`\n조각 순서는 ${ENTRY}의 @import 목록이 정하고, 전역 색 토큰 정의는 ${TOKENS}에 둔다(REFACTORING_ROADMAP C10).`);
    process.exit(1);
  }
  console.log(`verify-css-rules: ${files.length} CSS files (${styleFiles.length} in ${STYLES_DIR}/) — no violations.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
