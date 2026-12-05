// 통계 엔진 요청 계약 잠금(REFACTORING_ROADMAP Phase 4, P4-06). `zod/v4`를 쓰는 statsEngineProtocol.ts는 스키마
// 생성기와 시험만 읽는다 — 앱(src/) · 서버(server/src) · Electron(electron/) · 웹 서버리스(api/)의 제품 코드는
// import하지 않는다(시험 파일은 된다). 서버가 실행 중에 읽는 것은 zod 없는 statsEngineConstants.ts뿐이다.
// eslint no-restricted-imports는 설정 블록이 서로를 대체하는 구조라 한 줄로 걸 수 없어 구조 시험으로 둔다.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SCANNED_DIRS = ['src', 'server/src', 'electron', 'api'];
const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'build', 'release', '.venv', '__tests__']);
const SOURCE_FILE = /\.(?:js|jsx|ts|tsx|mjs|cjs)$/;
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
// import · export from · require · import() 의 모듈 이름 문자열에 statsEngineProtocol이 들어 있으면 걸린다(확장자가 붙어도).
const SCHEMA_IMPORT = /['"`][^'"`\n]*statsEngineProtocol(?:\.[cm]?[jt]sx?)?['"`]/g;

function productFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) out.push(...productFiles(path.join(dir, entry.name)));
    } else if (SOURCE_FILE.test(entry.name) && !TEST_FILE.test(entry.name)) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

describe('stats engine request contract stays out of product code', () => {
  it('src/ · server/src · electron/ · api/ product files do not import statsEngineProtocol', () => {
    const hits: string[] = [];
    for (const dir of SCANNED_DIRS) {
      for (const file of productFiles(path.join(repoRoot, dir))) {
        const text = readFileSync(file, 'utf8');
        for (const m of text.matchAll(SCHEMA_IMPORT)) {
          const line = text.slice(0, m.index).split('\n').length;
          hits.push(`${path.relative(repoRoot, file).split(path.sep).join('/')}:${line}`);
        }
      }
    }
    expect(hits, 'product code reads @wr/contracts/statsEngineConstants; the zod/v4 schema is for the generator and tests').toEqual([]);
  });

  it('the pattern catches package, relative and extension-suffixed specifiers', () => {
    const caught = (line: string) => [...line.matchAll(SCHEMA_IMPORT)].length > 0;
    expect(caught("import { X } from '@wr/contracts/statsEngineProtocol';")).toBe(true);
    expect(caught("import { X } from '../shared/contracts/statsEngineProtocol.js';")).toBe(true);
    expect(caught('const m = require("../../shared/contracts/statsEngineProtocol.ts");')).toBe(true);
    expect(caught('await import(`@wr/contracts/statsEngineProtocol.cjs`);')).toBe(true);
    expect(caught("import { Y } from '@wr/contracts/statsEngineConstants';")).toBe(false);
  });

  it('the scan covers files in every listed folder', () => {
    for (const dir of SCANNED_DIRS) {
      expect(productFiles(path.join(repoRoot, dir)).length, dir).toBeGreaterThan(0);
    }
  });

  it('the constants file imports nothing (no zod), and neither file is in the index barrel', () => {
    const constants = readFileSync(path.join(repoRoot, 'shared/contracts/statsEngineConstants.ts'), 'utf8');
    expect(constants).not.toMatch(/^\s*import\b/m);
    expect(constants).not.toMatch(/\bfrom\s+['"]|\brequire\(/);
    const index = readFileSync(path.join(repoRoot, 'shared/contracts/index.ts'), 'utf8');
    expect(index).not.toMatch(/statsEngine(?:Protocol|Constants)/);
  });
});
