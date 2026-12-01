// 단일 실행(REFACTORING_ROADMAP Phase 3 P3-18 — flagged, 사용자 결정 8): 패키지된 설치본은 하나만 실행되고, 두 번째 실행은
// 기존 창을 복원해 앞으로 가져온다. 개발 실행에는 잠금을 걸지 않는다. 메인 프로세스를 하네스(scripts/lib/mainHarness.cjs)로 띄워 본다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { loadMain } = require('../../scripts/lib/mainHarness.cjs');

const tempDirs = [];
function tempUserData() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-main-single-'));
  tempDirs.push(dir);
  return path.join(dir, 'userData');
}
beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const types = (log) => log.map((e) => (e.type === 'app.on' ? `app.on:${e.event}` : e.type));

describe.each(['standalone', 'intranet'])('단일 실행 — %s', (target) => {
  it('개발 실행(패키지 아님)은 잠금을 요청하지 않고 그대로 시작한다', async () => {
    const h = loadMain({ target, userDataDir: tempUserData(), isPackaged: false });
    expect(types(h.log)).not.toContain('app.requestSingleInstanceLock');
    expect(types(h.log)).not.toContain('app.on:second-instance');
    expect(h.channels().handle.length).toBeGreaterThan(0);
    await h.ready();
    expect(h.windows).toHaveLength(1);
  });

  it('패키지된 앱이 잠금을 얻으면 시작하고, 두 번째 실행이 오면 최소화된 기존 창을 복원해 앞으로 가져온다', async () => {
    const h = loadMain({ target, userDataDir: tempUserData(), isPackaged: true });
    expect(types(h.log).slice(0, 2)).toEqual(['app.requestSingleInstanceLock', 'app.on:second-instance']);
    expect(h.channels().handle.length).toBeGreaterThan(0);

    h.emitApp('second-instance', {}, [], process.cwd()); // 창을 만들기 전 — 아무것도 하지 않는다
    expect(h.windows).toHaveLength(0);

    await h.ready();
    const win = h.mainWindow();
    win.minimize();
    const from = h.log.length;
    h.emitApp('second-instance', {}, [], process.cwd());
    expect(types(h.log.slice(from))).toEqual(['window.restore', 'window.show', 'window.focus']);
    expect(h.windows).toHaveLength(1); // 새 창을 만들지 않는다

    const again = h.log.length;
    h.emitApp('second-instance', {}, [], process.cwd()); // 최소화되지 않았으면 복원 없이 앞으로
    expect(types(h.log.slice(again))).toEqual(['window.show', 'window.focus']);
  });

  it('패키지된 앱이 잠금을 얻지 못하면 바로 끝내고 IPC·창·시작부를 만들지 않는다', async () => {
    const h = loadMain({ target, userDataDir: tempUserData(), isPackaged: true, singleInstanceLock: false });
    expect(types(h.log)).toEqual(['app.requestSingleInstanceLock', 'app.quit']);
    expect(h.channels()).toEqual({ handle: [], on: [] });
    await expect(h.ready()).rejects.toThrow('app.whenReady().then(...)이 등록되지 않았다');
    expect(h.windows).toHaveLength(0);
  });
});
