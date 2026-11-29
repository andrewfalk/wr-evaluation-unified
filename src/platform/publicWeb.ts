// 공개 웹 빌드 표식(REFACTORING_ROADMAP Phase 2 P2-97c).
//
// 공개 웹(Vercel)은 같은 주소로만 접속한다(사용자 결정 2026-11-29 — 응답 헤더의 connect-src 'self'). 그 빌드에서만
// vercel.json의 buildCommand가 `VITE_PUBLIC_WEB_BUILD=1`을 준다. 인트라넷 서버 이미지·설치본·개발 환경의 빌드에는 없다.
// detectRuntime()은 인트라넷 서버가 주는 화면도 'web'으로 보므로 이 판정에 쓸 수 없다.
// 부를 때마다 읽는다(모듈 상수로 굳히지 않는다 — 테스트에서 vi.stubEnv로 켜고 끈다).

/** 공개 웹(Vercel) 빌드인가. */
export function isPublicWebBuild(): boolean {
  return import.meta.env.VITE_PUBLIC_WEB_BUILD === '1';
}
