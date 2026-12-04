'use strict';
// electron/main/secrets/aiKeyStore.js — 독립형의 AI API 키 저장소(REFACTORING_ROADMAP Phase 3 P3-25a, 구간 B 계획 7절 · M5)
//
// 정본:
//   - 암호화 모드: secure\secrets.enc(세대 밖 — 백업·세대 전환에 닿지 않는다). 봉투는 저장소와 같다(한 줄 JSON, safeStorage).
//   - 평문 유지 모드: settings.json의 기존 두 칸(geminiApiKey · claudeApiKey)이 정본이다 — 새 평문 파일을 만들지 않는다.
// 키마다 상태(unset 한 번도 정해진 적 없음 · set 값이 있음 · cleared 사용자가 지움)를 키 값과 **한 파일 · 한 번의 쓰기**로 적는다
// (암호화 모드는 secrets.enc 안, 평문 모드는 settings.json의 셸 전용 칸). 쓰면 되읽어 확인한다. 키 값은 화면에 내주지 않는다(상태만).
// 잠긴 저장소에서는 읽기·쓰기를 거부하고, 미해결이 있어도 허용한다(키는 세대 밖이다 — 5절 표).
// 요청 모양 · 설정 쓰기의 키 보존 · 1회 정리의 "지워도 됨"은 P3-25b-1, 암호화 모드의 키 사본 정리는 P3-25b-2.
const path = require('path');
const { createEnvelopeCodec } = require('../fs/secureStore');
const { blocked } = require('../fs/storeFacade');
const { KEY_FIELD, STATE_FIELD } = require('./keyFields');

const PROVIDERS = Object.freeze(['gemini', 'claude']);
const STATES = new Set(['unset', 'set', 'cleared']);
const MAX_KEY_LENGTH = 512;
const SECRETS_FILE = 'secrets.enc';
/** secrets.enc를 한 번이라도 만들었다는 표식(secure 안 — 잃은 secrets.enc를 빈 문서로 다시 만들지 않게, #589 검토) */
const ESTABLISHED_FILE = 'secrets.established';

/** 헤더로 들어가는 값 — 비어 있지 않고 길이 상한 · 공백·제어문자 없음(aiRequest와 같은 규칙) */
function validKey(k) {
  return typeof k === 'string' && k.length > 0 && k.length <= MAX_KEY_LENGTH && ![...k].some((ch) => ch <= ' ' || ch === '\u007f');
}
function assertProvider(p) {
  if (!PROVIDERS.includes(p)) throw blocked('bad_provider');
}
const emptyDoc = () => ({ v: 1, keys: { gemini: { state: 'unset' }, claude: { state: 'unset' } } });

/** secrets.enc의 내용이 모양에 맞는가 — 아니면 읽지 못함 */
function normalizeDoc(d) {
  if (!d || d.v !== 1 || !d.keys || typeof d.keys !== 'object') return null;
  const out = emptyDoc();
  for (const p of PROVIDERS) {
    const k = d.keys[p];
    if (k === undefined) continue;
    if (!k || !STATES.has(k.state)) return null;
    if (k.state === 'set' && !validKey(k.value)) return null;
    out.keys[p] = k.state === 'set' ? { state: 'set', value: k.value } : { state: k.state };
  }
  return out;
}

/**
 * @param {{
 *   getFacade: () => object,                    지금 저장소 파사드(모드 · 평문 모드의 설정 원본 읽기·쓰기)
 *   state: { paths: { secureDir: string } }, atomic: object,
 *   encryptString: (text: string) => Buffer, decryptString: (buf: Buffer) => string,
 * }} o
 */
