#!/usr/bin/env node
// 통계 엔진 요청 스키마 생성기(REFACTORING_ROADMAP Phase 4, P4-07).
//
//   npm run gen:engine-schema      # 계약 dist를 다시 빌드한 뒤 세 파일을 쓴다
//   npm run verify:engine-schema   # 계약 dist를 다시 빌드한 뒤 다르면 실패(npm run check는 막 빌드한 dist로 --check만)
// 스크립트를 직접 부를 때(node scripts/gen-engine-schema.mjs [--check])는 dist가 지금 계약과 같아야 한다 —
// 생성기는 소스가 아니라 @wr/contracts의 dist를 읽는다(먼저 node scripts/prebuild-shared.mjs).
//
// 공유 계약(@wr/contracts의 dist — statsEngineProtocol · statsEngineConstants)에서 services/stats-engine/schema/의
// 세 파일을 만든다. 계약을 먼저 고치고 → 이 스크립트로 다시 만들고 → --check로 확인한다(손으로 고치지 않는다).
//   - request.schema.json: 요청 봉투 6종을 계약 순서대로 `oneOf`로 묶은 JSON Schema(Draft 2020-12).
//   - limits.json: 상한 네 개(이름 = 상수 이름).
//   - version.json: 프로토콜 버전.
// 출력은 LF · 끝 줄바꿈 · 두 칸 들여쓰기 — 실행마다 같다.
//
// 후처리 규칙(toJSONSchema 출력 → 지금 protocol.py dict와 같은 꼴). 규칙은 표기만 바꾼다 — 계약이 거부하는 값을
// 받아들이게 만드는 규칙(경계 삭제 등)은 두지 않는다.
//   1. `const` · `enum`이 있는 노드에서 `type`을 뺀다(dict는 `{"const": 6}` · `{"enum": [...]}`만 쓴다).
//   2. 표식 `x-engine-integer: true` → `type: "integer"`(계약은 "정수 값인 유한한 수 + 하한"으로 검사한다).
//   3. 표식 `x-engine-max-length: n` → `maxLength: n`(계약은 코드 포인트 수로 검사한다).
//   4. 키 순서를 KEY_ORDER로 맞춘다(dict의 순서). `properties`의 필드 순서 · `required` · `enum` · `anyOf`의 순서는
//      계약 선언 순서 그대로 둔다(계약을 dict 순서로 적었다).
//   5. 봉투마다 붙는 `$schema`는 빼고, 묶은 맨 위에 한 번만 둔다.
// KEY_ORDER에 없는 키가 나오면 실패한다(변환기가 낸 새 키워드를 모르고 지나치지 않게).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod/v4';
import { ENGINE_SCHEMA_MARKERS, STATS_ENGINE_REQUEST_ENVELOPES } from '@wr/contracts/statsEngineProtocol';
import {
  MAX_SPLINE_CONTRAST_POINTS,
  MAX_STRING_LENGTH,
  MAX_TOTAL_VALUES,
  MAX_VALUES_PER_VARIABLE,
  STATS_ENGINE_PROTOCOL_VERSION,
} from '@wr/contracts/statsEngineConstants';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SCHEMA_DIR = path.join(repoRoot, 'services/stats-engine/schema');
export const JSON_SCHEMA_DIALECT = 'https://json-schema.org/draft/2020-12/schema';

// dict의 키워드 순서. 객체: type → required → additionalProperties → properties. 배열: type → minItems → maxItems → items.
export const KEY_ORDER = [
  '$schema',
  'type',
  'required',
  'additionalProperties',
  'minItems',
  'maxItems',
  'minLength',
  'maxLength',
  'minimum',
  'exclusiveMinimum',
  'maximum',
  'properties',
  'items',
  'anyOf',
  'oneOf',
  'const',
  'enum',
];

const MARKER_KEYS = new Set(Object.values(ENGINE_SCHEMA_MARKERS));

