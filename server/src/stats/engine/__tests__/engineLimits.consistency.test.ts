// Node와 Python의 통계 엔진 상한 · 프로토콜 버전이 같은 값인지 대조한다(PR1 계획서 §1.1/§7.3/§9-item4).
// 두 값이 갈리면 "관리자가 상한을 올렸을 뿐인데 정상 요청이 PROCESS_ERROR로 죽는" 결함이 생긴다.
//
// REFACTORING_ROADMAP Phase 4, P4-08(docs/adr/0004)부터 Python(services/stats-engine/protocol.py)은 숫자를 적지 않고
// 공유 계약에서 생성한 schema/limits.json · version.json을 읽는다. 그래서 여기서는 protocol.py를 정규식으로 읽지 않고
// 생성 파일을 상수 파일(@wr/contracts/statsEngineConstants) · 서버가 내보내는 이름과 비교한다. 생성 파일이 계약과
// 같은지는 `npm run verify:engine-schema`(npm run check 단계)가 본다.
import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import * as constants from '@wr/contracts/statsEngineConstants';
import { MAX_STRING_LENGTH, MAX_TOTAL_VALUES, MAX_VALUES_PER_VARIABLE, MAX_SPLINE_CONTRAST_POINTS } from '../engineLimits';
import { ENGINE_PROTOCOL_VERSION } from '../protocol';

const schemaDir = path.resolve(__dirname, '../../../../../services/stats-engine/schema');
const readJson = (name: string) => JSON.parse(fs.readFileSync(path.join(schemaDir, name), 'utf8')) as Record<string, unknown>;

describe('stats engine limits and version <-> generated schema files (read by protocol.py)', () => {
  const limits = readJson('limits.json');
  const version = readJson('version.json');

  it('limits.json has exactly the four limits, equal to the constants file and the server names', () => {
    expect(limits).toEqual({
      MAX_VALUES_PER_VARIABLE: constants.MAX_VALUES_PER_VARIABLE,
      MAX_TOTAL_VALUES: constants.MAX_TOTAL_VALUES,
      MAX_STRING_LENGTH: constants.MAX_STRING_LENGTH,
      MAX_SPLINE_CONTRAST_POINTS: constants.MAX_SPLINE_CONTRAST_POINTS,
    });
    expect(limits).toEqual({ MAX_VALUES_PER_VARIABLE, MAX_TOTAL_VALUES, MAX_STRING_LENGTH, MAX_SPLINE_CONTRAST_POINTS });
  });

  it('version.json is the protocol version the server sends', () => {
    expect(version).toEqual({ protocolVersion: constants.STATS_ENGINE_PROTOCOL_VERSION });
    expect(version.protocolVersion).toBe(ENGINE_PROTOCOL_VERSION);
  });

  it('protocol.py reads the generated files and holds no limit numbers of its own', () => {
    const source = fs.readFileSync(path.resolve(schemaDir, '../protocol.py'), 'utf8');
    expect(source).toContain('_load_schema_file("limits.json")');
    expect(source).toContain('_load_schema_file("version.json")');
    expect(source).not.toMatch(/^\s*MAX_\w+\s*(?::\s*\w+\s*)?=\s*\d/m);
  });
});
