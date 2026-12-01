// G7-기타: 옛 앱 가져오기(REFACTORING_ROADMAP Phase 3 P3-03) — 독립형 셸의 load-legacy-data를 메인 프로세스 그대로
// (scripts/lib/mainHarness.cjs) 실행해, 옛 무릎 프로그램의 LevelDB 조각 픽스처(scripts/lib/levelDbFixture.cjs)에서
// 무엇을 꺼내고 어떤 진단 줄을 남기는지 얼린다. main.js를 나누는 PR에서는 바뀌면 안 된다.
// 갱신은 의도한 변경에서만: `npx vitest run -u electron/__tests__/mainLegacyImport.characterization.test.js` + PR에 diff와 이유.
// 픽스처는 지어낸 값이다(실제 환자 값 없음).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { loadMain } = require('../../scripts/lib/mainHarness.cjs');
const L = require('../../scripts/lib/levelDbFixture.cjs');

const tempDirs = [];
function tempRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-main-legacy-'));
  tempDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const items = (n) => Array.from({ length: n }, (_, i) => ({ id: `legacy-${i + 1}`, name: `시험 저장본 ${i + 1}`, savedAt: '2025-05-01T00:00:00.000Z', data: { memo: '가'.repeat(5) } }));
const put = (key, text) => ({ type: 'put', key: L.storageKey(key), value: L.storageValue(text) });

/** files: { '000003.log': Buffer, ... } — 없으면 leveldb 폴더 자체를 만들지 않는다. */
async function runLegacy(files) {
  const root = tempRoot();
  const appDataDir = path.join(root, 'appData');
  if (files) {
    const dir = path.join(appDataDir, 'wr-evaluation', 'Local Storage', 'leveldb');
    fs.mkdirSync(dir, { recursive: true });
    for (const [name, buf] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), buf);
  }
  const h = loadMain({ target: 'standalone', userDataDir: path.join(root, 'userData'), appDataDir });
  await h.ready();
  const result = h.normalize(await h.invoke('load-legacy-data'));
  // JSON 파싱 오류 문구는 Node(V8) 버전마다 다르다 — 줄이 있다는 것만 남긴다.
  if (result.value?.debug) result.value.debug = result.value.debug.map((line) => line.replace(/^JSON parse error: .*/, 'JSON parse error: <message>'));
  return result;
}

const goldenJson = (value) => `${JSON.stringify(value, null, 2)}\n`;

describe('G7-기타 — 옛 앱 가져오기(load-legacy-data, 골든)', () => {
  it('폴더 없음 · WAL 한 레코드 · 같은 블록 조각 · 블록 경계 조각 · 삭제 항목 · 깨진 값 뒤 .ldb · .ldb만 · 빈 파일 · 값 없음', async () => {
    const big = JSON.stringify(items(400)); // 블록(32KB)을 넘기는 값
    const out = {
      noFolder: await runLegacy(null),
      walFull: await runLegacy({ '000003.log': L.walFull(L.batch([put('otherKey', '"x"'), put(L.LEGACY_KEY, JSON.stringify(items(2)))])) }),
      walFragmented: await runLegacy({ '000003.log': L.walFragmented(L.batch([put(L.LEGACY_KEY, JSON.stringify(items(3)))]), 3) }),
      walAcrossBlocks: await runLegacy({ '000003.log': L.walAcrossBlocks(L.batch([put(L.LEGACY_KEY, big)])) }),
      walDeleteThenPut: await runLegacy({
        '000003.log': Buffer.concat([
          L.walFull(L.batch([{ type: 'delete', key: L.storageKey('otherKey') }, put(L.LEGACY_KEY, JSON.stringify(items(1)))], 7)),
        ]),
      }),
      brokenWalThenLdb: await runLegacy({
        '000003.log': L.walFull(L.batch([put(L.LEGACY_KEY, '[{"broken"')])),
        '000005.ldb': L.ldbRaw(L.LEGACY_KEY, JSON.stringify(items(2))),
      }),
      ldbOnly: await runLegacy({ '000005.ldb': L.ldbRaw(L.LEGACY_KEY, JSON.stringify({ single: true })) }),
      emptyFiles: await runLegacy({ '000003.log': Buffer.alloc(0), 'CURRENT': Buffer.from('MANIFEST-000001\n') }),
      noValue: await runLegacy({ '000003.log': L.walFull(L.batch([put('otherKey', '[1,2]')])), '000005.ldb': Buffer.from('nothing here') }),
    };
    // 블록 경계 사례는 값이 길어 개수만 남긴다.
    out.walAcrossBlocks = { ...out.walAcrossBlocks, value: { ...out.walAcrossBlocks.value, data: { savedItemsCount: out.walAcrossBlocks.value.data?.savedItems?.length ?? null } } };
    await expect(goldenJson(out)).toMatchFileSnapshot('./__goldens__/main-legacy-import.json');
  });
});
