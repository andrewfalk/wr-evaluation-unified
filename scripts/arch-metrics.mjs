#!/usr/bin/env node
/**
 * scripts/arch-metrics.mjs — client structure ratchet (REFACTORING_ROADMAP Phase 2 P2-01).
 *
 * Counts the structural debts Phase 2 removes, so they can only go down. The baseline lives in
 * scripts/arch-baseline.json; src/__tests__/architecture.ratchet.test.js (part of `npm test`, so
 * of `npm run check`) fails when a count goes UP, and also when it goes DOWN without the baseline
 * being lowered — a PR that removes debt locks the gain in by lowering the number
 * (`node scripts/arch-metrics.mjs --lower`). stylelint is not used (user decision); this replaces
 * the roadmap's "forbid with stylelint" items together with verify-css-rules (P2-89).
 *
 * Product code = src/**\/*.{js,jsx,ts,tsx} minus tests (`__tests__/`, `*.test.*`), the test
 * helpers in src/testing/, and declaration files (*.d.ts). Fixtures under src/core/fixtures are
 * counted (createTestPatients.js is reached from the app's "테스트" button). Comments are ignored
 * (stripped with the same parsers verify-browser-compat uses).
 *
 * Metrics:
 *   windowElectronLines / windowElectronFiles — `window.electron` outside the bridge adapter
 *       (src/platform/bridge.ts, P2-10). Target 0 at P2-15.
 *   coreToModulesImports — import/export-from/import() lines in src/core/** whose specifier
 *       resolves into src/modules/. Target 0 at P2-63 (C7-a: the report/EMR narrative moves into the modules).
 *   rawFetch — `fetch(` calls outside the request layer (src/core/services/httpClient.js,
 *       src/core/api/**). Target 0 at P2-17.
 *   webStorageFiles — product files touching localStorage/sessionStorage outside the storage
 *       registry (src/core/storage/**). Allowed list fixed at P2-18.
 *   cssRawHex — #rgb…#rrggbbaa literals in src/**\/*.css declarations other than custom-property definitions
 *       (`--x: #fff` defines a token and is not counted; `color: #fff` and `var(--x, #fff)` fallbacks are).
 *       Since C10 P2-89a (was: every hex outside src/styles/tokens.css). Target 0 at P2-92e.
 *   cssThemeScopedRules — CSS rules whose selector contains `[data-theme` and that set anything other than
 *       custom properties (a dark-only descendant override instead of a token override). Target 0 at P2-92e.
 *   cssUndefinedVars — distinct custom-property names read with `var(--x…)` in CSS or product code that
 *       no CSS declaration defines and no product code sets inline (`'--x': …` / `setProperty('--x'`).
 *       Cross-file (second pass); byFile lists, per file, how many of those names it reads. Target 0 at P2-93a.
 *   cssVarFallbacks — `var(--x, …)` with a fallback in CSS files, except for variables product code sets
 *       inline (those fallbacks are the value before JS runs). Target 0 at P2-92b.
 *   inlineStyleHex — hex colour literals inside JSX `style={{…}}` in product code (P2-92~93).
 *   intranetModeComparisons — `mode`/`integrationMode` compared with 'intranet' outside src/platform/
 *       (use isIntranetContext·hasIntranetSession·isRefreshEligible from src/platform/dataMode.ts). 0 since P2-11.
 *   untaggedSetPatients — `setPatients(` calls whose argument is not a tagged transition (`patientTx.…`),
 *       outside the patient store (src/core/state/). Counted per call, not per line. Target 0 at P2-39
 *       (REFACTORING_ROADMAP Phase 2 C4 gate A: every patient-list write goes through a named transition).
 *       Since P2-40a (gate B) also `dispatch(` / `store.dispatch(` calls whose argument is not `patientTx.…`.
 *   storeGetStateOutsideSync — `getState(` calls in product code outside src/core/state/ and src/core/sync/ (P2-40a).
 *       Hook bodies and event handlers must not read the patient store's "ahead" state — only the sync engine does
 *       (transitions use their prev/derive arguments). Target 0.
 *   appShellLines — lines of the App shell file (src/App.jsx, from P2-46a src/app/App.tsx — scripts/app-hook-order.mjs
 *       APP_SHELL_CANDIDATES). Phase 2 C3-C (P2-44a): 735 at the start, ≤200 at P2-46a.
 *   coreToAppImports — import/export-from/import() lines in src/core/** whose specifier resolves into src/app/ (P2-44a).
 *       src/core already imports src/app/useWorkspaceLifetime — the count must not grow.
 *
 * Also exported: appFileLines() — line count of every product file under src/app/ (the ratchet test asserts ≤400, P2-44a).
 *
 * Usage:
 *   node scripts/arch-metrics.mjs           # print current counts vs baseline
 *   node scripts/arch-metrics.mjs --lower   # lower baseline entries that went down (never raises)
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripComments } from './verify-browser-compat.mjs';
import { appShellPath } from './app-hook-order.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BASELINE_PATH = path.join(ROOT, 'scripts', 'arch-baseline.json');
const SRC = path.join(ROOT, 'src');
const CODE_EXT = new Set(['.js', '.jsx', '.ts', '.tsx']);

const BRIDGE_FILES = new Set(['src/platform/bridge.ts']);
const REQUEST_LAYER = (rel) => rel === 'src/core/services/httpClient.js' || rel.startsWith('src/core/api/');
const STORAGE_LAYER = (rel) => rel.startsWith('src/core/storage/');
const PLATFORM_LAYER = (rel) => rel.startsWith('src/platform/');
const PATIENT_STORE_LAYER = (rel) => rel.startsWith('src/core/state/');
// A `setPatients(` call (not `x.setPatients(` / `resetPatients(` / a `function setPatients(` declaration — #314 Codex advisory)
// whose first argument is not `patientTx.…`.
const UNTAGGED_SET_PATIENTS = /(?<![.\w$])(?<!\bfunction\s+)setPatients\s*\((?!\s*patientTx\s*\.)/g; // whitespace inside the lookahead — no backtracking past it
// `dispatch(` — bare or a member call (`store.dispatch(`), not `function dispatch(`, not `onDispatch(`/`dispatchEvent(` (P2-40a).
const UNTAGGED_DISPATCH = /(?<![\w$])(?<!\bfunction\s+)dispatch\s*\((?!\s*patientTx\s*\.)/g;
// `getState(` — bare or a member call (`store.getState(`), not `function getState(` (P2-40a).
const STORE_GET_STATE = /(?<![\w$])(?<!\bfunction\s+)getState\s*\(/g;
// The sync engine (src/core/sync/patientSyncEngine.ts, P2-41d) is the only reader of the store outside the store layer.
const PATIENT_SYNC_LAYER = (rel) => rel.startsWith('src/core/sync/');
const INTRANET_COMPARISON = /(?:\b(?:mode|integrationMode)\s*[!=]==?\s*['"`]intranet['"`])|(?:['"`]intranet['"`]\s*[!=]==?\s*[\w$.?\s]*?\b(?:mode|integrationMode)\b)/g;

const toRel = (full) => path.relative(ROOT, full).replace(/\\/g, '/');

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules') continue;
      out.push(...walk(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

export function isProductCode(rel) {
  const ext = path.extname(rel);
  if (!CODE_EXT.has(ext)) return false;
  if (rel.endsWith('.d.ts')) return false;
  if (/(^|\/)__tests__\//.test(rel)) return false;
  if (/\.test\.[jt]sx?$/.test(rel)) return false;
  if (rel.startsWith('src/testing/')) return false;
  return true;
}

const HEX = /#[0-9a-fA-F]{3,8}\b/g;

/** Lines (1-based) of `code` that match `re` (global regex). */
function matchingLines(code, re) {
  const lines = new Set();
  const lineStarts = [0];
  for (let i = 0; i < code.length; i += 1) if (code[i] === '\n') lineStarts.push(i + 1);
  for (const m of code.matchAll(re)) {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= m.index) lo = mid; else hi = mid - 1;
    }
    lines.add(lo + 1);
  }
  return lines;
}

