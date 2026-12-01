'use strict';
// electron/auditLogic.js
// EMR 감사 전송의 판단 로직(등록·승인 상태는 deviceState.js) — electron 모듈을 require하지 않아 vitest에서 바로 테스트한다(audit.js는 연결부).
// 서버 계약(server/src/routes/audit.ts): 서명 대상 = "<장치 ID>.<ts>.<nonce>.<키를 정렬한 본문 JSON>".
const crypto = require('crypto');

// 토큰 자체가 문제인 401(만료·폐기). 감사 경로가 장치 문제로 돌려주는 401(UNAUTHORIZED)은 여기에 넣지 않는다 —
// 토큰 없이 다시 보내는 것은 토큰 문제일 때만이다.
const TOKEN_EXPIRY_CODES = new Set(['TOKEN_INVALID', 'SESSION_REVOKED', 'SESSION_EXPIRED', 'USER_DISABLED']);

// 재전송 회차: 회차당 보낼 수 있는 항목 수와 요청 사이 간격, 요청 하나의 제한 시간.
// (서버는 PC마다 한 번에 300건, 그 뒤 초당 10건을 받는다 — 응답을 늦추되 거부하지 않는다.)
const RESEND_MAX_PER_ROUND = 500;
const RESEND_GAP_MS = 20;
const REQUEST_TIMEOUT_MS = 30 * 1000;
// 429에 Retry-After가 없을 때 다음 회차까지 기다리는 시간.
const DEFAULT_RETRY_AFTER_MS = 60 * 1000;
// 서버의 Retry-After가 이보다 길면 이 값까지만 기다린다(REFACTORING_ROADMAP Phase 3 E8, P3-19).
const MAX_RETRY_AFTER_MS = 30 * 60 * 1000;

/** 서버로 보내는 본문: action·outcome, 있을 때만 targetId·extra. */
function buildAuditBody(entry) {
  return {
    action:  entry.action,
    outcome: entry.outcome,
    ...(entry.targetId ? { targetId: entry.targetId } : {}),
    ...(entry.extra    ? { extra:    entry.extra    } : {}),
  };
}

/** 서명 대상 문자열(서버 audit.ts와 같은 규칙). */
function canonicalMessage(deviceId, deviceTs, deviceNonce, body) {
  const sorted = Object.fromEntries(Object.keys(body).sort().map(k => [k, body[k]]));
  return `${deviceId}.${deviceTs}.${deviceNonce}.${JSON.stringify(sorted)}`;
}

/**
 * 서명한 요청(헤더·본문 문자열). 서명·시각·nonce는 보낼 때마다 새로 만든다.
 * deps: { now(): Date, randomUUID(): string } — 테스트가 고정한다.
 */
