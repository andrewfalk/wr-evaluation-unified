#!/usr/bin/env node
// scripts/check-asar-contents.mjs — 설치본 asar 내용 검사(REFACTORING_ROADMAP Phase 3 E4, P3-15)
//
//   npm run verify:asar            # 공유 패키지·화면 묶음·EMR 헬퍼를 만든 뒤 두 타깃
//   node scripts/check-asar-contents.mjs [--target standalone|intranet] [--out <폴더> [--skip-build]]
//
// 타깃마다 `electron-builder --dir`로 **release/ 밖의 임시 폴더**(타깃별로 따로)에 풀린 앱을 만들고 app.asar를 검사한다.
// 설치 파일(NSIS)·서명된 피드는 만들지 않는다. `npm run check`에는 넣지 않는다(빌드가 1분 넘게 걸린다).
//
// 검사
//  1. 금지: 테스트(__tests__) · C# 소스(.cs) · 빌드 잔재(obj/·bin/) · 옛 타깃 파일(electron/build-target.json) ·
//     EMR 헬퍼 소스 폴더(electron/emr-helper — 실행 파일은 extraResources로 따로) · (인트라넷) 화면 묶음 dist/electron
//  2. 필수: 공유 계약 shared/dist/ai*.cjs · preload 2종 · 메인 진입점 · 아이콘 · (독립형) dist/electron/index.html ·
//     package.json의 buildTarget이 타깃과 같음
//  3. node_modules는 "메인 프로세스 코드에서 실제 require 해석으로 닿는 패키지"만: 메인 코드(electron/**·shared/dist)의
//     require를 따라가 바깥 패키지를 모으고, 그 패키지들의 dependencies를 풀린 asar 안에서 해석해 닫힌 집합을 만든다.
//     닿는데 없는 패키지 = 실패(설치본이 시작하지 못한다), 있는데 닿지 않는 패키지 = 실패(실을 필요가 없다).
//  4. 크기 상한(아래 SIZE_LIMIT_BYTES)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { builtinModules, createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const asar = require('@electron/asar');

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 크기 상한: 40MB와 "P3-15에서 잰 값 + 여유" 가운데 작은 쪽(값은 docs/REFACTORING_ROADMAP.md Phase 3 P3-15 줄과 같게).
// P3-15에서 잰 값: 독립형 13,849,913 B(정리 전 31,571,892) · 인트라넷 6,683,936 B(정리 전 31,571,890) → 약 20% 여유를 둔 MiB 단위.
export const SIZE_LIMIT_BYTES = {
  standalone: 16 * 1024 * 1024,
  intranet: 8 * 1024 * 1024,
};

const args = process.argv.slice(2);
const targetArg = args.includes('--target') ? args[args.indexOf('--target') + 1] : 'both';
const targets = targetArg === 'both' ? ['standalone', 'intranet'] : [targetArg];
const skipBuild = args.includes('--skip-build');
const outArg = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
for (const t of targets) if (!['standalone', 'intranet'].includes(t)) { console.error(`알 수 없는 타깃: ${t}`); process.exit(2); }
if (skipBuild && !outArg) { console.error('--skip-build는 앞서 만든 출력 폴더(--out <폴더>)와 함께 쓴다'); process.exit(2); }

// 출력 폴더: 실행마다 새 임시 폴더(같은 PC의 다른 실행·체크아웃과 섞이지 않게) — --out으로 정하면 그 폴더(지우지 않고 남긴다).
const OUT_ROOT = outArg ? path.resolve(outArg) : fs.mkdtempSync(path.join(os.tmpdir(), 'wr-verify-asar-'));
if (path.resolve(OUT_ROOT).toLowerCase().startsWith(path.join(REPO, 'release').toLowerCase())) throw new Error('출력 폴더가 release/ 안이다');

// 닿지 않지만 남겨 두는 패키지(node_modules 기준 경로) — electron-builder의 제외 패턴(!node_modules/<이름>/**)이 같은 이름의
// 중첩 사본(메인 프로세스가 실제로 쓰는 것)까지 빼 버려서, 최상위 사본만 뺄 수 없는 것.
const ALLOWED_UNREACHABLE = new Map([
  ['universalify', 'electron-updater/node_modules/fs-extra·jsonfile이 쓰는 중첩 사본까지 함께 빠진다(수 KB)'],
]);