/** Module specifiers on each line: static import/export-from, side-effect import, dynamic import(). */
// A template literal counts when it has no `${…}` (a static path — Codex review of #285).
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"`])([^'"`\n$]+)\1/g;

function coreImportLinesInto(rel, code, targetDir) {
  if (!rel.startsWith('src/core/')) return 0;
  const lines = new Set();
  const lineStarts = [0];
  for (let i = 0; i < code.length; i += 1) if (code[i] === '\n') lineStarts.push(i + 1);
  for (const m of code.matchAll(SPECIFIER)) {
    const spec = m[2];
    if (!spec.startsWith('.')) continue;
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
    if (target === targetDir || target.startsWith(`${targetDir}/`)) {
      let line = 0;
      while (line + 1 < lineStarts.length && lineStarts[line + 1] <= m.index) line += 1;
      lines.add(line);
    }
  }
  return lines.size;
}

export function coreToModulesLines(rel, code) {
  return coreImportLinesInto(rel, code, 'src/modules');
}

/** src/core/** → src/app/ import lines (P2-44a). */
export function coreToAppLines(rel, code) {
  return coreImportLinesInto(rel, code, 'src/app');
}

/** Line count as `wc -l` would show it for a file ending in a newline. */
export function countLines(content) {
  if (content === '') return 0;
  const n = content.split('\n').length;
  return content.endsWith('\n') ? n - 1 : n;
}

export function inlineStyleHexCount(code) {
  let count = 0;
  // Any whitespace JSX allows: `style={{`, `style = { {` (Codex review of #285).
  const re = /\bstyle\s*=\s*\{\s*\{/g;
  let m;
  while ((m = re.exec(code))) {
    let depth = 2;
    let i = m.index + m[0].length;
    while (i < code.length && depth > 0) {
      if (code[i] === '{') depth += 1;
      else if (code[i] === '}') depth -= 1;
      i += 1;
    }
    count += (code.slice(m.index, i).match(HEX) || []).length;
  }
  return count;
}

/**
 * Declarations of a CSS file (comments already blanked): [{ prop, value, selector, block, offset }] where selector is the
 * prelude of the innermost enclosing block (`.a, .b`, `0%`, `@font-face`, …; whitespace collapsed) and block numbers that
 * block in source order (two rules with the same selector are two blocks); offset is the property's index in code. Declarations directly
 * inside a grouping at-rule (`@media … { --x: 1 }` is not valid CSS anyway) are skipped. `;`/`{`/`}` inside
 * parentheses or strings do not split (`url(data:…;base64,…)`, `content: ";"`).
 */
// At-rules whose block holds rules, not declarations. Other at-rules (@font-face, @page, @font-palette-values …)
// hold declarations and are read like rules (#507 Codex advisory).
const GROUPING_AT_RULE = /^@(?:-webkit-)?(?:media|supports|container|layer|document|scope|starting-style|keyframes)\b/i;

export function cssDeclarations(code) {
  const out = [];
  const stack = [];
  let blocks = 0;
  let start = 0;
  let paren = 0;
  let quote = null;
  const flush = (end) => {
    const owner = stack[stack.length - 1];
    if (!owner || GROUPING_AT_RULE.test(owner.selector)) return;
    const m = /^\s*(-{0,2}[A-Za-z_][\w-]*)\s*:([\s\S]*)$/.exec(code.slice(start, end));
    if (m) out.push({ prop: m[1], value: m[2].trim(), selector: owner.selector, block: owner.block, offset: start + m[0].indexOf(m[1]) });
  };
  for (let i = 0; i < code.length; i += 1) {
    const c = code[i];
    if (quote) {
      if (c === '\\') i += 1;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(') paren += 1;
    else if (c === ')') paren = Math.max(0, paren - 1);
    else if (paren > 0) continue;
    else if (c === '{') { stack.push({ selector: code.slice(start, i).trim().replace(/\s+/g, ' '), block: blocks }); blocks += 1; start = i + 1; }
    else if (c === '}') { flush(i); stack.pop(); start = i + 1; }
    else if (c === ';') { flush(i); start = i + 1; }
  }
  return out;
}

const VAR_USE = /var\(\s*(--[A-Za-z_][\w-]*)\s*(,)?/g;
const JS_VAR_DEF = /(?:['"`](--[A-Za-z_][\w-]*)['"`]\s*:|setProperty\s*\(\s*['"`](--[A-Za-z_][\w-]*)['"`])/g;

/**
 * Custom properties a file defines and reads (input of the cross-file metrics cssUndefinedVars / cssVarFallbacks).
 * CSS: defs = `--x:` declarations, uses = `var(--x`, fallbacks = name → number of `var(--x, …)`.
 * Product code: defs = inline `'--x': …` / `setProperty('--x'`, uses = `var(--x` in strings.
 */
export function cssVarInfo(rel, content) {
  const ext = path.extname(rel);
  const info = { defs: new Set(), uses: new Set(), fallbacks: new Map(), inlineDefs: new Set() };
  if (ext !== '.css' && !isProductCode(rel)) return info;
  const code = stripComments(content, ext);
  for (const m of code.matchAll(VAR_USE)) {
    info.uses.add(m[1]);
    if (ext === '.css' && m[2]) info.fallbacks.set(m[1], (info.fallbacks.get(m[1]) || 0) + 1);
  }
  if (ext === '.css') {
    for (const d of cssDeclarations(code)) if (d.prop.startsWith('--')) info.defs.add(d.prop);
  } else {
    for (const m of code.matchAll(JS_VAR_DEF)) info.inlineDefs.add(m[1] || m[2]);
  }
  return info;
}

/** Per-file contributions. Exported for the ratchet test's failure messages. */
export function scanFile(rel, content) {
  const ext = path.extname(rel);
  const result = {};
  if (ext === '.css') {
    let hex = 0;
    const themeRules = new Set();
    for (const d of cssDeclarations(stripComments(content, '.css'))) {
      if (d.prop.startsWith('--')) continue;
      hex += (d.value.match(HEX) || []).length;
      if (d.selector.includes('[data-theme')) themeRules.add(d.block);
    }
    if (hex) result.cssRawHex = hex;
    if (themeRules.size) result.cssThemeScopedRules = themeRules.size;
    return result;
  }
  if (!isProductCode(rel)) return result;
  const code = stripComments(content, ext);
  if (!BRIDGE_FILES.has(rel)) {
    const lines = matchingLines(code, /\bwindow\s*\.\s*electron\b/g).size;
    if (lines) { result.windowElectronLines = lines; result.windowElectronFiles = 1; }
  }
  const imports = coreToModulesLines(rel, code);
  if (imports) result.coreToModulesImports = imports;
  const appImports = coreToAppLines(rel, code);
  if (appImports) result.coreToAppImports = appImports;
  if (!REQUEST_LAYER(rel)) {
    const fetches = matchingLines(code, /(?<![.\w$])fetch\s*\(/g).size;
    if (fetches) result.rawFetch = fetches;
  }
  if (!STORAGE_LAYER(rel) && /\b(?:localStorage|sessionStorage)\b/.test(code)) result.webStorageFiles = 1;
  const inlineHex = inlineStyleHexCount(code);
  if (inlineHex) result.inlineStyleHex = inlineHex;
  if (!PLATFORM_LAYER(rel)) {
    const comparisons = matchingLines(code, INTRANET_COMPARISON).size;
    if (comparisons) result.intranetModeComparisons = comparisons;
  }
  if (!PATIENT_STORE_LAYER(rel)) {
    const untagged = (code.match(UNTAGGED_SET_PATIENTS) || []).length + (code.match(UNTAGGED_DISPATCH) || []).length;
    if (untagged) result.untaggedSetPatients = untagged;
  }
  if (!PATIENT_STORE_LAYER(rel) && !PATIENT_SYNC_LAYER(rel)) {
    const reads = (code.match(STORE_GET_STATE) || []).length;
    if (reads) result.storeGetStateOutsideSync = reads;
  }
  return result;
}

/**
 * cssUndefinedVars / cssVarFallbacks from every file's cssVarInfo (Map rel → info).
 * Returns { undefinedVars: { names, byFile: rel → how many of those names the file reads }, fallbacks: rel → count }.
 */
export function crossFileVarMetrics(varInfo) {
  const defined = new Set();
  const inline = new Set();
  for (const info of varInfo.values()) {
    for (const name of info.defs) defined.add(name);
    for (const name of info.inlineDefs) { defined.add(name); inline.add(name); }
  }
  const names = new Set();
  const undefinedByFile = {};
  const fallbacks = {};
  for (const [rel, info] of varInfo) {
    const missing = [...info.uses].filter((name) => !defined.has(name));
    missing.forEach((name) => names.add(name));
    if (missing.length) undefinedByFile[rel] = missing.length;
    let n = 0;
    for (const [name, count] of info.fallbacks) if (!inline.has(name)) n += count;
    if (n) fallbacks[rel] = n;
  }
  return { undefinedVars: { names: [...names].sort(), byFile: undefinedByFile }, fallbacks };
}

export const METRICS = [
  'windowElectronLines',
  'windowElectronFiles',
  'coreToModulesImports',
  'rawFetch',
  'webStorageFiles',
  'cssRawHex',
  'cssThemeScopedRules',
  'cssUndefinedVars',
  'cssVarFallbacks',
  'inlineStyleHex',
  'intranetModeComparisons',
  'untaggedSetPatients',
  'storeGetStateOutsideSync',
  'appShellLines',
  'coreToAppImports',
];

export function computeMetrics() {
  const totals = Object.fromEntries(METRICS.map((k) => [k, 0]));
  const byFile = Object.fromEntries(METRICS.map((k) => [k, {}]));
  const varInfo = new Map();
  for (const full of walk(SRC)) {
    const rel = toRel(full);
    const ext = path.extname(rel);
    if (ext !== '.css' && !CODE_EXT.has(ext)) continue;
    const content = readFileSync(full, 'utf8');
    const contributions = scanFile(rel, content);
    for (const [key, value] of Object.entries(contributions)) {
      totals[key] += value;
      byFile[key][rel] = value;
    }
    varInfo.set(rel, cssVarInfo(rel, content));
  }
  // Second pass — custom properties are defined in one file and read in another.
  const { undefinedVars, fallbacks } = crossFileVarMetrics(varInfo);
  totals.cssUndefinedVars = undefinedVars.names.length;
  byFile.cssUndefinedVars = undefinedVars.byFile;
  totals.cssVarFallbacks = Object.values(fallbacks).reduce((a, b) => a + b, 0);
  byFile.cssVarFallbacks = fallbacks;
  const shell = appShellPath();
  totals.appShellLines = countLines(readFileSync(path.join(ROOT, shell), 'utf8'));
  byFile.appShellLines[shell] = totals.appShellLines;
  return { totals, byFile };
}

/** Product files under src/app/ → line count (P2-44a: each ≤400). */
export function appFileLines() {
  const out = {};
  for (const full of walk(path.join(SRC, 'app'))) {
    const rel = toRel(full);
    if (!isProductCode(rel)) continue;
    out[rel] = countLines(readFileSync(full, 'utf8'));
  }
  return out;
}

export function readBaseline() {
  return JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
}

function main() {
  const { totals } = computeMetrics();
  const baseline = readBaseline();
  const lower = process.argv.includes('--lower');
  let changed = false;
  for (const key of METRICS) {
    const base = baseline.metrics[key];
    const mark = totals[key] > base ? '  ↑ OVER BASELINE' : totals[key] < base ? '  ↓ lower the baseline' : '';
    console.log(`${key.padEnd(22)} ${String(totals[key]).padStart(5)} / baseline ${base}${mark}`);
    if (lower && totals[key] < base) {
      baseline.metrics[key] = totals[key];
      changed = true;
    }
  }
  if (changed) {
    writeFileSync(BASELINE_PATH, `${JSON.stringify(baseline, null, 2)}\n`);
    console.log(`\nLowered ${path.relative(ROOT, BASELINE_PATH)}.`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
