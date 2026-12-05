// 서버가 pose 스크립트에 주는 인자 ↔ 각 스크립트의 argparse 정의(REFACTORING_ROADMAP Phase 4, P4-12).
// Python을 실행하지 않고 services/pose-inference/*.py 소스에서 `add_argument(...)` 호출을 읽어 대조한다:
//   ① 빌더가 내는 플래그 ⊆ argparse 플래그
//   ② argparse의 required 플래그는 빌더가 항상 낸다(선택 값을 모두 끈 호출에서도)
//   ③ 서버가 허용하는 값(device · tier · variant) ⊆ 그 플래그의 choices
// choices 읽기 규칙: 리스트 리터럴(`choices=["a", "b"]`)은 문자열을 그대로, `choices=list(NAME)`은 같은 파일의
// `NAME = {`로 시작하는 dict에서 들여쓰기 4칸인 `"키":` 줄의 키를 읽는다(infer_clip.py의 POSE_VARIANTS). 그 밖의
// 표현이면 시험이 실패한다 — 새 표현을 쓰면 여기 규칙을 더한다(Python은 고치지 않는다).
import fs from 'fs';
import path from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const videoCfg = vi.hoisted(() => ({ poseTier: 'standard' as 'standard' | 'auto', detIntervalSec: 0 }));
vi.mock('../../config', async () => ({
  default: (await import('../../testing/configMock.js')).testConfig({
    video: {
      scriptsDir: '/s', python: '/p',
      get poseTier() { return videoCfg.poseTier; },
      get detIntervalSec() { return videoCfg.detIntervalSec; },
    },
  }),
}));

import {
  POSE_DEVICES, POSE_SCRIPTS, POSE_VARIANTS, SERVER_POSE_TIERS,
  buildFeatureCalcArgs, buildInferArgs, buildProbeDeviceArgs, buildSampleDetectArgs,
} from '../poseArgs';

const POSE_DIR = path.resolve(__dirname, '../../../../services/pose-inference');

interface ArgSpec { required: boolean; choices: string[] | null }

// i에서 시작하는 Python 문자열 리터럴(따옴표 1개 또는 3개)의 끝 다음 위치.
function skipString(src: string, i: number): number {
  const q = src[i];
  const triple = src.startsWith(q.repeat(3), i);
  const close = triple ? q.repeat(3) : q;
  for (let j = i + close.length; j < src.length; j += 1) {
    if (src[j] === '\\') { j += 1; continue; }
    if (src.startsWith(close, j)) return j + close.length;
  }
  throw new Error(`unterminated string at ${i}`);
}

// i의 `#`에서 시작하는 Python 주석의 끝(줄바꿈 위치).
function commentEnd(src: string, i: number): number {
  const nl = src.indexOf('\n', i);
  return nl < 0 ? src.length : nl;
}

// `open`(여는 괄호 위치)에 짝인 닫는 괄호까지 — 문자열 · 주석 안의 괄호는 세지 않는다.
function matchingClose(src: string, open: number): number {
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    const c = src[i];
    if (c === '"' || c === "'") { i = skipString(src, i) - 1; continue; }
    if (c === '#') { i = commentEnd(src, i) - 1; continue; }
    if (c === '(' || c === '[' || c === '{') depth += 1;
    if (c === ')' || c === ']' || c === '}') { depth -= 1; if (depth === 0) return i; }
  }
  throw new Error(`unbalanced bracket at ${open}`);
}

// 문자열 내용과 주석을 공백으로 가린 사본(같은 길이) — help 문구나 주석 처리된 호출에 속지 않게.
function maskStrings(src: string): string {
  let out = '';
  for (let i = 0; i < src.length;) {
    if (src[i] === '"' || src[i] === "'" || src[i] === '#') {
      const end = src[i] === '#' ? commentEnd(src, i) : skipString(src, i);
      out += src.slice(i, end).replace(/[^\n]/g, ' ');
      i = end;
    } else { out += src[i]; i += 1; }
  }
  return out;
}

function stringLiterals(text: string): string[] {
  return [...text.matchAll(/"([^"\\]*)"|'([^'\\]*)'/g)].map((m) => m[1] ?? m[2]);
}

