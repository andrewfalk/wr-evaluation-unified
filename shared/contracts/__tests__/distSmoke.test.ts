// dist 스모크 — @wr/contracts(REFACTORING_ROADMAP Phase 4, P4-04). tsup 엔트리 목록(shared/tsup.config.ts의
// glob) 그대로, 엔트리마다 dist/<이름>.js(import) · .cjs(require) · .d.ts · .d.cts가 있고 두 형식이 로드되며
// 내보내는 이름이 같은지 본다. 패키지 exports의 "./*"가 이 네 파일을 가리키므로, 엔트리에서 빠진 계약
// 파일은 소비처에서 import할 수 없다. 엔트리 목록 기준으로만 본다(그 밖의 dist 파일은 따지지 않는다).
//
// dist는 루트 `npm test`의 pretest(scripts/prebuild-shared.mjs)가 먼저 만든다.
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { existsSync, globSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import tsupConfig from '../../tsup.config';

const sharedRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const distDir = path.join(sharedRoot, 'dist');

// tsup의 glob 엔트리를 같은 규칙으로 푼다: 양의 패턴에 맞고 '!' 패턴에 맞지 않는 파일. 산출물 이름은 엔트리들의
// 공통 폴더(contracts/)에서의 상대 경로에서 확장자를 뗀 것이다.
function entryNames(): string[] {
  const config = tsupConfig as { entry?: unknown };
  const patterns = config.entry;
  if (!Array.isArray(patterns)) throw new Error('shared/tsup.config.ts entry is expected to be a glob list');
  const include = patterns.filter((p: string) => !p.startsWith('!'));
  const exclude = patterns.filter((p: string) => p.startsWith('!')).map((p: string) => p.slice(1));
  const files = globSync(include, { cwd: sharedRoot })
    .map((f) => f.split(path.sep).join('/'))
    .filter((f) => !exclude.some((x: string) => path.posix.matchesGlob(f, x)));
  return files.map((f) => path.posix.relative('contracts', f).replace(/\.ts$/, '')).sort();
}

const ENTRIES = entryNames();
const require = createRequire(import.meta.url);

describe('@wr/contracts dist smoke — every tsup entry', () => {
  it('keeps the twelve entry names that existed before the glob (paths unchanged)', () => {
    const before = ['index', 'workspace', 'autosave', 'auth', 'config', 'patient', 'patientDates', 'preset', 'stats', 'aiModels', 'aiAnalysis', 'aiPrompt'];
    expect(ENTRIES).toEqual(expect.arrayContaining(before));
    expect(ENTRIES.every((name) => !name.includes('/') && !name.endsWith('.test') && !name.endsWith('.d'))).toBe(true);
  });

  it.each(ENTRIES)('%s: .js · .cjs · .d.ts · .d.cts exist, both formats load with the same exports', async (name) => {
    for (const ext of ['.js', '.cjs', '.d.ts', '.d.cts']) {
      const file = path.join(distDir, `${name}${ext}`);
      expect(existsSync(file), `${file} is missing — run \`node scripts/prebuild-shared.mjs\``).toBe(true);
    }
    const esm = await import(pathToFileURL(path.join(distDir, `${name}.js`)).href);
    const cjsPath = path.join(distDir, `${name}.cjs`);
    delete require.cache[require.resolve(cjsPath)];
    const cjs = require(cjsPath) as Record<string, unknown>;
    const esmKeys = Object.keys(esm).filter((k) => k !== 'default').sort();
    expect(esmKeys.length).toBeGreaterThan(0);
    expect(Object.keys(cjs).sort()).toEqual(esmKeys);
  });
});
