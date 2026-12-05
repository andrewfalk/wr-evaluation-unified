#!/usr/bin/env node
// `npm run catalog:snapshot` — packages/analytics-core/catalog.digest.json을 다시 쓴다
// (REFACTORING_ROADMAP Phase 4 K2, P4-01). 지문 계산은 가드 시험과 같은 코드여야 하므로 그 시험을
// 쓰기 방식(WR_CATALOG_SNAPSHOT=1)으로 vitest로 돌린다 — 시간대도 vitest.config.js의 것과 같다.
// 카탈로그를 바꿨으면 먼저 CATALOG_VERSION을 올리고 docs/CATALOG_CHANGELOG.md에 적는다
// (`npm run verify:catalog-version`이 버전을 올리지 않은 다시 쓰기를 막는다).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const result = spawnSync(
  'npx',
  ['vitest', 'run', 'packages/analytics-core/__tests__/catalogVersion.guard.test.ts'],
  {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, WR_CATALOG_SNAPSHOT: '1' },
  },
);
process.exit(result.status ?? 1);
