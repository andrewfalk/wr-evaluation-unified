// vercel.json 응답 헤더 검사(REFACTORING_ROADMAP Phase 2 P2-97). 웹(Vercel)이 주는 모든 응답에 보안 헤더가 붙는지,
// CSP 지시문이 정한 규칙을 지키는지 본다. 서버(인트라넷)의 같은 검사는 실행 중인 서버를 대상으로 하는 scripts/verify-csp.mjs.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const vercel = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));

const CSP = 'Content-Security-Policy';
const CSP_REPORT_ONLY = 'Content-Security-Policy-Report-Only';

/** 모든 경로(`/(.*)`)에 붙는 헤더 — { 소문자 이름: { name, value } }. */
function allPathHeaders() {
  const rules = (vercel.headers ?? []).filter((r) => r.source === '/(.*)');
  expect(rules).toHaveLength(1);
  const out = {};
  for (const h of rules[0].headers) {
    const key = h.key.toLowerCase();
    expect(out[key], `헤더 ${h.key}가 두 번 있다`).toBeUndefined();
    out[key] = { name: h.key, value: h.value };
  }
  return out;
}

/** CSP 값 → { 지시문: [값…] }. 같은 지시문이 두 번 나오면 실패(브라우저는 뒤의 것을 무시한다). */
function parseCsp(value) {
  const map = {};
  for (const part of value.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/).filter(Boolean);
    if (!name) continue;
    const key = name.toLowerCase();
    expect(map[key], `지시문 ${key}가 두 번 있다`).toBeUndefined();
    map[key] = values;
  }
  return map;
}

/** 붙어 있는 CSP 헤더 하나(실제 적용 또는 기록 전용 — 둘 다 있으면 실패). */
function cspHeader() {
  const headers = allPathHeaders();
  const enforced = headers[CSP.toLowerCase()];
  const reportOnly = headers[CSP_REPORT_ONLY.toLowerCase()];
  expect(Boolean(enforced) !== Boolean(reportOnly), 'CSP 헤더는 실제 적용·기록 전용 가운데 정확히 하나').toBe(true);
  const header = enforced ?? reportOnly;
  return { reportOnly: !enforced, directives: parseCsp(header.value) };
}

// 'self' 같은 키워드와 data:·blob: 말고는 모두 외부 출처(호스트·https:·*)로 본다.
const isExternalSource = (v) => !/^'[^']+'$/.test(v) && v !== 'data:' && v !== 'blob:';

describe('vercel.json 응답 헤더', () => {
  it('모든 경로에 nosniff와 Referrer-Policy를 준다', () => {
    const headers = allPathHeaders();
    expect(headers['x-content-type-options']?.value).toBe('nosniff');
    expect(headers['referrer-policy']?.value).toBe('strict-origin-when-cross-origin');
  });

  it('CSP에 필수 지시문이 있다', () => {
    const { directives } = cspHeader();
    for (const name of [
      'default-src', 'script-src', 'script-src-attr', 'style-src', 'connect-src', 'img-src', 'font-src',
      'worker-src', 'object-src', 'base-uri', 'form-action', 'frame-ancestors',
    ]) {
      expect(directives[name], `${name} 없음`).toBeDefined();
    }
    expect(directives['default-src']).toEqual(["'self'"]);
    expect(directives['object-src']).toEqual(["'none'"]);
    expect(directives['script-src-attr']).toEqual(["'none'"]);
    expect(directives['frame-ancestors']).toEqual(["'none'"]);
    expect(directives['base-uri']).toEqual(["'self'"]);
    expect(directives['form-action']).toEqual(["'self'"]);
  });

  it("script-src에 'unsafe-inline'·'unsafe-eval'이 없다", () => {
    const { directives } = cspHeader();
    expect(directives['script-src']).not.toContain("'unsafe-inline'");
    expect(directives['script-src']).not.toContain("'unsafe-eval'");
  });

  it('script-src·connect-src는 같은 주소만(외부 출처 없음)', () => {
    const { directives } = cspHeader();
    expect(directives['script-src']).toEqual(["'self'"]);
    expect(directives['connect-src']).toEqual(["'self'"]);
  });

  it('글꼴·이미지·스타일·worker에 외부 출처가 없다(글꼴은 번들에 싣는다)', () => {
    const { directives } = cspHeader();
    for (const name of ['font-src', 'img-src', 'style-src', 'worker-src', 'default-src']) {
      expect(directives[name].filter(isExternalSource), name).toEqual([]);
    }
    expect(directives['font-src']).toEqual(["'self'", 'data:']);
  });

  it('upgrade-insecure-requests는 실제 적용 헤더에만 있다(기록 전용에서는 무시되고 경고만 낸다)', () => {
    const { reportOnly, directives } = cspHeader();
    if (reportOnly) expect(directives['upgrade-insecure-requests']).toBeUndefined();
    else expect(directives['upgrade-insecure-requests']).toEqual([]);
  });
});
