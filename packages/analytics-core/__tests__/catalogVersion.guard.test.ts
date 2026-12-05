// K2 카탈로그 가드(REFACTORING_ROADMAP Phase 4, P4-01).
//
// 통계 변수 카탈로그의 "모양"을 두 가지 지문으로 얼려 `catalog.digest.json`에 둔다.
//   - metadataDigest: getFullVariableCatalog() + PREDICTION_OUTCOME_SPECS +
//     PREDICTION_REVIEWED_DERIVED_PREDICTORS(Set은 정렬한 배열)의 sha256.
//   - extractionDigest: src/core/fixtures/goldenPatients.json 전 환자를 deterministicMigrate한 뒤
//     카탈로그의 모든 키를 grain에 맞는 함수로 뽑은 결과의 지문. 환자별 지문(extractionByPatient)도
//     적고, 전체 지문은 그 표의 sha256이다.
// 이 시험은 "지금 계산한 지문 = 파일의 지문"과 "파일의 버전 = CATALOG_VERSION"을 본다.
// 지문이 달라졌다면 카탈로그(메타데이터나 추출 결과)가 바뀐 것이다 — CATALOG_VERSION을 올리고
// docs/CATALOG_CHANGELOG.md에 적은 뒤 `npm run catalog:snapshot`으로 파일을 다시 만든다.
// 버전을 올리지 않고 파일만 다시 만든 경우는 `npm run verify:catalog-version`
// (scripts/check-catalog-version.mjs)이 기준 커밋과 견줘 막는다.
//
// 파일을 쓰는 길은 하나다: `npm run catalog:snapshot`이 이 시험을 WR_CATALOG_SNAPSHOT=1로 돌린다
// (같은 코드 · vitest.config.js의 같은 시간대). 지문 계산을 이 파일 밖(패키지 소스)에 두면
// noNodeApiUsage 시험에 걸리고, __tests__ 아래 다른 .ts는 시험으로 수집되므로 여기에 둔다.
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  CATALOG_VERSION,
  PREDICTION_OUTCOME_SPECS,
  PREDICTION_REVIEWED_DERIVED_PREDICTORS,
  computeRepeatedVariableValue,
  computeVariableValue,
  getFullVariableCatalog,
} from '../catalog';
import { stableStringify } from '../common';
import { deterministicMigrate } from '../migration/deterministicMigrate';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(__dirname, '..');
const DIGEST_FILE = path.join(packageRoot, 'catalog.digest.json');
const GOLDEN_PATIENTS_FILE = path.resolve(packageRoot, '..', '..', 'src', 'core', 'fixtures', 'goldenPatients.json');
// deterministicMigrate가 createdAt이 없는 기록에 쓰는 고정 시각(시험 전용 — 실행 시각과 무관하게).
const CREATED_AT_FALLBACK = '2024-01-01T00:00:00.000Z';
const WRITE_MODE = process.env.WR_CATALOG_SNAPSHOT === '1';

interface CatalogDigestFile {
  catalogVersion: string;
  metadataDigest: string;
  extractionDigest: string;
  extractionByPatient: Record<string, string>;
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

// JSON이 구별하지 못하는 값(undefined · NaN · ±Infinity · -0)을 표식 문자열로 바꿔, 추출 결과가 그런
// 값 사이에서 바뀌어도 지문이 달라지게 한다. 객체 키 순서는 stableStringify가 정렬한다.
function canonical(value: unknown): unknown {
  if (value === undefined) return '__undefined__';
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return '__NaN__';
    if (value === Infinity) return '__Infinity__';
    if (value === -Infinity) return '__-Infinity__';
    if (Object.is(value, -0)) return '__-0__';
    return value;
  }
  if (Array.isArray(value)) return value.map(canonical);
  if (value instanceof Set) return { __set__: [...value].map(canonical).sort() };
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = canonical(v);
    return out;
  }
  return value;
}

