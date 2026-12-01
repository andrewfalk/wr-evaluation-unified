// 빌드 타깃 판정(REFACTORING_ROADMAP Phase 3 E5, P3-14 — flagged): 패키지된 설치본은 빌드 메타(package.json의 buildTarget)만
// 따르고 환경변수로 바뀌지 않는다. 메타가 없거나 알 수 없는 값이면 오류 창을 띄우고 끝낸다(독립형으로 넘어가지 않는다).
// 개발 실행은 WR_BUILD_TARGET(없으면 독립형). 예전 electron/build-target.json은 읽지 않는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { loadMain } = require('../../scripts/lib/mainHarness.cjs');

const tempDirs = [];
function tempUserData() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-main-target-'));
  tempDirs.push(dir);
  return path.join(dir, 'userData');
}
beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('resolveBuildTarget(순수 판정)', () => {
  // electron 없이 판정만 부른다 — 하네스로 불러온 모듈의 함수를 쓴다.
  const { resolveBuildTarget } = (() => {
    const h = loadMain({ target: 'standalone', userDataDir: tempUserData() });
    void h;
    return require('../main/buildTarget.js');
  })();

  it.each([
    // [isPackaged, 메타, 환경변수, 기대]
    [true, 'standalone', undefined, { target: 'standalone', error: null }],
    [true, 'intranet', undefined, { target: 'intranet', error: null }],
    [true, 'standalone', 'intranet', { target: 'standalone', error: null }], // 패키지된 앱은 환경변수로 바뀌지 않는다
    [true, 'intranet', 'standalone', { target: 'intranet', error: null }],
    [true, undefined, 'intranet', { target: null, error: 'missing' }], // 메타가 없으면 오류(독립형으로 넘어가지 않음)
    [true, undefined, undefined, { target: null, error: 'missing' }],
    [true, 'other', undefined, { target: null, error: 'unknown' }],
    [false, undefined, 'intranet', { target: 'intranet', error: null }],
    [false, undefined, 'standalone', { target: 'standalone', error: null }],
    [false, undefined, undefined, { target: 'standalone', error: null }], // 개발 실행의 기본은 독립형
    [false, 'intranet', undefined, { target: 'standalone', error: null }], // 개발 실행은 메타를 보지 않는다
  ])('isPackaged=%s · 메타=%s · WR_BUILD_TARGET=%s', (isPackaged, packageBuildTarget, envBuildTarget, expected) => {
    expect(resolveBuildTarget({ isPackaged, packageBuildTarget, envBuildTarget })).toEqual(expected);
  });
});

describe('메인 프로세스 — 패키지된 설치본의 빌드 메타', () => {
  it.each(['standalone', 'intranet'])('메타 %s를 따르고, 환경변수가 다른 타깃이어도 바뀌지 않는다', async (meta) => {
    const other = meta === 'intranet' ? 'standalone' : 'intranet';
    // 하네스는 WR_BUILD_TARGET을 target으로 넣는다 — 여기서는 메타와 반대 타깃을 환경변수로 준다
    const h = loadMain({ target: other, packageBuildTarget: meta, userDataDir: tempUserData(), isPackaged: true });
    const channels = h.channels();
    const intranetOnly = channels.on.includes('set-access-token');
    const standaloneOnly = channels.handle.includes('fs-load-all-patients');
    expect({ intranetOnly, standaloneOnly }).toEqual({ intranetOnly: meta === 'intranet', standaloneOnly: meta === 'standalone' });
  });

  it.each([[null, '메타 없음'], ['other', '알 수 없는 값']])('메타가 %s(%s)이면 오류 창을 띄우고 끝내며, IPC·창·잠금·시작부를 만들지 않는다', async (meta) => {
    const h = loadMain({ target: 'intranet', packageBuildTarget: meta, userDataDir: tempUserData(), isPackaged: true });
    expect(h.log.map((e) => e.type)).toEqual(['dialog.showErrorBox', 'app.exit']);
    expect(h.log[0]).toMatchObject({ title: '설치 파일 오류' });
    expect(h.log[1]).toMatchObject({ code: 1 });
    expect(h.channels()).toEqual({ handle: [], on: [] });
    await expect(h.ready()).rejects.toThrow('app.whenReady().then(...)이 등록되지 않았다');
  });

  it('개발 실행은 메타가 없어도 WR_BUILD_TARGET으로 시작한다', async () => {
    const h = loadMain({ target: 'intranet', packageBuildTarget: null, userDataDir: tempUserData(), isPackaged: false });
    expect(h.channels().on).toContain('set-access-token');
    await h.ready();
    expect(h.windows).toHaveLength(1);
  });
});