/** toJSONSchema 출력의 한 노드(와 그 아래)를 dict 꼴로 바꾼다. 새 객체를 돌려준다. */
export function normalizeNode(node, where = '$') {
  if (Array.isArray(node)) return node.map((item, i) => normalizeNode(item, `${where}[${i}]`));
  if (node === null || typeof node !== 'object') return node;

  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (MARKER_KEYS.has(key)) continue;
    if (key === 'properties') {
      // properties의 키는 필드 이름이다 — 순서는 그대로, 값만 바꾼다.
      out.properties = Object.fromEntries(Object.entries(value).map(([field, sub]) => [field, normalizeNode(sub, `${where}.properties.${field}`)]));
    } else {
      out[key] = normalizeNode(value, `${where}.${key}`);
    }
  }

  // 규칙 2 · 3 — 표식을 키워드로.
  const integerMarker = node[ENGINE_SCHEMA_MARKERS.integer];
  if (integerMarker !== undefined) {
    if (integerMarker !== true || out.type !== 'number') throw new Error(`${where}: integer marker on a non-number node`);
    out.type = 'integer';
  }
  const maxLengthMarker = node[ENGINE_SCHEMA_MARKERS.maxLength];
  if (maxLengthMarker !== undefined) {
    if (!Number.isInteger(maxLengthMarker) || out.type !== 'string' || 'maxLength' in out) {
      throw new Error(`${where}: max-length marker on a non-string node or next to maxLength`);
    }
    out.maxLength = maxLengthMarker;
  }
  // 규칙 1 — const · enum 노드의 type.
  if ('const' in out || 'enum' in out) delete out.type;

  // 규칙 4 — 키 순서.
  const unknown = Object.keys(out).filter((key) => !KEY_ORDER.includes(key));
  if (unknown.length > 0) throw new Error(`${where}: unexpected keyword(s) ${unknown.join(', ')} — add a rule to scripts/gen-engine-schema.mjs`);
  return Object.fromEntries(KEY_ORDER.filter((key) => key in out).map((key) => [key, out[key]]));
}

/** 봉투 하나를 dict 꼴 JSON Schema로(규칙 5 — 봉투의 `$schema`는 뺀다). */
export function envelopeToSchema(envelope) {
  const raw = z.toJSONSchema(envelope, { target: 'draft-2020-12' });
  if (raw.$schema !== JSON_SCHEMA_DIALECT) throw new Error(`unexpected $schema from toJSONSchema: ${raw.$schema}`);
  const { $schema: _dialect, ...rest } = raw;
  return normalizeNode(rest);
}

export function buildRequestSchema(envelopes = STATS_ENGINE_REQUEST_ENVELOPES) {
  return { $schema: JSON_SCHEMA_DIALECT, oneOf: envelopes.map((envelope) => envelopeToSchema(envelope)) };
}

const toFileText = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** 세 파일의 이름과 내용(글자 그대로). */
export function generateEngineSchemaFiles() {
  return {
    'request.schema.json': toFileText(buildRequestSchema()),
    'limits.json': toFileText({
      MAX_VALUES_PER_VARIABLE,
      MAX_TOTAL_VALUES,
      MAX_STRING_LENGTH,
      MAX_SPLINE_CONTRAST_POINTS,
    }),
    'version.json': toFileText({ protocolVersion: STATS_ENGINE_PROTOCOL_VERSION }),
  };
}

function main(argv) {
  const check = argv.includes('--check');
  const files = generateEngineSchemaFiles();
  if (!check) {
    fs.mkdirSync(SCHEMA_DIR, { recursive: true });
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(SCHEMA_DIR, name), text);
    console.log(`gen-engine-schema: wrote ${Object.keys(files).join(', ')} to ${path.relative(repoRoot, SCHEMA_DIR)}`);
    return 0;
  }
  const stale = Object.entries(files).filter(([name, text]) => {
    const file = path.join(SCHEMA_DIR, name);
    return !fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text;
  });
  if (stale.length > 0) {
    console.error(`verify:engine-schema: FAILED — ${stale.map(([name]) => name).join(', ')} differ from the contract (shared/contracts/statsEngine*.ts).`);
    console.error('  Run `npm run gen:engine-schema` (it rebuilds the contract dist first) and commit the result (do not edit the files by hand).');
    return 1;
  }
  console.log(`verify:engine-schema: OK (${Object.keys(files).length} files match the contract).`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