function computeMetadataDigest(): string {
  const payload = {
    catalog: getFullVariableCatalog(),
    predictionOutcomeSpecs: PREDICTION_OUTCOME_SPECS,
    predictionReviewedDerivedPredictors: [...PREDICTION_REVIEWED_DERIVED_PREDICTORS].sort(),
  };
  return sha256(stableStringify(canonical(payload)));
}

function extractAll(patient: { id: string }): Record<string, unknown> {
  const mr = deterministicMigrate(patient, { caseId: patient.id, createdAtFallbackIso: CREATED_AT_FALLBACK });
  const out: Record<string, unknown> = {};
  for (const variable of getFullVariableCatalog()) {
    try {
      out[variable.key] = variable.grain === 'case'
        ? computeVariableValue(variable.key, mr)
        : computeRepeatedVariableValue(variable.key, mr);
    } catch (error) {
      // 던진 것도 결과다(던지던 키가 값을 내기 시작해도 지문이 달라진다).
      out[variable.key] = { __threw__: error instanceof Error ? error.message : String(error) };
    }
  }
  return out;
}

function computeDigests(): CatalogDigestFile {
  const patients = JSON.parse(readFileSync(GOLDEN_PATIENTS_FILE, 'utf8')) as Array<{ id: string }>;
  const extractionByPatient: Record<string, string> = {};
  for (const patient of patients) {
    if (Object.hasOwn(extractionByPatient, patient.id)) {
      throw new Error(`goldenPatients.json에 같은 id가 두 번 있다: ${patient.id}`);
    }
    extractionByPatient[patient.id] = sha256(stableStringify(canonical(extractAll(patient))));
  }
  return {
    catalogVersion: CATALOG_VERSION,
    metadataDigest: computeMetadataDigest(),
    extractionDigest: sha256(stableStringify(extractionByPatient)),
    extractionByPatient,
  };
}

function serialize(file: CatalogDigestFile): string {
  // 키 순서를 고정한다(환자 표는 정렬) — 같은 내용이면 같은 바이트(LF · 끝 줄바꿈).
  const byPatient: Record<string, string> = {};
  for (const id of Object.keys(file.extractionByPatient).sort()) byPatient[id] = file.extractionByPatient[id];
  const ordered: CatalogDigestFile = {
    catalogVersion: file.catalogVersion,
    metadataDigest: file.metadataDigest,
    extractionDigest: file.extractionDigest,
    extractionByPatient: byPatient,
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

describe('카탈로그 가드 (catalog.digest.json)', () => {
  if (WRITE_MODE) {
    it('catalog:snapshot — 지문 파일을 다시 쓴다', () => {
      const computed = computeDigests();
      writeFileSync(DIGEST_FILE, serialize(computed), 'utf8');
      expect(readFileSync(DIGEST_FILE, 'utf8')).toBe(serialize(computed));
    });
    return;
  }

  const computed = computeDigests();
  const stored = JSON.parse(readFileSync(DIGEST_FILE, 'utf8')) as CatalogDigestFile;

  it('지문 계산은 결정적이다(두 번 계산해 같다)', () => {
    expect(computeDigests()).toEqual(computed);
  });

  it('파일의 버전 = CATALOG_VERSION', () => {
    expect(stored.catalogVersion).toBe(CATALOG_VERSION);
  });

  it('메타데이터 지문이 파일과 같다(다르면 CATALOG_VERSION을 올리고 npm run catalog:snapshot)', () => {
    expect(computed.metadataDigest).toBe(stored.metadataDigest);
  });

  it('추출 결과 지문이 환자별로 파일과 같다(다르면 CATALOG_VERSION을 올리고 npm run catalog:snapshot)', () => {
    expect(computed.extractionByPatient).toEqual(stored.extractionByPatient);
    expect(computed.extractionDigest).toBe(stored.extractionDigest);
  });

  it('파일은 catalog:snapshot이 쓴 모양 그대로다(손으로 고친 흔적 없음)', () => {
    expect(readFileSync(DIGEST_FILE, 'utf8').replace(/\r\n/g, '\n')).toBe(serialize(stored));
  });
});
