// 채널 집합 골든(REFACTORING_ROADMAP Phase 3 P3-01) — 메인 프로세스를 타깃별로 통째로 불러(scripts/lib/mainHarness.cjs)
// ipcMain에 실제로 등록되는 채널을 얼린다. 시작부(app.whenReady) 전후가 같아야 한다.
// main.js를 electron/main/**로 나누는 PR(P3-05 ~ P3-11)에서는 바뀌면 안 된다(바뀌면 코드를 고친다).
// 의도한 변경(타깃별 등록 P3-12)만 `npx vitest run -u electron/__tests__/mainChannels.characterization.test.js` + PR에 diff와 이유.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { loadMain } = require('../../scripts/lib/mainHarness.cjs');

const tempDirs = [];
function tempUserData() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-main-harness-'));
  tempDirs.push(dir);
  return path.join(dir, 'userData');
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

async function channelsOf(target) {
  const h = loadMain({ target, userDataDir: tempUserData() });
  const beforeReady = h.channels();
  await h.ready();
  return { beforeReady, afterReady: h.channels() };
}

describe('메인 프로세스의 타깃별 IPC 채널 집합(골든)', () => {
  it('시작부 전후로 같은 채널이 등록돼 있고, 타깃별 집합은 골든과 같다', async () => {
    const out = {};
    for (const target of ['standalone', 'intranet']) {
      const { beforeReady, afterReady } = await channelsOf(target);
      expect(afterReady, `${target}: 시작부가 채널을 더하거나 빼지 않는다`).toEqual(beforeReady);
      out[target] = afterReady;
    }
    await expect(`${JSON.stringify(out, null, 2)}\n`).toMatchFileSnapshot('./__goldens__/main-ipc-channels.json');
  });

  it('하네스는 불러오기·시작부가 끝나면 환경변수·플랫폼을 되돌린다', async () => {
    const before = { target: process.env.WR_BUILD_TARGET, url: process.env.WR_INTRANET_URL, nodeEnv: process.env.NODE_ENV, platform: process.platform };
    await channelsOf('intranet');
    expect({ target: process.env.WR_BUILD_TARGET, url: process.env.WR_INTRANET_URL, nodeEnv: process.env.NODE_ENV, platform: process.platform }).toEqual(before);
  });

  it('하네스는 불러올 때마다 새 모듈을 쓴다(앞선 타깃의 상태가 남지 않는다)', async () => {
    const a = await channelsOf('intranet');
    const b = await channelsOf('standalone');
    const c = await channelsOf('intranet');
    expect(c).toEqual(a);
    expect(b.afterReady.handle).not.toEqual(a.afterReady.handle);
  });

  it('타깃별 등록 집합 = 채널 → 타깃 표의 공통 + 그 타깃 전용(창별 등록인 quit-logout-done 제외)', async () => {
    const { CHANNEL_TARGETS } = require('../ipcGuard.js');
    for (const target of ['standalone', 'intranet']) {
      const { afterReady } = await channelsOf(target);
      const registered = [...afterReady.handle, ...afterReady.on].sort();
      const expected = Object.keys(CHANNEL_TARGETS)
        .filter((c) => c !== 'quit-logout-done' && (CHANNEL_TARGETS[c] === 'common' || CHANNEL_TARGETS[c] === target))
        .sort();
      expect(registered, target).toEqual(expected);
    }
  });
});
