// Raw extractor — wrist.assessment.burdenGradeMax 1개(§1-1). §1-1a 공통 0단계 + wrist 전용
// 우선순위(모듈 비활성 → 진단/직력 없음 → missing 필드 존재 → 정상 계산)를 구현한다.
// elbow와 동일한 이유로 burdenGradeMax(ordinal)를 처음부터 대표 변수로 채택한다(metadata.ts
// 주석 참고) — diagnosisSummaries[].burdenGrade 중 가장 심각한 등급을 case 값으로 롤업.
// 로직은 팔꿈치와 같은 한 벌(../upperLimb/createExtractors.ts, REFACTORING_ROADMAP Phase 4 P4-18) — 여기는 손목의
// 값(모듈 id · 정규화 · 전체 계산 · 등급 순서)을 넘기고 지금 이름 · 시그니처 그대로 내보낸다.

import type { ExtractedValue, MigrationResult } from '../../types';
import type { AnalysisPatient } from '../../migration/deterministicMigrate';
import { createUpperLimbExtractors } from '../upperLimb/createExtractors';
import { computeWristCalc } from './derived';
import { normalizeWristModuleData } from './legacyNormalize';
import { WRIST_BURDEN_GRADE_ORDER } from './metadata';

const wristExtractors = createUpperLimbExtractors({
  moduleId: 'wrist',
  normalize: normalizeWristModuleData,
  diagnosesOf: (normalized) => normalized.wristDiagnoses,
  compute: computeWristCalc,
  gradeOrder: WRIST_BURDEN_GRADE_ORDER,
});

export function extractWristBurdenGradeMax(
  migrationResult: MigrationResult<AnalysisPatient>,
): ExtractedValue<string> {
  return wristExtractors.burdenGradeMax(migrationResult);
}

// ── PR0-B4 Slice 8a — temporal 4개(case grain). normalizeWristModuleData가 이미 계산해둔
// temporalSequence ?? temporalRelation 병합 결과(moduleData.temporalSequence)를 그대로 읽는다.

export function extractWristTemporalRecentTaskChange(
  migrationResult: MigrationResult<AnalysisPatient>,
): ExtractedValue<string> {
  return wristExtractors.temporalRecentTaskChange(migrationResult);
}

export function extractWristTemporalTaskChangeDate(
  migrationResult: MigrationResult<AnalysisPatient>,
): ExtractedValue<string> {
  return wristExtractors.temporalTaskChangeDate(migrationResult);
}

export function extractWristTemporalSymptomOnsetInterval(
  migrationResult: MigrationResult<AnalysisPatient>,
): ExtractedValue<string> {
  return wristExtractors.temporalSymptomOnsetInterval(migrationResult);
}

export function extractWristTemporalImprovesWithRest(
  migrationResult: MigrationResult<AnalysisPatient>,
): ExtractedValue<boolean> {
  return wristExtractors.temporalImprovesWithRest(migrationResult);
}
