// 버전 스크립트(REFACTORING_ROADMAP Phase 3 E6, P3-16) — 저장소의 버전 자리 파일을 임시 폴더에 복사해 bump-version.mjs와
// check-version-consistency.mjs를 실행한다(저장소 파일은 건드리지 않는다).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { findMismatches, readVersions } from './lib/versionFiles.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = ['package.json', 'package-lock.json', 'README.md', 'docs/PRD.md'];
const BUMP = path.join(REPO, 'scripts', 'bump-version.mjs');
const CHECK = path.join(REPO, 'scripts', 'check-version-consistency.mjs');

const temps = [];
function copyRepoVersionFiles() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-version-'));
  temps.push(dir);
  for (const rel of FILES) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.copyFileSync(path.join(REPO, rel), path.join(dir, rel));
  }
  return dir;
}
afterEach(() => { for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

const run = (script, args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
const nextPatch = (v) => v.replace(/(\d+)$/, (n) => String(Number(n) + 1));

describe('버전 일관성', () => {
  it('저장소의 버전 자리 6곳이 모두 같다(check 단계와 같은 판정)', () => {
    expect(findMismatches(REPO)).toEqual([]);
    expect(Object.keys(readVersions(REPO))).toHaveLength(6);
  });

  it('한 자리만 다르면 그 자리를 짚어 실패한다', () => {
    const dir = copyRepoVersionFiles();
    const prd = path.join(dir, 'docs/PRD.md');
    fs.writeFileSync(prd, fs.readFileSync(prd, 'utf8').replace(/^> \*\*Version:\*\* \d+\.\d+\.\d+$/m, '> **Version:** 0.0.1'));
    const r = run(CHECK, ['--root', dir]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('docs/PRD.md (Version): 0.0.1');
  });
});

describe('bump-version.mjs', () => {
  it('6곳의 버전과 PRD Last Updated를 바꾸고 안내서 스텁을 만든다 — 그 밖의 글자는 그대로', () => {
    const dir = copyRepoVersionFiles();
    fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
    const before = Object.fromEntries(FILES.map((rel) => [rel, fs.readFileSync(path.join(dir, rel), 'utf8')]));
    const current = readVersions(dir)['package.json'];
    const next = nextPatch(current);
    const r = run(BUMP, [next, '--date', '2030-01-02', '--root', dir]);
    expect(r.status, r.stderr).toBe(0);
    expect(new Set(Object.values(readVersions(dir)))).toEqual(new Set([next]));
    expect(run(CHECK, ['--root', dir]).status).toBe(0);
    // 바뀐 줄만 다르다
    for (const rel of FILES) {
      const a = before[rel].split('\n');
      const b = fs.readFileSync(path.join(dir, rel), 'utf8').split('\n');
      expect(b.length, rel).toBe(a.length);
      const changed = a.map((line, i) => (line === b[i] ? null : i)).filter((i) => i !== null);
      const expected = { 'package.json': 1, 'package-lock.json': 2, 'README.md': 2, 'docs/PRD.md': 2 }[rel];
      expect(changed, rel).toHaveLength(expected);
    }
    expect(fs.readFileSync(path.join(dir, 'docs/PRD.md'), 'utf8')).toMatch(/^> \*\*Last Updated:\*\* 2030-01-02$/m);
    const stub = fs.readFileSync(path.join(dir, `docs/UPDATE_${next}.md`), 'utf8');
    expect(stub.split('\n')[0]).toBe(`# v${current} → v${next} 업데이트 절차`);
  });

  it('안내서가 이미 있으면 그대로 둔다', () => {
    const dir = copyRepoVersionFiles();
    const next = nextPatch(readVersions(dir)['package.json']);
    fs.writeFileSync(path.join(dir, `docs/UPDATE_${next}.md`), '사람이 쓴 안내서\n');
    expect(run(BUMP, [next, '--date', '2030-01-02', '--root', dir]).status).toBe(0);
    expect(fs.readFileSync(path.join(dir, `docs/UPDATE_${next}.md`), 'utf8')).toBe('사람이 쓴 안내서\n');
  });

  it.each([['형식이 아닌 버전', ['7.3']], ['선행 0이 있는 버전', ['7.03.4']], ['같은 버전', null]])('%s → 실패, 파일 그대로', (_name, args) => {
    const dir = copyRepoVersionFiles();
    const current = readVersions(dir)['package.json'];
    const snapshot = FILES.map((rel) => fs.readFileSync(path.join(dir, rel), 'utf8'));
    const r = run(BUMP, [...(args ?? [current]), '--root', dir]);
    expect(r.status).not.toBe(0);
    expect(FILES.map((rel) => fs.readFileSync(path.join(dir, rel), 'utf8'))).toEqual(snapshot);
  });

  it('자리 하나를 찾지 못하면(PRD 날짜 줄 형식이 다름) 어떤 파일도 바꾸지 않고 실패한다', () => {
    const dir = copyRepoVersionFiles();
    const prd = path.join(dir, 'docs/PRD.md');
    fs.writeFileSync(prd, fs.readFileSync(prd, 'utf8').replace(/^> \*\*Last Updated:\*\* (\d{4})-(\d{2})-(\d{2})$/m, '> **Last Updated:** $1/$2/$3'));
    const snapshot = FILES.map((rel) => fs.readFileSync(path.join(dir, rel), 'utf8'));
    const r = run(BUMP, [nextPatch(readVersions(dir)['package.json']), '--date', '2030-01-02', '--root', dir]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Last Updated');
    expect(FILES.map((rel) => fs.readFileSync(path.join(dir, rel), 'utf8'))).toEqual(snapshot);
  });

  it('범프 전에 자리가 이미 어긋나 있으면 바꾸지 않고 실패한다', () => {
    const dir = copyRepoVersionFiles();
    const pkgFile = path.join(dir, 'package.json');
    fs.writeFileSync(pkgFile, fs.readFileSync(pkgFile, 'utf8').replace(/^( {2}"version": ")[^"]*/m, '$10.0.1'));
    const snapshot = FILES.map((rel) => fs.readFileSync(path.join(dir, rel), 'utf8'));
    const r = run(BUMP, ['9.9.9', '--root', dir]);
    expect(r.status).toBe(1);
    expect(FILES.map((rel) => fs.readFileSync(path.join(dir, rel), 'utf8'))).toEqual(snapshot);
  });
});