function dictKeys(src: string, name: string): string[] {
  const start = src.search(new RegExp(`^${name} = \\{`, 'm'));
  if (start < 0) throw new Error(`dict ${name} not found`);
  const open = src.indexOf('{', start);
  const block = src.slice(open, matchingClose(src, open) + 1);
  const keys = [...block.matchAll(/^ {4}"([\w-]+)":/gm)].map((m) => m[1]);
  if (keys.length === 0) throw new Error(`dict ${name} has no keys the rule can read`);
  return keys;
}

function parseArgparse(src: string): Map<string, ArgSpec> {
  const specs = new Map<string, ArgSpec>();
  const masked = maskStrings(src);
  for (const m of masked.matchAll(/\badd_argument\(/g)) {
    const open = m.index! + m[0].length - 1;
    const close = matchingClose(src, open);
    const call = src.slice(open + 1, close);
    const maskedCall = masked.slice(open + 1, close);
    const flag = stringLiterals(call)[0];
    if (!flag?.startsWith('--')) throw new Error(`add_argument without a --flag: ${call.slice(0, 60)}`);
    const required = /\brequired\s*=\s*True\b/.test(maskedCall);
    let choices: string[] | null = null;
    const at = maskedCall.search(/\bchoices\s*=/);
    if (at >= 0) {
      const rest = call.slice(maskedCall.indexOf('=', at) + 1).trimStart();
      const listName = /^list\((\w+)\)/.exec(rest);
      if (rest.startsWith('[')) choices = stringLiterals(rest.slice(0, matchingClose(rest, 0) + 1));
      else if (listName) choices = dictKeys(src, listName[1]);
      else throw new Error(`choices expression the test cannot read: ${rest.slice(0, 40)} — add a rule here`);
    }
    specs.set(flag, { required, choices });
  }
  return specs;
}

const readScript = (name: string) => fs.readFileSync(path.join(POSE_DIR, name), 'utf8');
const flagsOf = (args: string[]) => args.filter((a) => a.startsWith('--'));
const valueOf = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

function expectMatchesScript(args: string[], minimalArgs: string[], script: string) {
  expect(path.basename(args[0])).toBe(script);
  const specs = parseArgparse(readScript(script));
  // ① 빌더 플래그 ⊆ argparse 플래그, 각 플래그 뒤에 값이 있다(이 스크립트들의 옵션은 모두 값을 받는다).
  for (const flag of flagsOf(args)) {
    expect([...specs.keys()], `${script}: ${flag}`).toContain(flag);
    expect(valueOf(args, flag), `${script}: value of ${flag}`).toBeDefined();
    expect(valueOf(args, flag).startsWith('--'), `${script}: value of ${flag}`).toBe(false);
    const choices = specs.get(flag)!.choices;
    if (choices) expect(choices, `${script}: ${flag} value`).toContain(valueOf(args, flag));
  }
  // ② required 플래그는 선택 값을 모두 끈 호출에서도 나온다.
  for (const [flag, spec] of specs) if (spec.required) expect(flagsOf(minimalArgs), `${script}: required ${flag}`).toContain(flag);
  return specs;
}

describe('parseArgparse — the reading rules themselves', () => {
  const sample = [
    'VARIANTS = {',
    '    "body": {"a": 1, "nested": {"x": 2}},',
    '    "wholebody": {',
    '        "inner": "not a key",',
    '    },',
    '}',
    'ap.add_argument("--input", required=True)',
    'ap.add_argument("--variant", choices=list(VARIANTS), default="body",',
    '                help="explains (in parens) and says required=True in text")',
    "ap.add_argument('--device', choices=['auto', 'cpu'], help='x')",
  ].join('\n');

  it('reads flags, required and both choices forms (strings and parentheses inside help are ignored)', () => {
    const specs = parseArgparse(sample);
    expect([...specs.keys()]).toEqual(['--input', '--variant', '--device']);
    expect(specs.get('--input')).toEqual({ required: true, choices: null });
    expect(specs.get('--variant')).toEqual({ required: false, choices: ['body', 'wholebody'] });
    expect(specs.get('--device')).toEqual({ required: false, choices: ['auto', 'cpu'] });
  });

  it('ignores commented-out add_argument calls and comments inside a call', () => {
    const specs = parseArgparse([
      '# ap.add_argument("--device", choices=["auto", "cpu", "cuda"])',
      'ap.add_argument("--input",  # the clip (mp4)',
      '                required=True)',
      'x = 1  # ap.add_argument("--fps")',
    ].join('\n'));
    expect([...specs.keys()]).toEqual(['--input']);
    expect(specs.get('--input')).toEqual({ required: true, choices: null });
  });

  it('fails on a choices expression it has no rule for', () => {
    expect(() => parseArgparse('ap.add_argument("--x", choices=sorted(NAMES))')).toThrow(/cannot read/);
  });
});

describe('pose builders ↔ argparse of each script (P4-12)', () => {
  beforeEach(() => { videoCfg.poseTier = 'standard'; videoCfg.detIntervalSec = 0; });

  it('infer_clip.py: flags, required, and the server device · tier · variant values are within choices', () => {
    videoCfg.detIntervalSec = 0.5;
    const full = buildInferArgs('/s', '/c.mp4', '/kp.json', 20, 'wholebody', 'cuda', '/frames');
    videoCfg.detIntervalSec = 0;
    const minimal = buildInferArgs('/s', '/c.mp4', '/kp.json', 5, 'body', 'auto', null);
    expect(flagsOf(full)).toEqual(['--input', '--output', '--fps', '--pose-variant', '--device', '--pose-tier', '--det-interval-sec', '--frames-dir']);
    const specs = expectMatchesScript(full, minimal, POSE_SCRIPTS.infer);
    // ③ 서버 허용 값 ⊆ choices
    for (const device of POSE_DEVICES) expect(specs.get('--device')!.choices).toContain(device);
    for (const tier of SERVER_POSE_TIERS) expect(specs.get('--pose-tier')!.choices).toContain(tier);
    for (const variant of POSE_VARIANTS) expect(specs.get('--pose-variant')!.choices).toContain(variant);
    // 'high' 티어는 Python에는 있지만 서버는 허용하지 않는다(개발 CLI 전용).
    expect(specs.get('--pose-tier')!.choices).toContain('high');
    expect(SERVER_POSE_TIERS).not.toContain('high');
    // 각 허용 값으로 만든 인자도 ①을 지킨다.
    for (const tier of SERVER_POSE_TIERS) {
      videoCfg.poseTier = tier;
      for (const device of POSE_DEVICES) for (const variant of POSE_VARIANTS) {
        expectMatchesScript(buildInferArgs('/s', '/c.mp4', '/kp.json', 5, variant, device, null), minimal, POSE_SCRIPTS.infer);
      }
    }
  });

  it('feature_calc.py: flags and required', () => {
    const full = buildFeatureCalcArgs('/s', '/kp.json', '/cf.json', 't1');
    expect(flagsOf(full)).toEqual(['--keypoints', '--output', '--target-track']);
    expectMatchesScript(full, buildFeatureCalcArgs('/s', '/kp.json', '/cf.json', null), POSE_SCRIPTS.featureCalc);
  });

  it('sample_detect.py: flags and required', () => {
    const full = buildSampleDetectArgs('/s', '/c.mp4', '/cand.json', '/thumb.jpg');
    expect(flagsOf(full)).toEqual(['--input', '--output', '--thumbnail']);
    expectMatchesScript(full, buildSampleDetectArgs('/s', '/c.mp4', '/cand.json'), POSE_SCRIPTS.sampleDetect);
  });

  it('probe_device.py: takes no arguments and the builder passes none', () => {
    const args = buildProbeDeviceArgs('/s');
    expect(path.basename(args[0])).toBe(POSE_SCRIPTS.probeDevice);
    expect(flagsOf(args)).toEqual([]);
    expect(parseArgparse(readScript(POSE_SCRIPTS.probeDevice)).size).toBe(0);
    expect(readScript(POSE_SCRIPTS.probeDevice)).not.toMatch(/sys\.argv/);
  });
});