function createAiKeyStore({ getFacade, state, atomic, encryptString, decryptString }) {
  const codec = createEnvelopeCodec({ encryptString, decryptString });
  const file = () => path.join(state.paths.secureDir, SECRETS_FILE);
  const marker = () => path.join(state.paths.secureDir, ESTABLISHED_FILE);
  const established = () => atomic.readStrict(marker()).state !== 'absent';

  function mode() {
    const m = getFacade().mode;
    if (m === 'locked') throw blocked('locked');
    return m;
  }

  function readEncrypted() {
    const r = atomic.readStrict(file());
    // 아직 없다 — 평문 모드에서 암호화로 넘어온 PC면 이전 때 복사된 settings.enc의 키 칸과 상태 칸을 원천으로 이어받는다
    // (localStorage는 보지 않는다 — 7절). 평문에서 정한 set·cleared가 unset으로 돌아가지 않게(#587 검토)
    if (r.state === 'absent') {
      // 한 번 만든 뒤 사라졌다 — 이어받기(빈 문서·settings.enc)로 대신하지 않고 읽기 실패로 둔다(키가 든 옛 사본을 지우지 않게)
      if (established()) throw blocked('secrets_missing');
      return docFromSettings();
    }
    if (r.state !== 'ok') throw blocked('secrets_unreadable');
    const d = codec.decode(r.data);
    if (!d.ok) throw blocked('secrets_unreadable');
    let parsed;
    try { parsed = JSON.parse(d.text); } catch { throw blocked('secrets_unreadable'); }
    const doc = normalizeDoc(parsed);
    if (!doc) throw blocked('secrets_unreadable');
    return doc;
  }
  function writeEncrypted(doc0) {
    const doc = { v: 1, keys: Object.fromEntries(PROVIDERS.map((p) => [p, doc0.keys[p].state === 'set' ? { state: 'set', value: doc0.keys[p].value } : { state: doc0.keys[p].state }])) };
    atomic.ensureDir(state.paths.secureDir);
    atomic.writeAtomic(file(), codec.encodeText(JSON.stringify(doc)));
    if (JSON.stringify(readEncrypted()) !== JSON.stringify(doc)) throw blocked('verify_failed');
    // 표식은 파일을 쓰고 되읽어 확인한 뒤에(U5): 먼저 쓰면 한 번의 쓰기 실패가 "만든 뒤 사라짐"(secrets_missing)으로 굳는다. 키 사본
    // 정리(runCleanup)는 표식을 확인한 뒤에만 사본을 지운다(아래 ensureMarker — 표식 전에 끊겨도 지워진 사본은 없다)
    ensureMarker();
  }
  /** 표식(키 저장소를 한 번 만들었음) — 없으면 쓴다. secrets.enc가 읽힌 뒤에만 부른다 */
  function ensureMarker() {
    if (!established()) atomic.writeAtomic(marker(), `${JSON.stringify({ v: 1 })}\n`);
  }

  /**
   * 설정 원본(평문 모드는 settings.json, 암호화 모드는 settings.enc)의 두 칸과 셸 전용 상태 칸 → 문서. 상태 칸이 없으면 unset(값이
   * 있어도 — 아직 1회 정리 전)
   */
  function docFromSettings() {
    const s = getFacade().readSettingsRaw() ?? {};
    const st = s[STATE_FIELD] && typeof s[STATE_FIELD] === 'object' ? s[STATE_FIELD] : {};
    const doc = emptyDoc();
    for (const p of PROVIDERS) {
      const value = typeof s[KEY_FIELD[p]] === 'string' && s[KEY_FIELD[p]] ? s[KEY_FIELD[p]] : undefined;
      const stateOf = STATES.has(st[p]) ? st[p] : 'unset';
      doc.keys[p] = stateOf === 'set' && value ? { state: 'set', value } : stateOf === 'set' ? { state: 'unset' } : { state: stateOf, ...(value ? { fileValue: value } : {}) };
    }
    return doc;
  }
  /** 평문 모드: 키 값과 상태를 설정 파일 한 번의 쓰기로(다른 칸은 그대로) */
  function writePlain(doc) {
    const facade = getFacade();
    const s = facade.readSettingsRaw() ?? {};
    const next = { ...s, [STATE_FIELD]: Object.fromEntries(PROVIDERS.map((p) => [p, doc.keys[p].state])) };
    for (const p of PROVIDERS) {
      if (doc.keys[p].state === 'set') next[KEY_FIELD[p]] = doc.keys[p].value;
      else if (doc.keys[p].state === 'cleared') delete next[KEY_FIELD[p]];
    }
    facade.writeSettingsRaw(next);
    const back = docFromSettings();
    for (const p of PROVIDERS) {
      if (back.keys[p].state !== doc.keys[p].state || (doc.keys[p].state === 'set' && back.keys[p].value !== doc.keys[p].value)) throw blocked('verify_failed');
    }
  }

  const load = () => (mode() === 'encrypted' ? readEncrypted() : docFromSettings());
  const save = (doc) => (mode() === 'encrypted' ? writeEncrypted(doc) : writePlain(doc));
  /** 키를 정하거나 지운 쓰기의 재부팅 확인 기록(localStorage 사본을 지워도 되는지 — 원칙 4, P3-25b) */
  const durabilityKey = (p) => `secrets/${p}`;
  const startDurability = (providers) => { for (const p of providers) getFacade().startDurability(durabilityKey(p)); };
  const statesOf = (doc) => Object.fromEntries(PROVIDERS.map((p) => [p, { state: doc.keys[p].state }]));

  /** 설정 원본의 키 값(평문 모드 settings.json · 암호화 모드 settings.enc — 정리 전 사본) */
  function fileValues() {
    const s = getFacade().readSettingsRaw() ?? {};
    return Object.fromEntries(PROVIDERS.map((p) => [p, s[KEY_FIELD[p]]]));
  }
  /** secrets.enc가 있고 읽히는가(키가 든 옛 설정 사본을 지워도 되는지 — 지연 삭제함 정리가 부른다) */
  function secretsReadable() {
    try {
      const r = atomic.readStrict(file());
      if (r.state !== 'ok') return false;
      return !!normalizeDoc(JSON.parse(codec.decode(r.data).text ?? 'null'));
    } catch {
      return false;
    }
  }
  /** 두 키 모두 정리됐는가(7절 정의): 상태 set·cleared이고 (암호화 모드면) secrets.enc에 쓰였다 · 또는 unset이고 localStorage·설정 파일 모두 값이 없다 */
  function settled(doc, local, files, secretsWritten) {
    return PROVIDERS.every((p) => {
      const st = doc.keys[p].state;
      if (st === 'set' || st === 'cleared') return secretsWritten;
      return !validKey(local?.[p]) && !validKey(files[p]);
    });
  }

  return {
    /**
     * 키 저장소를 읽지 못할 때(secrets_missing — 한 번 만든 secrets.enc가 사라짐 · secrets_unreadable — 풀리지 않음) 비우고 다시 시작한다
     * (P3-25b-2 넘김 — 사용자가 셸 확인 창에서 고른 뒤). 읽지 못한 파일은 지우지 않고 옆으로 옮긴다. 두 키는 unset이 된다 — 다시 입력한다.
     * 읽히는 저장소는 건드리지 않는다(not_unreadable). 암호화 모드에서만.
     */
    resetUnreadable(now = Date.now()) {
      if (mode() !== 'encrypted') throw blocked('not_encrypted');
      try {
        readEncrypted();
        throw blocked('not_unreadable');
      } catch (err) {
        if (err?.code !== 'STORE_BLOCKED' || (err.blockCode !== 'secrets_missing' && err.blockCode !== 'secrets_unreadable')) throw err;
      }
      if (atomic.readStrict(file()).state !== 'absent') atomic.moveAside(file(), path.join(state.paths.secureDir, `${SECRETS_FILE}.unreadable-${now}`));
      writeEncrypted(emptyDoc());
      startDurability(PROVIDERS);
      return { ok: true };
    },
    /** 저장됨 여부만(값은 내주지 않는다). 잠겼으면 available:false, 읽지 못하면 unreadable(빈 키로 숨기지 않는다) */
    status() {
      const m = getFacade().mode;
      if (m === 'locked') return { available: false, reason: 'locked' };
      try {
        return { available: true, mode: m, keys: statesOf(load()) };
      } catch (err) {
        if (err?.code === 'STORE_BLOCKED') return { available: true, mode: m, unreadable: true, reason: err.blockCode };
        throw err;
      }
    },
    /** 키를 정한다(상태 set) */
    set(provider, key) {
      assertProvider(provider);
      if (!validKey(key)) throw blocked('bad_key');
      const doc = load();
      doc.keys[provider] = { state: 'set', value: key };
      // 재부팅 확인 기록을 쓰기 **전에** 새로 시작한다 — 그 사이에 끊겨도 옛 쓰기의 "확인됨"이 새 값에 붙지 않는다(#588 검토)
      startDurability([provider]);
      save(doc);
    },
    /** 키를 지운다(상태 cleared — 1회 정리가 옛 값을 다시 들이지 않는다) */
    clear(provider) {
      assertProvider(provider);
      const doc = load();
      doc.keys[provider] = { state: 'cleared' };
      startDurability([provider]);
      save(doc);
    },
    /**
     * 옛 평문 키 들이기(7절 1회 정리의 셸 쪽): 상태가 unset인 키에 한해 비어 있지 않은 값을 고른다 — 화면이 넘긴 localStorage 값이
     * 먼저, 없으면 설정 파일의 값(평문 모드는 settings.json, 암호화 모드는 이전 때 복사된 settings.enc). 고른 값과 상태 set을 한 번의
     * 쓰기로 저장하고 되읽어 확인한다. 상태가 set·cleared인 키는 덮지 않는다. 빈 값은 다른 쪽의 키를 지우지 않는다.
     * localStorage 사본: removable(저장된 값과 같고 재부팅 확인 뒤) · leftover(정해진 키와 다르거나 지운 키 — 덮지 않고 알림).
     * @param {{ gemini?: string, claude?: string }} local
     * @returns {{ adopted: string[], keys: object, removable: string[], leftover: string[] }}
     */
    adoptLegacy(local) {
      const m = mode();
      const doc = load();
      let fileValues = {};
      if (m === 'encrypted') {
        const s = getFacade().readSettingsRaw() ?? {};
        fileValues = Object.fromEntries(PROVIDERS.map((p) => [p, s[KEY_FIELD[p]]]));
      } else {
        fileValues = Object.fromEntries(PROVIDERS.map((p) => [p, doc.keys[p].fileValue]));
      }
      const adopted = [];
      for (const p of PROVIDERS) {
        if (doc.keys[p].state !== 'unset') continue;
        const pick = validKey(local?.[p]) ? local[p] : validKey(fileValues[p]) ? fileValues[p] : null;
        if (!pick) continue;
        doc.keys[p] = { state: 'set', value: pick };
        adopted.push(p);
      }
      for (const p of PROVIDERS) delete doc.keys[p].fileValue;
      if (adopted.length) { startDurability(adopted); save(doc); }
      // 화면의 localStorage 사본: 저장된 값과 같고 그 쓰기의 재부팅이 확인됐으면 지워도 된다(원칙 4). 정해진 키와 다른 값이 남았거나
      // 사용자가 지운 키의 값이 남았으면 덮지 않고 알린다(leftover — 사용자가 [그 키로 바꾸기]·[버리기]를 고른다, 7절)
      const removable = [];
      const leftover = [];
      for (const p of PROVIDERS) {
        if (!validKey(local?.[p])) continue;
        const k = doc.keys[p];
        if (k.state === 'set' && k.value === local[p]) { if (getFacade().durabilityConfirmed(durabilityKey(p))) removable.push(p); } else if (k.state === 'set' || k.state === 'cleared') leftover.push(p);
      }
      return { adopted, keys: statesOf(doc), removable, leftover };
    },
    secretsReadable,
    /**
     * 키 정리가 끝났는가(7절 — 백업 가져오기·되돌리기의 조건, P3-27b가 쓴다). local: 화면의 localStorage 값. 평문 모드는 파일이 정본이라
     * secrets.enc 조건이 없다.
     */
    cleanupDone(local) {
      const m = mode();
      const doc = load();
      return settled(doc, local ?? {}, fileValues(), m === 'plain' || atomic.readStrict(file()).state === 'ok');
    },
    /**
     * 암호화 모드에서 키 사본 정리(P3-25b-2): 두 키가 정리됐으면(localStorage는 보지 않는다 — 설정 파일 기준) secrets.enc를 확정하고
     * (이어받은 상태뿐이면 지금 쓴다) → settings.enc · 보관 settings.json · 떼어 둔 폴더의 평문 settings.json에서 키 칸을 지운다.
     * 평문 모드는 하지 않는다. 실패는 던지지 않고 사유로(다음 주기에 다시).
     */
    runCleanup() {
      try {
        if (mode() !== 'encrypted') return { done: false, reason: 'not_encrypted' };
        const doc = load();
        const files = fileValues();
        const written = atomic.readStrict(file()).state === 'ok';
        // 설정 파일 기준 정리: unset인데 설정 파일에 아직 값이 있으면(1회 정리 전) 하지 않는다
        if (!PROVIDERS.every((p) => doc.keys[p].state !== 'unset' || !validKey(files[p]))) return { done: false, reason: 'not_settled' };
        if (!written) writeEncrypted(doc); // 이어받은 상태를 secrets.enc로 확정한 뒤에만 settings.enc의 상태 칸을 지운다
        // secrets.enc는 있는데 표식이 없으면(첫 쓰기 뒤 표식 전에 끊김) 사본을 지우기 전에 표식을 확정한다 — 그 뒤 secrets.enc가 사라지면
        // 빈 문서로 다시 만들지 않고 secrets_missing으로 막힌다(#600 검토). doc은 방금 secrets.enc에서 읽은 것이다
        else ensureMarker();
        const f = getFacade();
        // 떼어 둔 폴더의 키 칸은 그 업체의 키가 지금 정해졌거나 사용자가 지운 것만 지운다(U5 — 그 사본이 유일할 수 있다)
        const settledProviders = PROVIDERS.filter((p) => doc.keys[p].state === 'set' || doc.keys[p].state === 'cleared');
        return { done: true, settings: f.stripSettingsKeyFields(), archive: f.stripArchiveSettingsKeys(), detached: f.stripDetachedSettingsKeys(settledProviders) };
      } catch (err) {
        return { done: false, reason: err?.blockCode || err?.code || 'error' };
      }
    },
    /** 셸 안에서만: AI 호출에 쓸 키(P3-25b가 부른다). 없으면 null, 읽지 못하면 던진다 */
    getKey(provider) {
      assertProvider(provider);
      const k = load().keys[provider];
      return k.state === 'set' ? k.value : null;
    },
  };
}

module.exports = { createAiKeyStore, PROVIDERS, KEY_FIELD, STATE_FIELD, SECRETS_FILE, ESTABLISHED_FILE, validKey };
