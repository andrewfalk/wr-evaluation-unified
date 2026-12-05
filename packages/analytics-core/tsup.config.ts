import { defineConfig } from 'tsup';

const entry = {
  index: 'index.ts',
  common: 'common.ts',
  workPeriod: 'workPeriod.ts',
  jobScope: 'jobScope.ts',
  diagnosisMapping: 'diagnosisMapping.ts',
  'modules/knee/index': 'modules/knee/index.ts',
  'modules/shoulder/index': 'modules/shoulder/index.ts',
  'modules/elbow/index': 'modules/elbow/index.ts',
  'modules/wrist/index': 'modules/wrist/index.ts',
  'modules/cervical/index': 'modules/cervical/index.ts',
  // G8 레거시 정합 골든(src/modules/{cervical,elbow,wrist}/utils/__tests__/legacyParity.characterization.test.js)이
  // dist로 해석될 때도(P0-7 W4) import할 수 있게 엔트리로 낸다.
  'modules/cervical/legacyNormalize': 'modules/cervical/legacyNormalize.ts',
  'modules/elbow/legacyNormalize': 'modules/elbow/legacyNormalize.ts',
  'modules/wrist/legacyNormalize': 'modules/wrist/legacyNormalize.ts',
  'modules/spine/index': 'modules/spine/index.ts',
  'modules/job/index': 'modules/job/index.ts',
  'modules/diagnosis/index': 'modules/diagnosis/index.ts',
  'modules/patient/index': 'modules/patient/index.ts',
  'migration/deterministicMigrate': 'migration/deterministicMigrate.ts',
  completion: 'completion.ts',
  catalog: 'catalog.ts',
  grainEntities: 'grainEntities.ts',
};

// 세 설정은 tsup이 동시에 돌린다 — clean을 켜면 서로의 산출물을 지우므로 모두 끄고, dist는 빌드 스크립트
// (scripts/prebuild-analytics-core.mjs)가 먼저 지운다(REFACTORING_ROADMAP Phase 4, P4-05).
//   - ESM: splitting — 엔트리들이 함께 쓰는 코드(레지스트리 상태 포함)를 공통 조각 한 벌로.
//   - CJS: 지금처럼 엔트리마다 한 파일(서버가 쓰는 산출물 — 바이트 불변).
//   - 선언: 두 형식(.d.ts · .d.cts)을 선언만 내는 설정 하나에서.
const common = {
  entry,
  outDir: 'dist',
  outExtension({ format }: { format: string }) {
    return { js: format === 'cjs' ? '.cjs' : '.js' };
  },
  clean: false,
  treeshake: true,
  external: [],
};

export default defineConfig([
  { ...common, format: ['esm'], splitting: true, dts: false },
  { ...common, format: ['cjs'], splitting: false, dts: false },
  { ...common, format: ['esm', 'cjs'], dts: { only: true } },
]);
