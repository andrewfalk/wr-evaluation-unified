// 레지스트리 잠금(REFACTORING_ROADMAP Phase 4, P4-04). analyticsRegistry의 조회 함수는 패키지 안에서만 쓴다 —
// 앱(src/) · 서버(server/src) · Electron(electron/) · 웹 서버리스(api/)는 쓰지 않는다(지금 0).
// 레지스트리 상태는 dist의 엔트리마다 따로 묶일 수 있어서(splitting 꺼짐), 바깥에서 조회하면 어느 엔트리의
// 사본을 보느냐에 따라 결과가 달라질 수 있다. 바깥은 catalog · completion 같은 공개 함수를 쓴다.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SCANNED_DIRS = ['src', 'server/src', 'electron', 'api'];
const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'build', 'release', '.venv']);
const SOURCE_FILE = /\.(?:js|jsx|ts|tsx|mjs|cjs)$/;
const LOOKUPS = /\b(getRegisteredVariableKeys|getAnalyticsModule|getAllModuleRegistrations|getExtractorForKey)\b/g;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) out.push(...sourceFiles(path.join(dir, entry.name)));
    } else if (SOURCE_FILE.test(entry.name)) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

describe('analyticsRegistry lookups stay inside @wr/analytics-core', () => {
  it('src/ · server/src · electron/ · api/ do not call the registry lookup functions', () => {
    const hits: string[] = [];
    for (const dir of SCANNED_DIRS) {
      for (const file of sourceFiles(path.join(repoRoot, dir))) {
        const text = readFileSync(file, 'utf8');
        for (const m of text.matchAll(LOOKUPS)) {
          const line = text.slice(0, m.index).split('\n').length;
          hits.push(`${path.relative(repoRoot, file).split(path.sep).join('/')}:${line} ${m[1]}`);
        }
      }
    }
    expect(hits, 'use the public catalog / completion functions instead of the registry lookups').toEqual([]);
  });

  it('the scan covers files in every listed folder', () => {
    for (const dir of SCANNED_DIRS) {
      expect(sourceFiles(path.join(repoRoot, dir)).length, dir).toBeGreaterThan(0);
    }
  });
});
