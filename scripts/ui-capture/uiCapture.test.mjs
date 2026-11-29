// scripts/ui-capture/lib.mjs — 캡처 도구의 순수 부분(REFACTORING_ROADMAP Phase 2 C10 P2-89b).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AUTOSAVE_KEY, FIXED_TIME, PATIENT_SOURCES, SETTINGS_KEY, WORKSPACE_STEPS,
  buildManifest, compareManifests, formatComparison, manifestFileProblems, parseArgs, seedStorage, selectPatients, sha256, shotName,
} from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('ui-capture lib', () => {
  it('picks patients in source order, once each, and fails on a missing id', () => {
    const a = [{ id: 'x' }, { id: 'y' }];
    const b = [{ id: 'y' }, { id: 'z' }];
    expect(selectPatients([{ ids: ['y'], patients: a }, { ids: 'all', patients: b }]).map((p) => p.id)).toEqual(['y', 'z']);
    expect(() => selectPatients([{ ids: ['nope'], patients: a }])).toThrow(/nope/);
  });

  it('reads the existing fixtures: the first patient has all six modules in WORKSPACE_STEPS order', () => {
    const patients = selectPatients(PATIENT_SOURCES.map((s) => ({ ids: s.ids, patients: JSON.parse(readFileSync(path.join(ROOT, s.file), 'utf8')) })));
    expect(patients.length).toBeGreaterThan(20);
    const moduleSteps = WORKSPACE_STEPS.map(([id]) => id).filter((id) => ['elbow', 'spine', 'wrist', 'cervical', 'knee', 'shoulder'].includes(id));
    expect([...patients[0].data.activeModules].sort()).toEqual([...moduleSteps].sort());
  });

  it('seeds the theme always and the autosave only with patients', () => {
    expect(seedStorage('dark', null)).toEqual({ [SETTINGS_KEY]: '{"theme":"dark"}' });
    const seed = seedStorage('light', [{ id: 'p' }]);
    expect(JSON.parse(seed[AUTOSAVE_KEY])).toEqual({ savedAt: FIXED_TIME, patients: [{ id: 'p' }] });
  });

  it('names shots by order and rejects unsafe names', () => {
    expect(shotName(0, 'landing')).toBe('01-landing.png');
    expect(shotName(11, 'step-10-assessment')).toBe('12-step-10-assessment.png');
    expect(() => shotName(0, '../x')).toThrow();
    expect(() => shotName(0, 'Landing')).toThrow();
  });

  it('builds a manifest and compares two of them', () => {
    const shot = (theme, file, content) => ({ theme, file, sha256: sha256(Buffer.from(content)), label: file });
    const a = buildManifest({ commit: 'abc', url: 'http://localhost:4179/', shots: [shot('light', '01-a.png', '1'), shot('light', '02-b.png', '2'), shot('dark', '01-a.png', '3')] });
    expect(a.themes).toEqual(['light', 'dark']);
    expect(Object.keys(a.files)).toEqual(['light/01-a.png', 'light/02-b.png', 'dark/01-a.png']);
    const b = buildManifest({ commit: 'def', url: 'x', shots: [shot('light', '01-a.png', '1'), shot('light', '02-b.png', 'changed'), shot('dark', '03-c.png', '4')] });
    const result = compareManifests(a, b);
    expect(result).toEqual({ same: ['light/01-a.png'], different: ['light/02-b.png'], onlyA: ['dark/01-a.png'], onlyB: ['dark/03-c.png'] });
    expect(formatComparison(result).code).toBe(1);
    expect(formatComparison(compareManifests(a, a)).code).toBe(0);
    expect(formatComparison(compareManifests(a, a)).lines[0]).toMatch(/^같음 3 · 다름 0/);
  });

  it('checks a manifest against the files on disk (a stale manifest must not compare as equal)', () => {
    const files = { 'light/01-a.png': Buffer.from('1'), 'light/02-b.png': Buffer.from('2') };
    const manifest = buildManifest({ commit: 'abc', url: 'x', shots: [
      { theme: 'light', file: '01-a.png', sha256: sha256(Buffer.from('1')), label: 'a' },
      { theme: 'light', file: '02-b.png', sha256: sha256(Buffer.from('old')), label: 'b' },
      { theme: 'light', file: '03-c.png', sha256: sha256(Buffer.from('3')), label: 'c' },
    ] });
    expect(manifestFileProblems(manifest, (rel) => files[rel] ?? null)).toEqual([
      'light/02-b.png: 내용이 manifest와 다르다',
      'light/03-c.png: 파일이 없다',
    ]);
  });

  it('parses arguments', () => {
    expect(parseArgs([])).toMatchObject({ out: 'dist/ui-capture', url: null, port: 4179, themes: ['light', 'dark'] });
    expect(parseArgs(['--out', 'x', '--themes', 'dark', '--only', 'wrist', '--port', '5000'])).toMatchObject({ out: 'x', themes: ['dark'], only: 'wrist', port: 5000 });
    expect(parseArgs(['--compare', 'a', 'b']).compare).toEqual(['a', 'b']);
    expect(() => parseArgs(['--themes', 'sepia'])).toThrow(/테마/);
    expect(() => parseArgs(['--out'])).toThrow(/값이 필요/);
    expect(() => parseArgs(['--compare', 'a'])).toThrow(/값이 필요/);
    expect(() => parseArgs(['--bogus'])).toThrow(/모르는 인자/);
  });
});
