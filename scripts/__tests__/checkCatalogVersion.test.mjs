// scripts/check-catalog-version.mjs의 비교 규칙(P4-01) — 기준 지문 파일과 지금 지문 파일을 견준다.
import { describe, expect, it } from 'vitest';
import { compareCatalogDigests } from '../check-catalog-version.mjs';

const BASE = Object.freeze({
  catalogVersion: 'v31-knee-load-weighted-cumulative',
  metadataDigest: 'm1',
  extractionDigest: 'e1',
  extractionByPatient: { p1: 'a', p2: 'b' },
});

function next(patch) {
  return { ...BASE, extractionByPatient: { ...BASE.extractionByPatient }, ...patch };
}

describe('compareCatalogDigests', () => {
  it('바뀐 것이 없으면 통과', () => {
    expect(compareCatalogDigests(BASE, next({})).problems).toEqual([]);
  });

  it('메타데이터 지문이 바뀌었는데 버전이 그대로면 실패', () => {
    const { problems } = compareCatalogDigests(BASE, next({ metadataDigest: 'm2' }));
    expect(problems.join('\n')).toMatch(/not bumped/);
    expect(problems.join('\n')).toMatch(/metadata digest changed/);
  });

  it('기준에 있던 환자의 추출 지문이 바뀌었는데 버전이 그대로면 실패', () => {
    const { problems } = compareCatalogDigests(BASE, next({ extractionByPatient: { p1: 'a', p2: 'c' } }));
    expect(problems.join('\n')).toMatch(/extraction digest changed for patient p2/);
  });

  it('앞 번호를 올렸으면 바뀐 지문은 통과', () => {
    const result = compareCatalogDigests(BASE, next({ catalogVersion: 'v32-new', metadataDigest: 'm2', extractionByPatient: { p1: 'z', p2: 'b' } }));
    expect(result.problems).toEqual([]);
    expect(result.changes).toHaveLength(2);
  });

  it('이름만 바꾸고 앞 번호가 같으면 범프가 아니다', () => {
    const { problems } = compareCatalogDigests(BASE, next({ catalogVersion: 'v31-renamed', metadataDigest: 'm2' }));
    expect(problems.join('\n')).toMatch(/not bumped/);
  });

  it('환자를 더하기만 한 것은 범프 없이 통과', () => {
    const result = compareCatalogDigests(BASE, next({ extractionByPatient: { p1: 'a', p2: 'b', p3: 'x' } }));
    expect(result.problems).toEqual([]);
    expect(result.added).toEqual(['p3']);
  });

  it('기준에 있던 환자가 빠지면 실패(버전을 올려도)', () => {
    const { problems } = compareCatalogDigests(BASE, next({ catalogVersion: 'v32-x', extractionByPatient: { p1: 'a' } }));
    expect(problems.join('\n')).toMatch(/patient p2 was removed/);
  });

  it('앞 번호가 줄면 실패, vNN- 꼴이 아니면 실패', () => {
    expect(compareCatalogDigests(BASE, next({ catalogVersion: 'v30-old' })).problems.join('\n')).toMatch(/went down/);
    expect(compareCatalogDigests(BASE, next({ catalogVersion: 'knee' })).problems.join('\n')).toMatch(/does not start with vNN-/);
  });
});
