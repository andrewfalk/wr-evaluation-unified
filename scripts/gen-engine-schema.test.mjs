// scripts/gen-engine-schema.mjs — 후처리 규칙과 생성물(REFACTORING_ROADMAP Phase 4, P4-07).
// 생성 스키마가 Python dict와 같은지(키 순서 · 오류 문구까지)는 services/stats-engine/test_protocol_schema_equivalence.py가 본다.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod/v4';
import { ENGINE_SCHEMA_MARKERS, STATS_ENGINE_REQUEST_ENVELOPES } from '@wr/contracts/statsEngineProtocol';
import {
  KEY_ORDER,
  SCHEMA_DIR,
  buildRequestSchema,
  generateEngineSchemaFiles,
  normalizeNode,
} from './gen-engine-schema.mjs';

describe('gen-engine-schema — post-processing rules', () => {
  it('drops `type` next to const and enum', () => {
    expect(normalizeNode({ type: 'number', const: 6 })).toEqual({ const: 6 });
    expect(normalizeNode({ type: 'string', enum: ['a', 'b'] })).toEqual({ enum: ['a', 'b'] });
  });

  it('turns the integer marker into type integer, keeping the lower bound', () => {
    const out = normalizeNode({ [ENGINE_SCHEMA_MARKERS.integer]: true, type: 'number', minimum: 0 });
    expect(out).toEqual({ type: 'integer', minimum: 0 });
    expect(Object.keys(out)).toEqual(['type', 'minimum']);
  });

  it('turns the max-length marker into maxLength', () => {
    expect(normalizeNode({ [ENGINE_SCHEMA_MARKERS.maxLength]: 200, type: 'string' })).toEqual({ type: 'string', maxLength: 200 });
  });

  it('refuses a marker on the wrong kind of node', () => {
    expect(() => normalizeNode({ [ENGINE_SCHEMA_MARKERS.integer]: true, type: 'string' })).toThrow(/integer marker/);
    expect(() => normalizeNode({ [ENGINE_SCHEMA_MARKERS.maxLength]: 3, type: 'number' })).toThrow(/max-length marker/);
    expect(() => normalizeNode({ [ENGINE_SCHEMA_MARKERS.maxLength]: 3, type: 'string', maxLength: 3 })).toThrow(/max-length marker/);
  });

  it('refuses a keyword it has no rule for', () => {
    expect(() => normalizeNode({ type: 'string', pattern: '^a$' })).toThrow(/unexpected keyword\(s\) pattern/);
    expect(() => normalizeNode({ type: 'object', properties: { a: { type: 'number', format: 'x' } } })).toThrow(/properties\.a: unexpected keyword/);
  });

  it('orders keywords like the dict and keeps property order', () => {
    const out = normalizeNode({
      type: 'object',
      properties: { z: { items: { type: 'number' }, maxItems: 3, type: 'array' }, a: { type: 'string', minLength: 1 } },
      required: ['z', 'a'],
      additionalProperties: false,
    });
    expect(Object.keys(out)).toEqual(['type', 'required', 'additionalProperties', 'properties']);
    expect(Object.keys(out.properties)).toEqual(['z', 'a']);
    expect(Object.keys(out.properties.z)).toEqual(['type', 'maxItems', 'items']);
  });

  it('the converter output for a small contract uses only known keywords', () => {
    const sample = z.strictObject({ n: z.number().gt(0), s: z.string().min(1).optional(), u: z.union([z.string(), z.null()]) });
    const out = normalizeNode(z.toJSONSchema(sample, { target: 'draft-2020-12' }));
    expect(Object.keys(out).every((key) => KEY_ORDER.includes(key))).toBe(true);
  });
});

describe('gen-engine-schema — generated files', () => {
  it('bundles the six envelopes in contract order under one $schema, with no markers left', () => {
    const schema = buildRequestSchema();
    expect(Object.keys(schema)).toEqual(['$schema', 'oneOf']);
    expect(schema.oneOf).toHaveLength(STATS_ENGINE_REQUEST_ENVELOPES.length);
    expect(schema.oneOf.map((s) => s.required[1])).toEqual(['variables', 'bivariate', 'correlationMatrix', 'regression', 'regressionDiagnostics', 'prediction']);
    const text = JSON.stringify(schema.oneOf);
    expect(text).not.toContain('x-engine');
    expect(text).not.toContain('$schema');
  });

  it('is deterministic, LF-only with a trailing newline, and equals the committed files', () => {
    const first = generateEngineSchemaFiles();
    expect(generateEngineSchemaFiles()).toEqual(first);
    expect(Object.keys(first)).toEqual(['request.schema.json', 'limits.json', 'version.json']);
    for (const [name, text] of Object.entries(first)) {
      expect(text.endsWith('}\n'), name).toBe(true);
      expect(text.includes('\r'), name).toBe(false);
      expect(fs.readFileSync(path.join(SCHEMA_DIR, name), 'utf8'), `${name} — run npm run gen:engine-schema`).toBe(text);
    }
  });

  it('marks the ten integer fields as integer', () => {
    const count = (JSON.stringify(buildRequestSchema()).match(/"type":"integer"/g) ?? []).length;
    expect(count).toBe(10);
  });
});
