'use strict';
// electron/main/secrets/keyFields.js — 설정 값 안의 AI API 키 칸 이름(REFACTORING_ROADMAP Phase 3 P3-25b, 구간 B 계획 7절)
//
// 저장소 파사드(설정 읽기·쓰기)와 키 저장소(aiKeyStore)가 함께 쓴다 — 서로 부르지 않게 따로 둔다.
//   - 키가 화면으로 새는 길을 막는다: 설정을 화면에 내줄 때 키 칸·셸 전용 상태 칸을 뺀다(stripKeyFields)
//   - 설정 파일을 쓰는 모든 길은 저장돼 있던 키 칸·상태 칸을 지우지 않는다: 들어온 값의 키 칸을 버리고 저장된 것을 다시 붙인다(carryKeyFields)

/** 업체 → 설정의 키 칸(옛 형식 그대로) */
const KEY_FIELD = Object.freeze({ gemini: 'geminiApiKey', claude: 'claudeApiKey' });
/** 평문 모드의 셸 전용 상태 칸 */
const STATE_FIELD = '__shellAiKeyState';
const ALL_FIELDS = Object.freeze([...Object.values(KEY_FIELD), STATE_FIELD]);

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** 키 칸·상태 칸을 뺀 사본(객체가 아니면 그대로) */
function stripKeyFields(settings) {
  if (!isPlainObject(settings)) return settings;
  const out = { ...settings };
  for (const f of ALL_FIELDS) delete out[f];
  return out;
}

/** 들어온 값(incoming)의 키 칸·상태 칸을 버리고, 저장돼 있던 값(stored)의 것을 다시 붙인다 */
function carryKeyFields(incoming, stored) {
  if (!isPlainObject(incoming)) return incoming;
  const out = stripKeyFields(incoming);
  if (isPlainObject(stored)) for (const f of ALL_FIELDS) if (Object.prototype.hasOwnProperty.call(stored, f)) out[f] = stored[f];
  return out;
}

module.exports = { KEY_FIELD, STATE_FIELD, ALL_FIELDS, stripKeyFields, carryKeyFields };
