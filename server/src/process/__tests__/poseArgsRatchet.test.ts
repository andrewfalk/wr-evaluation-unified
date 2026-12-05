// pose 스크립트를 띄우는 인자는 workers/poseArgs.ts의 빌더로만 만든다(REFACTORING_ROADMAP Phase 4, P4-12).
// 그래서 스크립트 파일 이름 문자열('infer_clip.py' 등)은 서버 코드에서 poseArgs.ts에만 있다 — 다른 곳에서
// 인자를 손으로 조립하면 이 시험이 실패한다(빌더와 argparse 대조 시험 workers/__tests__/poseArgs.argparse.test.ts를
// 건너뛰지 못하게). 주석은 세지 않는다. childEnvRatchet.test.ts(자식 환경 변수)와 짝이다.
import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '../..');
const SCRIPT_LITERAL = /['"`][^'"`\n]*\b(?:infer_clip|feature_calc|sample_detect|probe_device)\.py\b[^'"`\n]*['"`]/g;

function serverFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' || e.name === 'testing' ? [] : serverFiles(p);
    return e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') ? [p] : [];
  });
}

// 블록 주석과 줄 주석(줄 처음 또는 공백 뒤의 //)을 지운다.
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');

function scriptLiterals(src: string): string[] {
  return [...stripComments(src).matchAll(SCRIPT_LITERAL)].map((m) => m[0]);
}

describe('pose script arguments come only from workers/poseArgs.ts (P4-12)', () => {
  it('no server file other than poseArgs.ts names a pose script in code', () => {
    const offenders: string[] = [];
    for (const file of serverFiles(SRC)) {
      const rel = path.relative(SRC, file).split(path.sep).join('/');
      if (rel === 'workers/poseArgs.ts') continue;
      for (const literal of scriptLiterals(fs.readFileSync(file, 'utf8'))) offenders.push(`${rel}: ${literal}`);
    }
    expect(offenders).toEqual([]);
  });

  it('poseArgs.ts names all four scripts', () => {
    const literals = scriptLiterals(fs.readFileSync(path.join(SRC, 'workers/poseArgs.ts'), 'utf8'));
    expect(literals).toEqual(["'infer_clip.py'", "'feature_calc.py'", "'sample_detect.py'", "'probe_device.py'"]);
  });

  it('the pattern catches a hand-built argument array and ignores comments', () => {
    expect(scriptLiterals("const args = [path.join(dir, 'sample_detect.py'), '--input', p];")).toHaveLength(1);
    expect(scriptLiterals('const a = `${dir}/infer_clip.py`;')).toHaveLength(1);
    expect(scriptLiterals("// runs 'probe_device.py'\n/* 'feature_calc.py' */ const x = 1;")).toEqual([]);
    expect(scriptLiterals("pool.query('SELECT sample_detect_result FROM t')")).toEqual([]);
  });
});
