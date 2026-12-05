import { defineConfig } from 'tsup';

export default defineConfig({
  // 계약 파일 전부를 엔트리로(REFACTORING_ROADMAP Phase 4, P4-04). 산출물 이름 = 파일 이름
  // (contracts/stats.ts → dist/stats.{js,cjs,d.ts,d.cts}). 시험 폴더(contracts/__tests__)는 한 단계 glob에
  // 들지 않고, 선언 파일 · 시험 파일은 제외 패턴으로 뺀다. dist 스모크(contracts/__tests__/distSmoke.test.ts)가
  // 이 목록 그대로 네 파일이 나오고 로드되는지 본다.
  entry: ['contracts/*.ts', '!contracts/*.d.ts', '!contracts/*.test.ts'],
  format: ['esm', 'cjs'],
  outDir: 'dist',
  outExtension({ format }) {
    return { js: format === 'cjs' ? '.cjs' : '.js' };
  },
  dts: true,
  clean: true,
  splitting: false,
  treeshake: true,
  external: [],
});
