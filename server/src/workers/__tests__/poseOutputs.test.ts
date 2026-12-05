// pose 출력을 읽는 좁은 스키마(REFACTORING_ROADMAP Phase 4, P4-13).
// keypoints: 워커가 읽는 필드만 — 필수 · null 허용은 services/pose-inference/schema/keypoints.schema.json을 따른다.
import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { parseProbeDeviceOutput, readKeypointsOutput, WorkerKeypointsSchema } from '../poseOutputs';

const POSE_DIR = path.resolve(__dirname, '../../../../services/pose-inference');
type JsonSchema = { type?: string | string[]; required?: string[]; properties?: Record<string, JsonSchema>; items?: JsonSchema; oneOf?: JsonSchema[]; anyOf?: JsonSchema[] };
const jsonSchema = JSON.parse(fs.readFileSync(path.join(POSE_DIR, 'schema/keypoints.schema.json'), 'utf8')) as JsonSchema;
const J = {
  root: jsonSchema,
  model: jsonSchema.properties!.model,
  frame: jsonSchema.properties!.frames.items!,
  person: jsonSchema.properties!.frames.items!.properties!.persons.items!,
};
const allowsNull = (s: JsonSchema): boolean =>
  s.type === 'null' || (Array.isArray(s.type) && s.type.includes('null')) || [...(s.oneOf ?? []), ...(s.anyOf ?? [])].some(allowsNull);

// zod 쪽 모양(passthrough 객체의 shape).
const Z = {
  root: WorkerKeypointsSchema.shape,
  model: WorkerKeypointsSchema.shape.model.shape,
  frame: WorkerKeypointsSchema.shape.frames.element.shape,
  person: WorkerKeypointsSchema.shape.frames.element.shape.persons.element.shape,
};

const SHA = 'a'.repeat(64);
// keypoints.schema.json의 required 필드만 채운 문서(아래 시험이 "required만"임을 확인한다).
function requiredOnlyDoc() {
  return {
    schemaVersion: 1, keypointConvention: 'coco17', coordinateSpace: 'pixel', frameWidth: 640, frameHeight: 480,
    requestedFps: 5, sampledFps: 5,
    source: { clipRef: 'c', originalFps: 30, totalFrames: 1 },
    model: {
      detector: 'd', pose: 'p', inputSize: [192, 256], modelName: 'm', modelVersion: 'v',
      detectorSha256: SHA, poseSha256: SHA, weightsComplete: true, preprocessConfigHash: 'h',
    },
    frames: [{ frameIndex: 0, timestampMs: 0, persons: [{ trackId: 't1', bbox: [1, 2, 3, 4], score: 0.9, keypoints: [] }] }],
  };
}
// required만 + null을 허용하는 필드(워커가 읽는 것)는 모두 null.
function nullsDoc() {
  const doc = requiredOnlyDoc();
  doc.model = { ...doc.model, detectorSha256: null as unknown as string, poseSha256: null as unknown as string, weightsComplete: false };
  (doc.model as Record<string, unknown>).fallbackReason = null;
  doc.frames[0].persons[0] = { ...doc.frames[0].persons[0], trackId: null as unknown as string, bbox: null as unknown as number[] };
  return doc;
}