function buildSignedAuditRequest({ entry, deviceId, privateKey, accessToken }, deps = {}) {
  const now = deps.now ?? (() => new Date());
  const randomUUID = deps.randomUUID ?? (() => crypto.randomUUID());
  const deviceTs    = now().toISOString();
  const deviceNonce = randomUUID();
  const body = buildAuditBody(entry);
  const sig = crypto.sign(null, Buffer.from(canonicalMessage(deviceId, deviceTs, deviceNonce, body), 'utf-8'), privateKey).toString('base64');
  return {
    headers: {
      'Content-Type':      'application/json',
      'X-WR-Device-Id':    deviceId,
      'X-WR-Device-Sig':   sig,
      'X-WR-Device-Ts':    deviceTs,
      'X-WR-Device-Nonce': deviceNonce,
      'X-WR-Source':       'electron-main',
      ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify(body),
  };
}

/**
 * HTTP 응답 해석: 2xx·3xx JSON → { status, data }, 4xx·5xx JSON → Error(status·code), JSON이 아니면 Error('parse error').
 * 성공이면 객체를 돌려주고 실패면 Error를 돌려준다(던지지 않는다 — 호출부가 reject한다).
 */
/** Retry-After: 초(정수) 또는 HTTP 날짜. 날짜는 지금과의 차이(지난 날짜면 0). 읽을 수 없으면 NaN. */
function parseRetryAfterSec(value, nowMs = Date.now()) {
  if (value === undefined || value === null) return NaN;
  const text = String(value).trim();
  if (/^\d+$/.test(text)) return Number(text);
  const at = Date.parse(text);
  return Number.isNaN(at) ? NaN : Math.max(0, Math.ceil((at - nowMs) / 1000));
}

function interpretHttpResponse(statusCode, rawBody, headers) {
  const retryAfter = parseRetryAfterSec(Array.isArray(headers?.['retry-after']) ? headers['retry-after'][0] : headers?.['retry-after']);
  let json;
  try {
    json = JSON.parse(rawBody);
  } catch {
    const err = new Error(`parse error HTTP ${statusCode}`);
    // 본문이 JSON이 아닌 오류 응답(프록시 등)도 상태와 Retry-After는 남긴다 — 429·413을 그대로 처리할 수 있게.
    if (statusCode >= 400) {
      err.status = statusCode;
      err.code = null;
      if (Number.isFinite(retryAfter) && retryAfter >= 0) err.retryAfterSec = retryAfter;
    }
    return err;
  }
  if (statusCode >= 400) {
    let err;
    try {
      const msg = (typeof json?.error === 'string' ? json.error : json?.error?.message) || `HTTP ${statusCode}`;
      err = new Error(msg);
    } catch {
      err = new Error(`HTTP ${statusCode}`); // 문자열로 바꿀 수 없는 메시지
    }
    err.status = statusCode;
    err.code   = json?.code ?? null;
    err.body   = json;
    if (Number.isFinite(retryAfter) && retryAfter >= 0) err.retryAfterSec = retryAfter;
    return err;
  }
  return { status: statusCode, data: json };
}

function isTokenExpiryError(err) {
  return err?.status === 401 && TOKEN_EXPIRY_CODES.has(err.code);
}

// 이 설치본의 기록 표식(서버가 이전 설치본의 기록과 구분한다 — server/src/devices/emrAuditRecord.ts).
const SHELL_AUDIT_MARKER = 2;

/**
 * EMR 동작을 시작할 때 잡아 두는 기록 시점 정보: 그때 로그인한 사용자(토큰의 sub — 없으면 비움)·시각·무작위 eventId.
 * 동작이 끝난 뒤의 기록·대기열·재전송까지 이 값을 쓴다(그사이 계정이 바뀌어도 시작한 사용자로 남는다).
 * deps: { now(): Date, randomUUID(): string, identity(token) }.
 */
function createAuditContext(token, deps = {}) {
  const now = deps.now ?? (() => new Date());
  const randomUUID = deps.randomUUID ?? (() => crypto.randomUUID());
  const identity = deps.identity ? deps.identity(token) : null;
  return {
    occurredAt: now().toISOString(),
    eventId: randomUUID(),
    ...(identity?.userId ? { actorUserId: identity.userId } : {}),
  };
}

/**
 * 감사 전송 실패의 분류(토큰 없이 한 번 더 보낸 뒤의 실패):
 *  - 'quarantine': 그 항목만의 문제(400 INVALID_BODY, 413) — 격리하고 다음 항목을 보낸다.
 *  - 'device_problem': 장치 문제 401 — 회차를 멈추고 장치 상태를 다시 묻는다.
 *  - 'stop'(기본): 429(retryAfterMs — 상한 MAX_RETRY_AFTER_MS), 5xx, 네트워크 오류·시간 초과, 403, 형식을 알 수 없는 응답 — 회차를 멈추고 항목을 남긴다.
 */
function classifySendFailure(err) {
  const status = err?.status;
  if (status === 400 && err.code === 'INVALID_BODY') return { kind: 'quarantine' };
  if (status === 413) return { kind: 'quarantine' };
  if (status === 401 && !TOKEN_EXPIRY_CODES.has(err.code)) return { kind: 'device_problem' };
  if (status === 429) {
    const asked = typeof err.retryAfterSec === 'number' ? err.retryAfterSec * 1000 : DEFAULT_RETRY_AFTER_MS;
    return { kind: 'stop', retryAfterMs: Math.min(asked, MAX_RETRY_AFTER_MS) };
  }
  return { kind: 'stop' };
}

/** 기록 시점 정보를 extra에 넣은 항목(기존 extra 값은 그대로 둔다). 항목 형식 {action, outcome, targetId?, extra?}는 그대로. */
function stampEntry(entry, context) {
  return {
    ...entry,
    extra: {
      ...(entry.extra ?? {}),
      occurredAt: context.occurredAt,
      eventId: context.eventId,
      ...(context.actorUserId ? { actorUserId: context.actorUserId } : {}),
      shellAudit: SHELL_AUDIT_MARKER,
    },
  };
}

function isStampedEntry(entry) {
  return entry?.extra?.shellAudit === SHELL_AUDIT_MARKER;
}

/** 대기열에서 나가는 항목: 이 설치본이 만든 항목에는 queued: true를 더하고, 이전 형식 항목은 손대지 않는다. */
function forQueuedSend(entry) {
  return isStampedEntry(entry) ? { ...entry, extra: { ...entry.extra, queued: true } } : entry;
}

module.exports = {
  parseRetryAfterSec,
  RESEND_MAX_PER_ROUND,
  RESEND_GAP_MS,
  REQUEST_TIMEOUT_MS,
  DEFAULT_RETRY_AFTER_MS,
  MAX_RETRY_AFTER_MS,
  classifySendFailure,
  SHELL_AUDIT_MARKER,
  createAuditContext,
  stampEntry,
  isStampedEntry,
  forQueuedSend,
  TOKEN_EXPIRY_CODES,
  buildAuditBody,
  canonicalMessage,
  buildSignedAuditRequest,
  interpretHttpResponse,
  isTokenExpiryError,
};
