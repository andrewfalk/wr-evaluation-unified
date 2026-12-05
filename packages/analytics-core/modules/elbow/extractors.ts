// Raw extractor — elbow.assessment.burdenGradeMax 1개(§1-1). §1-1a 공통 0단계 + elbow 전용
// 우선순위(모듈 비활성 → 진단/직력 없음 → missing 필드 존재 → 정상 계산)를 구현한다.
// anyFlagged(boolean)에서 burdenGradeMax(ordinal)로 대표 변수 교체(2026-09-05 리뷰) —
// diagnosisSummaries[].burdenGrade 중 가장 심각한 등급을 case 값으로 롤업한다.
// 로직은 손목과 같은 한 벌(../upperLimb/createExtractors.ts, REFACTORING_ROADMAP Phase 4 P4-18) — 여기는 팔꿈치의
// 값(모듈 id · 정규화 · 전체 계산 · 등급 순서)을 넘기고 지금 이름 · 시그니처 그대로 내보낸다.

import type { ExtractedValue, MigrationResult } from '../../types';
import type { AnalysisPatient } from '../../migration/deterministicMigrate';
import { createUpperLimbExtractors } from '../upperLimb/createExtractors';
import { computeElbowCalc } from './derived';
import { normalizeElbowModuleData } from './legacyNormalize';
import { ELBOW_BURDEN_GRADE_ORDER } from './metadata';

const elbowExtractors = createUpperLimbExtractors({
  moduleId: 'elbow',
  normalize: normalizeElbowModuleData,
  diagnosesOf: (normalized) => normalized.elbowDiagnoses,
  compute: computeElbowCalc,
  gradeOrder: ELBOW_BURDEN_GRADE_ORDER,
});

export function extractElbowBurdenGradeMax(
  migrationResult: MigrationResult<AnalysisPatient>,
): ExtractedValue<string> {
  return elbowExtractors.burdenGradeMax(migrationResult);
}

// ── PR0-B4 Slice 8a — temporal 4개(case grain). normalizeElbowModuleData가 이미 계산해둔
// temporalSequence ?? temporalRelation 병합 결과(moduleData.temporalSequence)를 그대로 읽는다.

export function extractElbowTemporalRecentTaskChange(
  migrationResult: MigrationResult<AnalysisPatient>,
): ExtractedValue<string> {
  return elbowExtractors.temporalRecentTaskChange(migrationResult);
}

export function extractElbowTemporalTaskChangeDate(
  migrationResult: MigrationResult<AnalysisPatient>,
): ExtractedValue<string> {
  return elbowExtractors.temporalTaskChangeDate(migrationResult);
}

export function extractElbowTemporalSymptomOnsetInterval(
  migrationResult: MigrationResult<AnalysisPatient>,
): ExtractedValue<string> {
  return elbowExtractors.temporalSymptomOnsetInterval(migrationResult);
}

export function extractElbowTemporalImprovesWithRest(
  migrationResult: MigrationResult<AnalysisPatient>,
): ExtractedValue<boolean> {
  return elbowExtractors.temporalImprovesWithRest(migrationResult);
}