describe('WorkerKeypointsSchema ↔ keypoints.schema.json (P4-13)', () => {
  it.each(Object.keys(Z) as (keyof typeof Z)[])('%s: what the narrow schema requires is required in the JSON Schema, and null is allowed exactly where it is there', (level) => {
    const shape = Z[level] as Record<string, z.ZodTypeAny>;
    const js = J[level];
    for (const [key, field] of Object.entries(shape)) {
      expect(js.properties, `${level}.${key} exists in the JSON Schema`).toHaveProperty(key);
      if (!field.isOptional()) expect(js.required, `${level}.${key} required`).toContain(key);
      expect(field.safeParse(null).success, `${level}.${key} null`).toBe(allowsNull(js.properties![key]));
    }
  });

  it('the documents used below are what they claim to be', () => {
    const doc = requiredOnlyDoc();
    expect(Object.keys(doc).sort()).toEqual([...J.root.required!].sort());
    expect(Object.keys(doc.model).sort()).toEqual([...J.model.required!].sort());
    expect(Object.keys(doc.frames[0]).sort()).toEqual([...J.frame.required!].sort());
    expect(Object.keys(doc.frames[0].persons[0]).sort()).toEqual([...J.person.required!].sort());
    const nulls = nullsDoc();
    for (const [level, value] of [['model', nulls.model], ['person', nulls.frames[0].persons[0]]] as const) {
      for (const key of Object.keys(Z[level])) {
        if (allowsNull(J[level].properties![key])) expect((value as Record<string, unknown>)[key], `${level}.${key}`).toBeNull();
      }
    }
  });

  it('accepts the committed fixture, a required-only document and a document with every nullable field null', () => {
    const fixture = fs.readFileSync(path.join(POSE_DIR, 'fixtures/keypoints.sample.json'), 'utf8');
    expect(() => readKeypointsOutput(fixture)).not.toThrow();
    expect(readKeypointsOutput(JSON.stringify(requiredOnlyDoc())).model.weightsComplete).toBe(true);
    const nulls = readKeypointsOutput(JSON.stringify(nullsDoc()));
    expect(nulls.model.detectorSha256).toBeNull();
    expect(nulls.frames[0].persons[0].bbox).toBeNull();
  });

  it('keeps extra keys it does not read', () => {
    const doc = { ...requiredOnlyDoc(), quality: { anything: 1 }, extraTopLevel: true };
    expect(readKeypointsOutput(JSON.stringify(doc))).toHaveProperty('extraTopLevel', true);
  });

  const broken: [string, (d: ReturnType<typeof requiredOnlyDoc>) => unknown][] = [
    ['no model', ({ model: _m, ...rest }) => rest],
    ['no frames', ({ frames: _f, ...rest }) => rest],
    ['frames not an array', (d) => ({ ...d, frames: {} })],
    ['timestampMs a string', (d) => ({ ...d, frames: [{ ...d.frames[0], timestampMs: '0' }] })],
    ['negative timestampMs', (d) => ({ ...d, frames: [{ ...d.frames[0], timestampMs: -1 }] })],
    ['bbox with 3 numbers', (d) => ({ ...d, frames: [{ ...d.frames[0], persons: [{ ...d.frames[0].persons[0], bbox: [1, 2, 3] }] }] })],
    ['trackId a number', (d) => ({ ...d, frames: [{ ...d.frames[0], persons: [{ ...d.frames[0].persons[0], trackId: 7 }] }] })],
    ['deviceUsed outside the list', (d) => ({ ...d, model: { ...d.model, deviceUsed: 'tpu' } })],
    ['detectorSha256 not 64 hex', (d) => ({ ...d, model: { ...d.model, detectorSha256: 'xyz' } })],
    ['weightsComplete a string', (d) => ({ ...d, model: { ...d.model, weightsComplete: 'true' } })],
    ['empty modelVersion', (d) => ({ ...d, model: { ...d.model, modelVersion: '' } })],
  ];
  it.each(broken)('rejects a document with %s — an error without a code (the job ends as INFERENCE_ERROR)', (_label, mutate) => {
    let caught: unknown;
    try { readKeypointsOutput(JSON.stringify(mutate(requiredOnlyDoc()))); } catch (err) { caught = err; }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toMatch(/^keypoints output does not match the expected shape/);
    expect((caught as { code?: unknown }).code).toBeUndefined();
  });
});

describe('parseProbeDeviceOutput (P4-13)', () => {
  it('reads the two fields', () => {
    expect(parseProbeDeviceOutput('{"cudaAvailable": true, "providers": ["CUDAExecutionProvider", "CPUExecutionProvider"]}'))
      .toEqual({ cudaAvailable: true, providers: ['CUDAExecutionProvider', 'CPUExecutionProvider'] });
    expect(parseProbeDeviceOutput('{"cudaAvailable": false, "providers": ["CPUExecutionProvider"], "extra": 1}'))
      .toEqual({ cudaAvailable: false, providers: ['CPUExecutionProvider'] });
  });

  it('missing fields mean "not available"', () => {
    expect(parseProbeDeviceOutput('{}')).toEqual({ cudaAvailable: false, providers: [] });
  });

  it.each([
    ['cudaAvailable a string', '{"cudaAvailable": "true", "providers": []}'],
    ['providers not strings', '{"cudaAvailable": false, "providers": [1, 2]}'],
    ['providers an object', '{"cudaAvailable": false, "providers": {}}'],
    ['not an object', '[]'],
    ['not JSON', 'warning: something\n{"cudaAvailable": true}'],
  ])('throws on %s (the GPU probe then reports "cannot detect")', (_label, stdout) => {
    expect(() => parseProbeDeviceOutput(stdout)).toThrow();
  });
});