const BUILTINS = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`), 'electron']);
const packageName = (spec) => (spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);

/** 메인 코드의 require 문자열(정적)을 따라가 바깥 패키지 이름을 모은다. */
function collectEntryPackages(root, entries) {
  const seen = new Set();
  const packages = new Set();
  const specs = []; // 메인 코드가 실제로 쓰는 require 문자열 — 진입 파일까지 풀리는지 본다
  const stack = [...entries];
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const src = fs.readFileSync(file, 'utf8');
    for (const [, spec] of src.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      if (BUILTINS.has(spec)) continue;
      if (spec.startsWith('.')) {
        let resolved;
        try { resolved = createRequire(file).resolve(spec); } catch { throw new Error(`${path.relative(root, file)}: 풀 수 없는 require ${spec}`); }
        if (!resolved.startsWith(root)) throw new Error(`${path.relative(root, file)}: 앱 밖을 가리키는 require ${spec}`);
        if (/\.(c?js)$/.test(resolved)) stack.push(resolved);
        continue;
      }
      packages.add(packageName(spec));
      specs.push({ spec, from: file });
    }
  }
  return { packages, specs, files: seen };
}

/** 패키지 dependencies를 풀린 앱 안에서 해석해 닫힌 집합(패키지 폴더 경로)을 만든다. */
function packageClosure(root, fromFile, names) {
  const dirs = new Map(); // 폴더 → 이름
  const missing = [];
  const visit = (requesterFile, name, optional) => {
    let pkgJson;
    try {
      pkgJson = createRequire(requesterFile).resolve(`${name}/package.json`);
    } catch {
      if (!optional) missing.push(`${name} (${path.relative(root, requesterFile)}에서)`);
      return;
    }
    if (!pkgJson.startsWith(root)) { if (!optional) missing.push(`${name} (앱 밖에서 찾음)`); return; }
    const dir = path.dirname(pkgJson);
    if (dirs.has(dir)) return;
    dirs.set(dir, name);
    const meta = JSON.parse(fs.readFileSync(pkgJson, 'utf8'));
    for (const dep of Object.keys(meta.dependencies ?? {})) visit(pkgJson, dep, false);
    for (const dep of Object.keys(meta.optionalDependencies ?? {})) visit(pkgJson, dep, true);
  };
  for (const name of names) visit(fromFile, name, false);
  return { dirs, missing };
}

/** 풀린 앱의 node_modules 아래 모든 패키지 폴더(중첩 포함). */
function installedPackages(root) {
  const out = new Map();
  const walk = (nm) => {
    if (!fs.existsSync(nm)) return;
    for (const entry of fs.readdirSync(nm, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const dirs = entry.name.startsWith('@')
        ? fs.readdirSync(path.join(nm, entry.name), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => [path.join(nm, entry.name, d.name), `${entry.name}/${d.name}`])
        : [[path.join(nm, entry.name), entry.name]];
      for (const [dir, name] of dirs) {
        if (!fs.existsSync(path.join(dir, 'package.json'))) continue;
        out.set(dir, name);
        walk(path.join(dir, 'node_modules'));
      }
    }
  };
  walk(path.join(root, 'node_modules'));
  return out;
}

function build(target, outDir) {
  fs.rmSync(outDir, { recursive: true, force: true });
  const cmd = `npx electron-builder --dir --config electron-builder.${target}.yml -c.directories.output="${outDir}"`;
  const r = spawnSync(cmd, { cwd: REPO, shell: true, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`electron-builder 실패(${target}):\n${(r.stdout || '').slice(-2000)}\n${(r.stderr || '').slice(-2000)}`);
}

function check(target) {
  const outDir = path.join(OUT_ROOT, target);
  if (!skipBuild) build(target, outDir);
  const asarFile = path.join(outDir, 'win-unpacked', 'resources', 'app.asar');
  if (!fs.existsSync(asarFile)) throw new Error(`app.asar가 없다: ${asarFile}`);
  const size = fs.statSync(asarFile).size;
  const list = asar.listPackage(asarFile).map((p) => p.replace(/\\/g, '/'));
  const problems = [];

  // 1. 금지
  const forbidden = [
    [/\/__tests__\//, '테스트(__tests__)'],
    [/\.cs$/, 'C# 소스(.cs)'],
    [/\/obj\//, '빌드 잔재(obj/)'],
    [/^\/electron\/.*\/bin\//, '빌드 잔재(bin/)'],
    [/^\/electron\/build-target\.json$/, '옛 타깃 파일(electron/build-target.json)'],
    [/^\/electron\/emr-helper(\/|$)/, 'EMR 헬퍼 소스 폴더'],
    ...(target === 'intranet' ? [[/^\/dist\/electron(\/|$)/, '화면 묶음(인트라넷 셸은 서버 화면을 불러온다)']] : []),
  ];
  for (const [re, label] of forbidden) {
    const hits = list.filter((p) => re.test(p));
    if (hits.length) problems.push(`금지된 내용 — ${label}: ${hits.length}개(예: ${hits[0]})`);
  }

  // 2. 필수 + 3. 패키지 — 풀어서 본다
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `wr-asar-x-${target}-`));
  try {
    asar.extractAll(asarFile, root);
    const required = [
      'electron/main.js', 'electron/preload-intranet.js', 'electron/preload-standalone.js',
      'shared/dist/aiModels.cjs', 'shared/dist/aiAnalysis.cjs', 'shared/dist/aiPrompt.cjs',
      'public/icon.ico', 'package.json',
      ...(target === 'standalone' ? ['dist/electron/index.html'] : []),
    ];
    for (const rel of required) if (!fs.existsSync(path.join(root, rel))) problems.push(`필수 파일 없음: ${rel}`);
    const meta = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    if (meta.buildTarget !== target) problems.push(`package.json buildTarget=${meta.buildTarget} (기대 ${target})`);

    const codeFiles = [];
    const walkCode = (rel) => {
      const abs = path.join(root, rel);
      if (!fs.existsSync(abs)) return;
      for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
        const child = path.join(rel, e.name);
        if (e.isDirectory()) { if (e.name !== '__tests__') walkCode(child); } // 테스트는 금지 목록이 따로 잡는다
        else if (/\.(c?js)$/.test(e.name)) codeFiles.push(path.join(root, child));
      }
    };
    walkCode('electron');
    walkCode('shared/dist');
    const { packages, specs } = collectEntryPackages(root, codeFiles);
    // 메인 코드의 require가 패키지 폴더만이 아니라 진입 파일까지 풀리는지(package.json만 남고 실행 파일이 빠진 경우를 잡는다)
    for (const { spec, from } of specs) {
      let resolved = null;
      try { resolved = createRequire(from).resolve(spec); } catch { /* 아래에서 보고 */ }
      if (!resolved || !resolved.startsWith(root) || !fs.existsSync(resolved)) problems.push(`require('${spec}')가 풀리지 않는다(${path.relative(root, from).replace(/\\/g, '/')})`);
    }
    const { dirs: reachable, missing } = packageClosure(root, path.join(root, 'electron', 'main.js'), packages);
    for (const m of missing) problems.push(`메인 프로세스가 부르는 패키지가 없다: ${m}`);
    const installed = installedPackages(root);
    const extra = [...installed.keys()].filter((dir) => !reachable.has(dir)).map((dir) => path.relative(path.join(root, 'node_modules'), dir).replace(/\\/g, '/'))
      .filter((rel) => !ALLOWED_UNREACHABLE.has(rel));
    if (extra.length) problems.push(`메인 프로세스가 닿지 않는 패키지가 실려 있다(${extra.length}): ${extra.sort().join(', ')}`);

    // 4. 크기
    if (size > SIZE_LIMIT_BYTES[target]) problems.push(`크기 ${size} > 상한 ${SIZE_LIMIT_BYTES[target]}`);
    return {
      target, size, entries: list.length, problems,
      packages: [...new Set(installed.values())].sort(),
      entryPackages: [...packages].sort(),
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

let failed = false;
try {
  for (const target of targets) {
    const r = check(target);
    console.log(`▶ ${target}: app.asar ${(r.size / 1024 / 1024).toFixed(2)} MB (${r.size} B, 상한 ${SIZE_LIMIT_BYTES[target]}) · 항목 ${r.entries}`);
    console.log(`  메인 코드가 직접 부르는 패키지: ${r.entryPackages.join(', ')}`);
    console.log(`  실린 패키지(${r.packages.length}): ${r.packages.join(', ')}`);
    if (r.problems.length) { failed = true; for (const p of r.problems) console.log(`  ✗ ${p}`); } else console.log('  ✓ 통과');
  }
} catch (err) {
  failed = true;
  console.log(`  ✗ ${err?.message ?? err}`);
} finally {
  if (!outArg) fs.rmSync(OUT_ROOT, { recursive: true, force: true }); // 이 실행의 임시 출력 폴더(예외가 나도)
}
process.exit(failed ? 1 : 0);
