// dist 스모크 — @wr/analytics-core. 패키지 자체 시험(packages/analytics-core/__tests__)은 소스를 상대 경로로
// 읽으므로, 실제 배포 산출물(dist)에서 registerAnalyticsModule()의 등록 side effect가 일어나는지와 엔트리마다
// 산출물이 갖춰졌는지는 여기서 dist를 직접 import/require해 본다(소비처 — 앱 · 서버 · 루트 시험 — 는 패키지
// exports를 거쳐 dist로 해석된다).
//   - 엔트리 전부(tsup.config.ts의 entry 목록 기준, REFACTORING_ROADMAP Phase 4 P4-04): dist/<엔트리>.js ·
//     .cjs · .d.ts · .d.cts가 있고, 두 형식이 로드되며 내보내는 이름이 같다.
//   - index: 레지스트리 등록과 ESM · CJS 계산 결과 일치.
//
// 루트 package.json의 "pretest" 훅이 npm test 실행 전에 dist를 빌드한다 — dist가 없으면
// 이 테스트는 "빌드를 먼저 하라"는 명확한 에러로 실패해야 한다(조용히 skip하지 않는다).
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import tsupConfig from '../tsup.config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');

// tsup 설정은 형식별 여러 개(P4-05) — 모든 설정의 엔트리를 합친다(지금은 셋 다 같은 목록).
const CONFIGS = (Array.isArray(tsupConfig) ? tsupConfig : [tsupConfig]) as Array<{ entry: Record<string, string> }>;
const ENTRIES = [...new Set(CONFIGS.flatMap((c) => Object.keys(c.entry)))].sort();

// ESM 산출물(.js, 공통 조각 포함) 전부 — 레지스트리 상태가 한 파일에만 있는지 본다.
function esmFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return esmFiles(full);
    return e.name.endsWith('.js') ? [full] : [];
  });
}

describe('dist smoke — ESM splitting (P4-05)', () => {
  it('the analytics registry state is bundled once in the ESM output (CJS keeps one copy per entry)', () => {
    // registerAnalyticsModule의 중복 등록 오류 문구로 레지스트리 코드가 든 파일을 찾는다.
    const withRegistry = esmFiles(distDir).filter((f) => readFileSync(f, 'utf8').includes('analyticsRegistry: duplicate moduleId'));
    expect(withRegistry.map((f) => path.relative(distDir, f))).toHaveLength(1);
  });
});

describe('dist smoke — every tsup entry', () => {
  it.each(ENTRIES)('%s: .js · .cjs · .d.ts · .d.cts exist, both formats load with the same exports', async (name) => {
    for (const ext of ['.js', '.cjs', '.d.ts', '.d.cts']) {
      const file = path.join(distDir, `${name}${ext}`);
      expect(existsSync(file), `${file}가 없습니다 — node scripts/prebuild-analytics-core.mjs를 먼저 실행하세요`).toBe(true);
    }
    const esm = await import(pathToFileURL(path.join(distDir, `${name}.js`)).href);
    const require = createRequire(import.meta.url);
    const cjsPath = path.join(distDir, `${name}.cjs`);
    delete require.cache[require.resolve(cjsPath)];
    const cjs = require(cjsPath) as Record<string, unknown>;
    const esmKeys = Object.keys(esm).filter((k) => k !== 'default').sort();
    expect(esmKeys.length).toBeGreaterThan(0);
    expect(Object.keys(cjs).sort()).toEqual(esmKeys);
  });
});

describe('dist smoke — 빌드된 산출물에서 registry가 실제로 등록되는지', () => {
  it('dist/index.js (ESM)를 직접 import하면 knee.relatedness.max가 등록돼 있다', async () => {
    expect(
      existsSync(path.join(distDir, 'index.js')),
      `${distDir}/index.js가 없습니다 — "npm --prefix packages/analytics-core run build"(또는 node scripts/prebuild-analytics-core.mjs)를 먼저 실행하세요`,
    ).toBe(true);
    const mod = await import(path.join(distDir, 'index.js'));
    expect(mod.getRegisteredVariableKeys()).toContain('knee.relatedness.max');
    expect(typeof mod.extractKneeRelatednessMax).toBe('function');
    expect(typeof mod.deterministicMigrate).toBe('function');
  });

  it('dist/index.cjs (CJS)를 require해도 동일하게 동작한다', () => {
    const cjsPath = path.join(distDir, 'index.cjs');
    expect(existsSync(cjsPath), `${cjsPath}가 없습니다 — dist 빌드를 먼저 실행하세요`).toBe(true);
    const require = createRequire(import.meta.url);
    delete require.cache[require.resolve(cjsPath)];
    const mod = require(cjsPath);
    expect(mod.getRegisteredVariableKeys()).toContain('knee.relatedness.max');
    expect(typeof mod.extractKneeRelatednessMax).toBe('function');
  });

  it('ESM과 CJS 산출물의 계산 결과가 일치한다(같은 fixture)', async () => {
    const esm = await import(path.join(distDir, 'index.js'));
    const require = createRequire(import.meta.url);
    const cjs = require(path.join(distDir, 'index.cjs'));

    const fixture = {
      data: {
        shared: { birthDate: '1980-01-01', injuryDate: '2020-01-01', jobs: [] },
        modules: {
          knee: {
            jobExtras: [{ sharedJobId: 'a', weight: '3000', squatting: '120' }],
          },
        },
        activeModules: ['knee'],
      },
    };
    const opts = { caseId: 'case-1', createdAtFallbackIso: '2024-01-01T00:00:00.000Z' };
    // 두 산출물 각각 자신의 jobs 배열을 갖도록 fixture를 복제해서 넣는다(shared.jobs가
    // 마이그레이션 중 채워지므로 같은 객체를 재사용하면 안 된다).
    const esmResult = esm.extractKneeRelatednessMax(
      esm.deterministicMigrate(JSON.parse(JSON.stringify(fixture)), opts),
    );
    const cjsResult = cjs.extractKneeRelatednessMax(
      cjs.deterministicMigrate(JSON.parse(JSON.stringify(fixture)), opts),
    );
    expect(esmResult).toEqual(cjsResult);
  });
});
