// 통계 엔진 요청 계약(statsEngineProtocol.ts)의 구조 판정 = Python 요청 스키마(protocol.py REQUEST_SCHEMA)의
// 구조 판정(REFACTORING_ROADMAP Phase 4, P4-06). 말뭉치(services/stats-engine/fixtures/protocol-corpus.json)의
// `structure`는 Python jsonschema가 낸 판정이다 — 계약의 safeParse가 모든 사례에서 같은 판정을 내야 한다.
// 말뭉치 파일의 글자 그대로를 읽는다(경계 사례 2^53 같은 값이 양쪽에 같은 원문으로 들어간다).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod/v4';
import {
  ENGINE_SCHEMA_MARKERS,
  STATS_ENGINE_REQUEST_ENVELOPES,
  StatsEngineRequestSchema,
} from '../statsEngineProtocol';
import { MAX_VALUES_PER_VARIABLE } from '../statsEngineConstants';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const corpusPath = path.join(repoRoot, 'services/stats-engine/fixtures/protocol-corpus.json');

interface CorpusCase {
  name: string;
  constraint: string;
  payload: unknown;
  structure: 'accept' | 'reject';
  final: string;
}
const CASES = (JSON.parse(readFileSync(corpusPath, 'utf8')) as { cases: CorpusCase[] }).cases;

describe('stats engine request contract — corpus structure verdicts', () => {
  it('the corpus is loaded', () => {
    expect(CASES.length).toBeGreaterThan(100);
  });

  it.each(CASES.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const result = StatsEngineRequestSchema.safeParse(c.payload);
    expect(result.success ? 'accept' : 'reject').toBe(c.structure);
  });

  it('every accepted case matches exactly one envelope (the union judges like the dict oneOf)', () => {
    for (const c of CASES.filter((x) => x.structure === 'accept')) {
      const matches = STATS_ENGINE_REQUEST_ENVELOPES.filter((envelope) => envelope.safeParse(c.payload).success);
      expect(matches, c.name).toHaveLength(1);
    }
  });
});

describe('stats engine request contract — edge values', () => {
  const tableCase = CASES.find((c) => c.name === 'bivariate.table-cell-2pow53');
  const astralMax = CASES.find((c) => c.name === 'variables.value-string-max-astral');

  it('an integer field takes 2^53 (no safe-integer bound) and rejects a fraction', () => {
    expect(tableCase).toBeDefined();
    expect(StatsEngineRequestSchema.safeParse(tableCase?.payload).success).toBe(true);
    const fraction = JSON.parse(JSON.stringify(tableCase?.payload)) as { bivariate: { table: number[][] } };
    fraction.bivariate.table[0][0] = 1.5;
    expect(StatsEngineRequestSchema.safeParse(fraction).success).toBe(false);
  });

  it('string length counts code points (200 emoji pass, 201 do not)', () => {
    expect(astralMax).toBeDefined();
    expect(StatsEngineRequestSchema.safeParse(astralMax?.payload).success).toBe(true);
    const over = JSON.parse(JSON.stringify(astralMax?.payload).replace('"\u{1F600}', '"\u{1F600}\u{1F600}'));
    expect(StatsEngineRequestSchema.safeParse(over).success).toBe(false);
  });
});

// 배열 길이 상한(maxItems = MAX_VALUES_PER_VARIABLE)은 큰 배열이 필요해 말뭉치에 싣지 않는다 — Python 쪽
// test_protocol_corpus.py의 test_max_items_limits와 같은 여덟 필드 · 같은 경계(상한 통과, 상한 + 1 거부)를 본다.
describe('stats engine request contract — maxItems limits (same 8 fields as test_protocol_corpus.py)', () => {
  const LIMIT = 50000; // 지금 판정의 상한 — 상수와 계약이 함께 바뀌어도 여기서 잡힌다
  const valid = (name: string): unknown => JSON.parse(JSON.stringify(CASES.find((c) => c.name === name)?.payload));
  const builders: Record<string, (n: number) => unknown> = {
    'variables.values': (n) => {
      const p = valid('valid.variables') as { variables: Array<{ values: unknown[] }> };
      p.variables[0].values = new Array(n).fill(1);
      return p;
    },
    'correlationMatrix.values': (n) => {
      const p = valid('valid.correlationMatrix') as { correlationMatrix: { variables: Array<{ values: unknown[] }> } };
      p.correlationMatrix.variables[0].values = new Array(n).fill(null);
      return p;
    },
  };
  for (const [shape, caseName] of [
    ['regression', 'valid.regression.hc3'],
    ['regressionDiagnostics', 'valid.regressionDiagnostics'],
    ['prediction', 'valid.prediction'],
  ] as const) {
    builders[`${shape}.y`] = (n) => {
      const p = valid(caseName) as Record<string, Record<string, unknown>>;
      p[shape].y = new Array(n).fill(0);
      return p;
    };
    builders[`${shape}.X`] = (n) => {
      const p = valid(caseName) as Record<string, Record<string, unknown>>;
      p[shape].X = Array.from({ length: n }, () => [0]);
      return p;
    };
  }

  it('the frozen limit is the constant', () => {
    expect(MAX_VALUES_PER_VARIABLE).toBe(LIMIT);
    expect(Object.keys(builders)).toHaveLength(8);
  });

  it.each(Object.entries(builders))('%s: limit passes, limit + 1 fails', (_label, build) => {
    expect(StatsEngineRequestSchema.safeParse(build(LIMIT)).success).toBe(true);
    expect(StatsEngineRequestSchema.safeParse(build(LIMIT + 1)).success).toBe(false);
  });
});

describe('stats engine request contract — markers for the schema generator', () => {
  // 정수 필드 10곳(protocol.py의 `"type": "integer"`)과 문자열 최대 길이 1곳에 표식이 붙어 있어야 생성기가
  // 같은 키워드를 낸다(P4-07). 표식 없이 zod 판정만 맞으면 생성 스키마는 `number`가 된다.
  function countMarkers(node: unknown, key: string): number {
    if (Array.isArray(node)) return node.reduce((n: number, item) => n + countMarkers(item, key), 0);
    if (node && typeof node === 'object') {
      return Object.entries(node).reduce((n, [k, v]) => n + (k === key ? 1 : 0) + countMarkers(v, key), 0);
    }
    return 0;
  }
  const generated = STATS_ENGINE_REQUEST_ENVELOPES.map((envelope) => z.toJSONSchema(envelope, { target: 'draft-2020-12' }));

  it('10 integer fields carry the integer marker', () => {
    expect(countMarkers(generated, ENGINE_SCHEMA_MARKERS.integer)).toBe(10);
  });

  it('the one bounded string carries the max-length marker', () => {
    expect(countMarkers(generated, ENGINE_SCHEMA_MARKERS.maxLength)).toBe(1);
  });
});
