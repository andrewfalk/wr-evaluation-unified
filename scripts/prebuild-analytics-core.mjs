// Pre-build hook for the packages/analytics-core workspace package (@wr/analytics-core).
// Mirrors scripts/prebuild-shared.mjs — builds packages/analytics-core/dist before builds/tests.
// npm workspaces (REFACTORING_ROADMAP P0-7 W3): dependencies come from the root install.

//
// dist를 먼저 지운다: tsup 설정이 형식별 세 개(ESM splitting · CJS · 선언)라 동시에 돌고, 서로의 산출물을
// 지우지 않게 모두 clean을 껐다(REFACTORING_ROADMAP Phase 4, P4-05). 지난 빌드의 조각이 남지 않게 여기서 비운다.
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
rmSync(resolve(repoRoot, 'packages/analytics-core/dist'), { recursive: true, force: true });
const result = spawnSync('npm', ['run', 'build', '--workspace', '@wr/analytics-core'], {
  cwd: repoRoot,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
process.exit(result.status ?? 1);
