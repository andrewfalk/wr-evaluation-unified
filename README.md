# 직업성 질환 통합 평가 시스템 (wr-evaluation-unified)

> **Version:** 7.3.6 | **Status:** 인트라넷 운영 중 · **Phase 4 종료 릴리스 7.3.6 — 서버 전용(설치본은 7.3.5 그대로): 통계 엔진이 요청 구조·입력 상한·프로토콜 버전을 계약에서 생성한 스키마 파일로 읽음·영상 분석 요청의 분석 프로필과 추론 결과 모양 검사·Python 쪽 실행 인자 범위와 통계 엔진 입력 크기 검사·비밀번호 해시 라이브러리 bcrypt 6(기존 비밀번호 그대로)·팔꿈치·손목 계산 코드 한 벌로 정리(결과 같음) (DB 마이그레이션 없음, 화면 변화 없음, Electron 설치본 교체 불필요 — 7.3.5 서버에서 올린다)** · **Phase 3 종료 릴리스 7.3.5 — 서버 + 설치본 두 종류: 독립형 설치본의 저장본(환자 데이터·설정·사용자 프리셋)과 AI API 키를 Windows 사용자 계정에 묶인 암호화로 저장(첫 실행 때 옛 데이터를 옮기고 원본은 14일 보관)·비밀번호 백업 파일 내보내기·가져오기·되돌리기·설정 화면의 저장 보안과 백업 + 인트라넷 이관이 암호화된 독립형 데이터도 읽고 하나라도 읽지 못하면 전체를 멈춤(서버 화면은 옛 설치본이면 "설치본 업데이트" 안내) (DB 마이그레이션 없음, 서버 코드 그대로·화면만 바뀜, Electron 설치본 교체 필요 — 서버를 먼저 올린다)** · **Phase 3 중간 릴리스 7.3.4 — 설치본 릴리스(서버는 7.3.3 그대로): 두 번 실행하면 기존 창이 앞으로·EMR 연동 프로그램에 환자 정보를 넘기는 방식(결과·문구 불변)·감사 기록 재전송 대기 상한 30분과 대기열 쓰기 보강·설치본은 설치 파일의 빌드 종류만 따름·설치 파일 축소 + 설치본 구조 정리(`electron/main.js` 1,422 → 111줄, 동작 불변) + 독립형 설치본에 Phase 2 화면 변경이 처음 나감 (DB 마이그레이션 없음, 서버 재시작 없음, Electron 설치본 교체 필요)** · **Phase 2 종료 릴리스 7.3.3 — 화면 글꼴 번들(Pretendard·IBM Plex Mono)·다크 모드 가독성·통계/영상/관리자/프리셋 창 지연 로딩 + 소견서와 EMR 4번 칸 문구 통일(부위 순서 = 평가 부위 선택 순서)·직력 표기 통일 + 로컬 모드 데이터 삭제(설정 창) + 관리자 콘솔·설정·일괄 가져오기·프리셋·EMR 추출 알림 동작 맞춤 + 서버 EMR 감사 기록 중복 거르기·호스트 Caddy `-Reconfigure` 템플릿 반영 + 화면 코드 구조 정리(모듈 서술·매니페스트·큰 화면 쪼개기·스타일 조각·TS 57.9%) (DB 마이그레이션 없음, Electron 설치본 교체 불필요)** · **EMR 감사 기록 수정 7.3.2 — 서버가 서명으로 PC(장치 키)를 찾아 EMR 감사 기록을 받는다(이전 설치본 7.1.4도 서버만 올리면 기록), 장치 승인은 PC 단위·한 PC는 한 기관(같은 기관 사용자는 승인된 PC에서 추가 승인 없이, 행위자는 로그인한 사람), 해지는 PC 전체, 이전 설치본 기록의 "옛 설치본·행위자 불확실·몰아서 전송" 표시, 관리자 콘솔 비고 열·같은 PC 표시 + 인트라넷 설치본 7.3.2(승인 상태를 기관에 묶음·해지 반영·동작 시작 때의 사용자·시각 기록·재전송 정책) + 컨테이너 로그 크기 제한·자동 백업 한국 시간 02:00 (DB 마이그레이션 없음, Electron 설치본 교체 필요, `release/7.3.2`에서 만든다)** · **클라이언트 리팩터링 1차 7.3.1 — 화면 코드 구조 정리(플랫폼 어댑터·요청 계층·환자 목록 이름 붙은 전이·동기화 엔진, App 1,004줄 → `src/app/App.tsx` 97줄, 동작 불변) + 기다리는 동안 바뀐 최신 목록을 보존하는 동작 수정 7건(삭제 대기·EMR 추출·평가일자 자동 설정·동기화가 꺼지는 순간의 저장 응답·일괄 가져오기·반복 요청·로컬 전환 직후의 토큰 갱신 알림) + 정적 파일 캐시 헤더·일괄입력 지연 로딩(7.3.0 대비 새 DB 마이그레이션 없음 — 7.2.0에서 바로 올리면 7.3.0의 0042·DB 계정 분리가 함께 적용, Electron 설치본 교체 불필요)** · **서버 리팩터링 2차 7.3.0 — `patient_records` 쓰기 1곳으로 수렴(동작 불변)·큐 namespace(마이그레이션 0042)·정상 종료와 JSON 접근 로그·Node 22 + DB 역할 분리(앱은 `wr_app`, 1회성 `migrate` 서비스가 `up`마다 역할·마이그레이션·권한 준비, 감사 로그는 INSERT만)·분석 Python 프로세스에 서버 비밀값 미전달·compose 비밀번호 필수·마이그레이션 체크섬 enforce (`.env.production`에 비밀번호 2종 추가, Electron 설치본 교체 불필요)** · **서버 리팩터링 1차 7.2.0 — 중앙 오류 처리·config 기동 검증·인가 조합·라우트와 통계 코드 분할(동작 불변, 골든 테스트로 고정) + 보안 강화(로그인 ID별 실패 잠금·세션 절대 12시간/유휴 24시간·가입 요청 항상 202·경로별 본문 한도·JWT/비밀키 검사·EMR 감사 nonce) + 마이그레이션 체크섬(DB 마이그레이션 0038~0041, Electron 설치본 교체 불필요)** · **운영 패치 7.1.6 — 호스트 Caddy(Windows 서비스 `wr-caddy`) 시범 설치·8443 전환·롤백·앱 포트 반영 도구(`caddy-host/`, caddy.exe 2.11.7 고정)와 운영 절차(접속자 실제 IP 기록 2·3단계 준비 — 업데이트 자체는 접속 방식 불변) + 호스트 CA 사본 백업(`backup-caddy-ca -SourceDir`)·설치본 검증 스택 수용 시험(DB 마이그레이션 없음, Electron 설치본 교체 불필요)** · **운영 패치 7.1.5 — 앱을 127.0.0.1 루프백에만 게시(접속자 실제 IP 보존 1단계, 접속 방식 불변) + 기동 전 게시 점검·Caddy 내부 CA 키 백업·설치본 검증 스택 스크립트(DB 마이그레이션 없음, Electron 설치본 교체 불필요)** · **보안 핫픽스 7.1.4 — 워크스페이스 저장의 담당의·revision·편집 락 검사 + 임시 비밀번호 계정의 전체 API 차단 + Electron IPC·권한·내비게이션 가드 + AI 3경로 비식별 구조화 입력(웹은 Origin·토큰·Upstash 속도 제한) + 업데이트 피드 Ed25519 서명(셸이 서명 검증 후에만 다운로드, 패키징에 서명 단계) + `/api` no-store + multer 2.x·xlsx 0.20.3(DB 마이그레이션 없음, Electron 설치본 교체 필요)** · **제한 데이터 열람 권한자의 소수 셀 제한 해제를 회귀·이변량·상관행렬·예측으로 확장(상관행렬·예측은 실행 시 해제본 저장, DB 마이그레이션 0037) + 예측 추정 불가 시 완전사례 기준 인원 표시** · **무릎 노출 변수 4종(쪼그려앉기 분/일·시간, 중량물 kg/일·톤)을 직업력 단순합에서 직력 기간 가중평균·누적으로 개편 + 대표 직종명을 상병(disease) grain에서 선택 + 제한 데이터 열람 권한자에게 기술통계 소수 셀 제한 응답 시점 해제(DB 마이그레이션 0036, 카탈로그 v31)** · **직력별 "신체부담평가 미포함" 선택(직력 카드 포함/미포함 라디오, 모듈 평가·결과·통계의 신체부담 변수에서 제외, 직업력 출력에는 맨 끝에 표기) · EMR·엑셀 확인 상병은 종합소견에서 "확인"으로 입력한 상병만 내보내기 · 범주형 소수 범주 "기타" 병합 + 원본 범주 빈도 · 원본 히스토그램 경계를 보기 좋은 값으로 정렬(DB 마이그레이션 0035, 카탈로그 v29)** · **통계 히스토그램 양 끝 소수 구간 병합 + 권한자 원본 히스토그램(권한 표시명 "제한 데이터 열람", DB 마이그레이션 0034)** · **통계분석 워크벤치 도입(인트라넷 전용·기본 비활성 `STATS_WORKBENCH_ENABLED`)** — 기술통계·Table 1 층화·이변량 8종·상관행렬·회귀(OLS/이분 로지스틱, 진단·spline·interaction)·예측(L2 로지스틱) + 차트, 소수 셀 억제·차분 방지 공개통제, 비동기 실행 큐, 통합 카탈로그 85개 변수(case/job/disease grain), 서버가 데이터셋을 조립하는 `@wr/analytics-core` 공유 계산 패키지, Python 통계 엔진(별도 venv) · capability 권한(기본 3종 전원 허용, 제한 행데이터 필드만 grant) + 관리자 콘솔 "통계 권한" 탭 · 환자 완료시각 서버 재검증 추적 · DB 마이그레이션 0028~0033 · 상병 입력 진단명 잘림 수정 · 등록 마법사 필수값 안내 · 평가 시점 나이를 만 나이(재해일자 기준)로 정정 · 영상 분석 UI 가독성 개선 · 무릎 관절염 상병(M17 하위코드 전체·슬관절/관절염 표기)에서 K-L Grade 입력창이 숨던 문제 수정 · 손목 영상분석 timeout 오분류(DEADLINE_EXCEEDED) 수정 + dev 서버 포트 충돌 가드 · 영상분석 flat 참고 후보(무릎 비틀림·어깨/팔꿈치 반복·손목 반복/각도)에 골격 검수·"왜 이 값?" 근거 패널 배선 + Left/Right 반복시간 근거 패널 환산식 오류 수정 · 비담당 환자 조회 시 막혀 있던 조회 전용 토글(종합평가 그룹/개별 카드 전환·상병 칩 이동, 척추/경추 작업 목록 선택·직력 탭·MDDM/전신진동 탭, 영상분석 근거 패널 등) 상호작용 수정 · Electron 셸 자동 업데이트(electron-updater) 도입 — 관리자 on/off 스위치 + canary 채널, 평상시 휴면(트랙 2) · 종합소견 직접 편집 오버라이드(자동 생성 문장을 의사가 다듬어 EMR 전송) · 특이 사항 메모 개편(구 복귀 고려사항, EMR 전송 제외) · 락 취득/상실 직후 모듈 편집 가드 stale 클로저 수정 · 인증 부팅 시 무한 루프(자기영속 401 재시도) 수정 · 환자 등록일 표시 KST 타임존 버그 수정 · 등록번호 "유령 충돌" 해소 + 생년월일 정정 경로(정정 API·고아 person 해제·데드락 재시도) · 종합소견 그룹 형식 미리보기를 개별 형식과 통일 · zod record 타입 optional 처리에 맞춘 테스트 정리 · Electron 종료 후 로그인 유지 문제 + 서버 세션(logout/refresh) 동시성 경쟁조건 수정 · 환자 단위 편집 락(TTL lease lock, LOCK_ENFORCEMENT_MODE 롤아웃) 구현 · 경추/팔꿈치/손목 모듈 저장 무한루프 수정(stableStringify) · 경추 모듈 부담 작업 0건 시 완료 배지 오판정 수정 · 종합소견 미리보기 그룹/개별 탭 명칭 정리 + 토글 연동 자동전환 + 낮음 사유 그룹 제목 구분 표시 + 손목/팔꿈치 직업별 요약 가독성 개선 · 종합평가 패턴 그룹화(상병 50건↑ 우/좌 일괄 처리) + EMR byte 절감 + K-L/Ellman 조건부 표시 · 손목/팔꿈치 BK유형 그룹 합류 시 진단별 저장값 자동 동기화 수정 · 환자 목록 의사별 필터 + 비담당 환자 열람성(복사/스크롤) 개선 · EMR 디바이스 등록 rate-limit 자기악순환 방지 · EMR 추출(재해일자별 신청건 매칭·성별 자동입력)/직접입력 개선 · 일괄입력 빈 양식 상시 제공 · M4 영상분석 시범 운영(참고용, 미검증 배너 — 어깨 반복 시간합 계산기 + 공정별 값 표시 추가, 상세는 [docs/VIDEO_ANALYSIS_IMPLEMENTATION_PLAN.md](docs/VIDEO_ANALYSIS_IMPLEMENTATION_PLAN.md))

직업환경의학 전문의가 **업무상 질병 인정 여부를 판단**할 때 사용하는 통합 평가 도구.
무릎(슬관절), 척추(요추 MDDM(BK2108) + 전신진동 BK2110), 경추(목 BK2109), 팔꿈치(주관절 BK2101/2103/2105/2106), 어깨(견관절 BK2117), 손목(수관절 BK2113/2101/2103/2106) 평가를 지원하며, 향후 고관절 등을 플러그인 형태로 확장할 수 있다. 인트라넷 모드에서는 서버에 누적된 평가 데이터를 연구용으로 집계·분석하는 **통계분석 워크벤치**(v7.0.0)도 제공한다.

**3가지 배포 형태 지원:**
- **웹 (Vercel/Standalone)**: 개인 사용자가 브라우저에서 사용 — localStorage 기반(설정 창의 "이 브라우저에 저장된 데이터 삭제"로 그 브라우저의 환자 데이터·설정·프리셋을 한 번에 지운다)
- **데스크톱 (Electron Standalone)**: 단일 PC 설치 — 파일 시스템 기반
- **병원 인트라넷 (Electron + 서버)**: 다중 사용자 + 서버 DB + 감사 로그 + 백업 (v5.0.0 신규)

## 기술 스택

### 프론트엔드 / 클라이언트

| 영역 | 기술 |
|------|------|
| 프론트엔드 | React 18, CSS Variables (다크모드 지원) |
| 빌드 | Vite 5 |
| 데스크톱 | Electron 22 + electron-builder (NSIS) |
| 웹 배포 | Vercel (서버리스) |
| AI | Google Gemini API (기본) + Claude API (Vercel 서버리스 / Electron IPC) |
| 내보내기 | xlsx (엑셀), jszip |
| 폰트 | Pretendard(가변) + IBM Plex Mono(통계 숫자·코드 칸) — 번들에 실음(자체 호스팅, OFL — `THIRD_PARTY_NOTICES.md`) |

### 백엔드 / 인프라 (인트라넷 모드, v5.0.0)

| 영역 | 기술 |
|------|------|
| API 서버 | Node.js 22 + TypeScript + Express |
| 데이터베이스 | PostgreSQL 16 (감사 로그 파티셔닝 포함) |
| 리버스 프록시 / HTTPS | Caddy 2 (내부 CA 자동 발급) |
| 컨테이너 | Docker Compose v2.17+ (profile 기반 backup 분리) |
| 백업 | pg_dump + GPG 암호화 (cron 자동 실행) |
| 백업 모니터링 | 별도 컨테이너 (stale 감지, alert 생성) |
| 인증 | JWT (access + refresh) + bcrypt, must_change_password 정책 |
| 감사 로그 | Ed25519 서명 (Electron 디바이스 키페어), append-only 파티션 |
| 디바이스 관리 | 인트라넷 PC 등록/승인 (admin 콘솔) |
| 통계 엔진 (v7.0.0) | Python 3 subprocess (app 이미지 내 별도 venv `/opt/stats-venv`: numpy 1.26.4 · scipy 1.13.0 · statsmodels 0.14.2 · pandas 2.2.3) — 별도 컨테이너 없음, 동시 실행 1건 |
| 공유 계산 패키지 (v7.0.0) | `@wr/analytics-core` (`packages/analytics-core`, TypeScript) — 6개 평가 모듈의 계산·변수 추출을 클라이언트와 서버가 같은 코드로 import |
| 권한 (v7.0.0) | capability 모델 (`capabilities` + `user_capability_grants`) — 기본 허용 권한 ∪ 유효 grant |
| 테스트 | Vitest (server/) + Vitest (renderer/, node 환경 기본 + jsdom·@testing-library/react·user-event로 컴포넌트/훅 렌더링 테스트, v6.1.6+) |

## 빌드 & 실행

### 공통

```bash
npm install               # 의존성 설치
npm run dev               # 개발 서버 (localhost:3000)
npm run build:web         # 웹 빌드 → dist/web/
```

> `dev` / `build:*` / `test` 계열은 `shared/`(`@wr/contracts`)와 `packages/analytics-core`를 `scripts/prebuild-*.mjs`로 먼저 빌드한다. 브라우저 하한(Chrome 108 — Win7 Chrome 109·설치본 Electron 22) 초과 기능은 `npm run verify:browser-compat`로 확인한다(`npm run check`에 포함).

### Standalone (단일 PC / 웹)

```bash
npm run build:electron               # Electron 빌드 → dist/electron/
npm run electron:dev                 # Electron 개발 실행 (standalone)
npm run electron:build               # Electron 패키징 (standalone, NSIS — "… Standalone Setup <버전>.exe")
```

### 인트라넷 모드 (서버 + 다중 클라이언트)

```bash
# 1) 서버 측 — Docker Compose 기반 풀스택
# WR_GIT_COMMIT 없이 빌드하면 recipe 출처·완료 보고 빌드 식별자가 'unknown'으로 남는다.
# 7.3.0부터 compose에 DB 비밀번호 기본값이 없다 — 개발 값은 docker/dev.env로(.env가 있으면 뒤에 둬서 덮어쓴다).
WR_GIT_COMMIT=$(git rev-parse HEAD) docker compose --env-file docker/dev.env --env-file .env up -d --build   # 개발용
docker compose -f docker-compose.yml \
  -f docker-compose.prod.yml \
  --env-file .env.production -p wr-prod up -d     # 프로덕션

# 2) 인트라넷 빌드 Electron 클라이언트
npm run electron:build:intranet                   # 인트라넷용 NSIS 인스톨러

# 3) 오프라인 배포 패키지 생성 (서버 이미지 + 클라이언트 인스톨러 + 설치 스크립트)
#    스크립트는 Electron 설치본을 빌드하지 않는다 — 2)를 먼저 실행해 release\latest.yml을 새로 만들어 둘 것
#    (버전은 package.json에서 자동 인식하며, 설치본 버전이 다르면 중단한다)
#    호스트용 caddy.exe(caddy/에 고정한 SHA-512로 검증)를 먼저 받아 둘 것 — 없으면 export가 중단한다
.\scripts\fetch-caddy.ps1
.\scripts\export-offline-package.ps1
```

### Vercel 배포 (웹/standalone)

웹(Vercel)은 GitHub `main`에 머지될 때마다 Production으로 자동 반영된다(버전 번호·오프라인 패키지와 무관 — 아래 명령은 수동 배포용).

```bash
npm i -g vercel
vercel login
vercel --prod --scope <your-scope>
vercel env add GEMINI_API_KEY    # Gemini AI 분석용 (기본)
vercel env add CLAUDE_API_KEY    # Claude AI 분석용 (선택)
```

### 인트라넷 배포 (병원 air-gapped 환경)

자세한 절차는 [docs/OFFLINE_DEPLOYMENT_PACKAGE.md](docs/OFFLINE_DEPLOYMENT_PACKAGE.md) 참조:
1. 개발 PC에서 `export-offline-package.ps1` 실행 → `wr-evaluation-unified-{VERSION}-intranet.zip` 생성
2. USB로 병원 서버 PC에 전달 후 압축 해제
3. `install-prod.ps1` 자동 실행 → Docker 이미지 로드 + 서비스 기동
4. Caddy 내부 CA 루트 인증서 추출 → 클라이언트 PC들에 신뢰 저장소 등록
5. Electron 인트라넷 인스톨러로 클라이언트 PC 설치 → 서버 URL 설정 (`https://서버IP:8443`) → device 승인

> **기존 서버 업데이트**: v6.x → v7.0.0은 `docs/UPDATE_7.0.0.md` 참조(DB 마이그레이션 0028~0033 자동 적용 — 업데이트 전 백업 필수, `WR_VERSION` 변경 필요). v5.0.x → v5.1.0은 `docs/UPDATE_5.1.0.md` 참조 (다운타임 ~10초, DB 변경 없음)

## 핵심 아키텍처

### 플러그인 모듈 시스템

각 평가 모듈은 `src/modules/<name>/index.js`에서 `registerModule()`을 호출하여 자기 자신을 등록한다.

```javascript
registerModule({
  id: 'knee',
  name: '무릎 (슬관절)',
  icon: '🦵',
  shortName: '무릎',       // (선택) 대시보드 모듈 칸·최근 활동 표의 짧은 이름 — 없으면 모듈 칸은 name, 최근 활동 표는 id
  color: 'var(--accent)', // (선택) 대시보드 모듈 칸의 숫자 색(CSS 색 값) — 없으면 var(--accent)
  EvaluationComponent,    // 메인 UI 컴포넌트
  createModuleData,       // 초기 데이터 팩토리
  computeCalc,            // 계산/점수 산출 함수
  isComplete,             // 완료 판정 함수
  tabs: [{ id: 'job', label: '신체부담 평가' }],   // 필수
  presetConfig: {         // 프리셋 시스템 연동 (선택)
    label, fields,        // fields: [{ key, label, type }] — 작업 목록형은 [{ key: 'tasks', type: 'taskList' }]
    extractFromModule(moduleData, sharedJobId) { ... },
    applyToModule(moduleData, sharedJobId, presetData) { ... },
  },
});
```

**새 모듈 추가:**
1. `src/modules/<name>/` 디렉토리 생성
2. `index.js`에서 `registerModule()` 호출
3. `src/modules/index.ts`에 `import './<name>';` 한 줄 추가(이 순서가 화면 목록·일괄 가져오기 순서) — 등록 때 `src/core/modules/manifest.ts`의 `validateManifest()`가 검사해 필수 키(`tabs` 포함) 누락·모르는 키·같은 id 재등록이면 throw
4. (선택) `src/core/utils/diagnosisMapping.js`에 ICD 코드 매핑 추가

### 데이터 모델

```
Patient
├── id, phase
└── data
    ├── shared                     ← 모듈 공통
    │   ├── patientNo, name, gender, height, weight, birthDate, injuryDate
    │   ├── hospitalName, department, doctorName
    │   ├── medicalRecord, highBloodPressure, diabetes, visitHistory
    │   ├── consultReplyOrtho/Neuro/Rehab/Other  ← 다학제 회신
    │   ├── diagnoses[]            ← 상병 목록 { id, code, name, side }
    │   └── jobs[]                 ← 직업력 { id, jobName, startDate, endDate, ..., excludeFromAnalysis? }
    ├── modules
    │   ├── knee                   ← 무릎 전용 (jobExtras[], returnConsiderations)
    │   ├── shoulder               ← 어깨 전용 (jobExtras[], returnConsiderations)
    │   ├── elbow                  ← 팔꿈치 전용 (jobEvaluations[], temporalSequence)
    │   ├── wrist                  ← 손목 전용 (jobEvaluations[], temporalSequence)
    │   ├── cervical               ← 경추 전용 (tasks[] — sharedJobId로 직업 연결)
    │   ├── spine                  ← 척추 전용 (tasks[] — sharedJobId로 직업 연결)
    └── activeModules: ['knee', 'spine', 'shoulder', 'elbow', 'wrist', 'cervical']
```

## UI 흐름 (위자드)

```
[공유] 기본정보 → 상병 입력 → 모듈 선택
[무릎] 🦵 신체부담 평가
[팔꿈치] 💪 신체부담 평가
[손목] ✋ 신체부담 평가
[어깨] 🙆 신체부담 평가
[경추] 👤 부담 노출 평가
[척추] ⚕️ 신체부담 평가
[공유] 종합소견 → AI 분석
```

### 종합소견

좌우 2패널 레이아웃:
- **좌측**: 상병별 상태 확인 및 업무관련성 평가 (무릎: KLG/좌우 구분, 어깨: Ellman Class/좌우 구분, 팔꿈치/손목: BK 유형 자동 제안/수동 + 공통 시간적 선후관계, 경추/척추: 수직분포원리/동반성 척추증 확인 + 업무관련성, 좌우 구분 없음)
- **우측**: 전체 모듈 결과 통합 미리보기

## 평가 모듈

### 무릎 모듈 (knee)

한국 산재보상보험법 근골격계 질환 업무관련성 평가 기준 적용.

- **입력**: 쪼그려앉기 시간, 중량물 무게, 보조변수 6개
- **결과**: 신체부담기여도(%), 누적신체부담 판정, 직종별 부담등급 (고도/중등도상/중등도하/경도)

### 팔꿈치 모듈 (elbow)

독일 산재보험 BK2101/2103/2105/2106 기반 공통 신체부담 평가. 임계값/스코어가 아닌 **Gate-and-Flag 판정** 방식.

| BK 유형 | 질환 |
|---------|------|
| BK2101 | 상과병변 / 부착부 건병증 |
| BK2103 | 팔꿈치 골관절염 / 박리성 골연골염 |
| BK2105 | 팔꿈치 점액낭염 |
| BK2106 | 주관증후군 / 척골신경병변 |

- **데이터 구조**: `jobEvaluations[]` (직업 × 상병 2차원 entry) + 모듈 전체 공통 `temporalSequence` 1회 입력
- **자동 BK 매핑**: ICD(M77.0/M77.1/T75.2) + 상병명 키워드(상과염, 테니스·골프엘보, 주관증후군, 점액낭염, 진동성 팔꿈치 관절병증). 수동 선택 지원(`bkSelectionMode: auto | manual`)
- **입력**: 핵심 동작 연결성, 공통 노출유형(반복/힘/비중립 자세), 1일 노출시간, 하루 작업 비중, 작업 형태, 휴식 분포, BK 분기별 세부 필드
- **판정**: 공통 필수 입력 게이트 통과 시 15+ flag(daily_share_high/moderate/low, rest_unfavorable, core_exposure_present, BK별 pattern_supported, temporal_fit_high 등). `work_pattern === 'continuous'` 시 daily_share 임계값 상향(1.5h/20% vs 3h/40%)
- **결과**: 상병별 위험 요인 목록 + narrative 서술 + 종합평가 문장

### 손목 모듈 (wrist)

팔꿈치 모듈과 동일한 Gate-and-Flag 판정 방식을 따르며 손목/손가락 특화 지표(BK2113 등)를 추가로 수집하여 서술 형태 보고서를 자동화.

| BK 유형 | 질환 |
|---------|------|
| BK2113 | 수근관 증후군 (손목터널증후군) |
| BK2101 | 건초염 (방아쇠수지, 드퀘르벵 등) |
| BK2103 | 손목 관절병증 (진동) |
| BK2106 | Guyon canal 증후군 / 압박성 신경병증 |

- **데이터 구조**: `jobEvaluations[]` (직업 × 상병 2차원 entry) + 모듈 전체 공통 `temporalSequence` 1회 입력
- **입력**: 팔꿈치 공통 노출 항목 + 손목 고유 추가 지표(예: BK2113 반복적 손목 굴곡 유무 등)
- **판정 및 결과**: 팔꿈치와 마찬가지로 공통 필수 임계값 게이트 통과 이후 flag 조합에 따른 서술형 평가 반영.

### 어깨 모듈 (shoulder)

독일 직업병 BK2117 기준 — 어깨 근골격계 질환 누적 노출 평가.

- **입력**: 오버헤드 작업, 반복동작(중간/고도), 중량물 취급(횟수+시간), 손-팔 진동 (각 직업별 일일 노출량)
- **계산**: 일일노출 × 연간근무일수 × 근무년수 → 직력 전체 누적시간 합산
- **결과**: 5개 노출 유형별 BK2117 임계값 대비 누적시간/비율 비교
- **누적 신체부담 판정**: 임계값 초과 항목이 1개 이상이면 "충분", 초과 없이 50%↑ ≥3개 또는 75%↑ ≥2개이면 "복합 노출 고려 충분", 그 외 "불충분"

| 노출 유형 | 임계값 |
|-----------|--------|
| 오버헤드 작업 | 3,600시간 |
| 반복동작 중간속도 | 38,000시간 |
| 반복동작 고도 | 9,400시간 |
| 중량물(≥20kg) | 200시간 |
| 손-팔 진동 | 5,300시간 |

### 경추 모듈 (cervical)

독일 산재보험 BK2109 기준 — 경추 질환 부담 노출 평가. 팔꿈치/손목 모듈과 유사한 **Gate-and-Flag 판정** 방식.

- **평가 대상**: 경추간판 탈출증(M50), 경추 협착증(M48.02) 등 경추 질환
- **노출 유형**: 어깨에 무거운 하중 운반(BK2109), 장시간 비중립·정적 목 부하(Awkward/Static Neck Load)
- **데이터 구조**: `tasks[]` (sharedJobId로 직업 연결) — 척추(spine)와 동일 패턴
- **입력**: 대표 문제 작업, 하중(kg), 교대당 운반 시간, 부자연스러운 목 자세 강제 여부, 비중립 정적 자세 시간(시간/일), 굴곡/회전 동시 발생, 고도의 정밀 작업
- **판정**: BK2109 하중 ≥40kg → heavy_load_met, 비중립 자세 ≥1.5~2시간 → static_load_met 등 flag 판정 후 narrative 및 종합평가 문장 자동 생성
- **종합소견**: 척추(spine) 모듈과 동일하게 좌우 구분 없는 축(Axial) 상병으로 처리
- **프리셋 지원**: 경추 공통 노출 7개 필드(`main_task_name`, `load_weight_kg`, `carry_hours_per_shift` 등) 추출/적용

### 척추 모듈 (spine)

요추 압박력(MDDM, BK2108)과 **전신진동(BK2110)** 두 평가를 한 모듈에서 지원한다. 패널 상단 탭으로 편집 대상을 전환하지만, 두 평가는 **독립적으로 수행·출력**된다(종합소견·EMR·엑셀에 각각 별도 섹션). 각 평가는 3상태 토글(미평가/노출없음/노출있음)로 수행 여부를 관리하며, **'노출있음(present)'일 때만** 결과·산출물에 표시된다(MDDM 기본 '노출있음', 전신진동 기본 '미평가').

#### MDDM (요추 압박력, BK2108)

MDDM (Mainz-Dortmund Dose Model) 독일 직업성 요추 질환 평가 모델 적용.

- **입력**: 작업 자세 G1~G11 (들기/운반/들고 있기 3개 카테고리), 중량물 무게, 빈도, 시간, 보정계수
- **일일선량 공식**: `D_r = √(Σ F²·t / 8h) · 8h` (8시간 정규화 후 8시간 재곱, 단위 kN·h) — v5.1.3에서 원형 MDDM 공식과 단위 일치하도록 정정
- **직업별 관리**: 2개 이상 직업 시 직업별 탭으로 작업 분리, 각 직업별 일일선량/누적선량 개별 산출 후 합산
- **작업 순서 변경**: 같은 직업 탭 내에서 마우스 드래그앤드롭으로 순서 변경 — id 기반 재구성, 방향 인식 drop indicator (v5.1.0+)
- **압박력 최소 기준**: 남녀 공통 1,900N (기준 미만 작업은 일일 선량 제외)
- **4,000N 규칙**: 작업 중 하나라도 압박력 ≥ 4,000N이면 일일 누적 용량 임계치(2.0 kN·h) 미만이어도 평생 누적 용량 계산에 포함
- **일일 노출 중증도** (v5.1.3+ 남녀 분리):
  - 남성: 고도(일 >4 kN·h 또는 최대 ≥6,000 N) / 중등도상(>3 또는 ≥5,000) / 중등도하(≥2 또는 ≥4,000) / 경도
  - 여성: 고도(일 >3 kN·h 또는 최대 ≥5,000 N) / 중등도상(>2 또는 ≥4,000) / 중등도하(≥0.5 또는 ≥3,000) / 경도
- **레거시 결과 보존** (v5.1.3+): 모듈 데이터의 `formulaVersion` 플래그로 분기 — 기존 환자는 옛 공식 결과 그대로 유지, spine 작업을 실제로 추가/수정/삭제(드래그 reorder 포함)·프리셋 적용·BatchImport로 task 생성 시점에 `v5.1.3`으로 자동 승격되어 새 공식 적용
- **종합소견**: 수직분포원리(확인/미확인) + 동반성 척추증(확인/미확인) 드롭다운 — **첫 spine 진단에만** 표시, 첫 진단 삭제 시 살아남은 진단으로 값 자동 이송 (v5.1.0+)
- **결과**: 최대 압박력(N), 일일 누적 용량(kN·h) + 중증도, 평생 누적 용량(MN·h), 직업별 누적선량 내역, 업무관련성 등급

| 기준 | 남성 | 여성 |
|------|------|------|
| DWS2 연구 기준 | 7.0 MN·h | 3.0 MN·h |
| 독일 법원 기준 | 12.5 MN·h | 8.5 MN·h |
| MDDM 기준 | 25 MN·h | 17 MN·h |

#### 전신진동 (BK2110, v5.1.6+)

독일 BK2110(장기간 주로 수직 방향 전신진동 노출로 인한 요추간판 질환) 에너지형 진동노출 모델 적용. 간이 모드로, 진동가속도 aw를 **최소~최대 범위**로 입력받아 하한·상한 시나리오를 구간으로 산출한다(단일 대표축 단순화, k계수 생략).

- **입력**: 직업별 진동 노출 구간 — 대표 진동가속도 aw 하한·상한(m/s²), 1일 총 노출시간(시간/분/초)
- **공식**: 구간별 `A(8) = aw·√(T/8h)`, 직업 내 다구간은 에너지합 `A(8) = √((1/8h)·Σ aw_i²·T_i)`. 일일 지표 `Amax(8)`(직업별 에너지합), 평생 누적용량 `DV = Σ Amax(8)²·근무일수·근속연수`(직업별 합산, Amax(8) ≥ 0.63일 때만 산입)
- **다중 직업**: 일일 Amax(8)는 직업별 최대값으로 집계(서로 다른 기간을 동시 노출로 합산하지 않음), DV는 직업 간 합산
- **판정 기준**: 일일 `Amax(8) ≥ 0.63 m/s²`, 평생 `DV,RI = 1400 (m/s²)²` — 구간이 기준을 걸치면 '걸침', 하한도 넘으면 '초과'. 위험도는 평생 DV 기준(보조 참고: 일일 조치값 0.5, z축 한계 0.8 m/s²)
- **입력 유효성**: aw 상한 < 하한인 구간은 invalid로 계산 제외 + 경고, 완료 불가. 직업력 없으면 구간 추가 비활성
- **참고표**: 입력 패널 하단에 장비별 진동가속도(aw) 범위 차트(접기/펼치기) — aw 입력값 가이드
- **결과**: 일일 Amax(8) 범위, 평생 DV 범위, 0.63/1400 기준 대비 진행바, 직업별 내역

## 통계분석 워크벤치 (v7.0.0)

대시보드(건수·월별 추이 집계)와 별개로, 서버에 저장된 평가 데이터를 **연구 목적으로 분석**하는 화면. **인트라넷 모드 전용**이며 기본 비활성이다. 클라이언트는 분석 요청(`AnalysisRecipe`)만 보내고, **서버가 조직 격리 스냅샷에서 데이터셋을 조립**해 계산한다(브라우저가 만든 행은 서버가 검증할 수 없기 때문). 파생 공식은 클라이언트·서버가 같은 코드를 import하는 `@wr/analytics-core`로 일원화했다.

### 활성 조건과 진입

- 서버 `STATS_WORKBENCH_ENABLED=true` + `DEPLOYMENT_MODE=intranet` + 통계 엔진 런타임 정상 → `/api/config/public`의 `statsWorkbenchAvailable=true` → 헤더·랜딩의 **"통계분석"** 버튼과 Electron 메뉴 **"통계분석 워크벤치"**가 노출된다. 하나라도 어긋나면 `/api/stats/*` 전체가 403이 아니라 **404**(기능 존재 자체를 숨김)다.
- 기본 비활성이므로 `.env.production`에 `STATS_WORKBENCH_ENABLED=true`를 넣고 재기동해야 켜진다. 켜지 않아도 서버 업데이트·마이그레이션은 동일하게 적용된다.

### 권한 (capability)

판정 = **역할 기본값(`default_all_roles`) ∪ 유효(미만료·미회수) grant**. 기본 허용 권한은 grant를 회수해도 막히지 않는다.

| capability | 기본 | 용도 |
|---|---|---|
| `stats.view` | 조직 소속 인증 사용자 전원 | 카탈로그·레시피·결과 화면 열람 (`GET /catalog`, `POST /preview`) |
| `stats.regression` | 전원 | 분석 실행·폴링·취소 (`POST /analyze`, `GET /runs/:id`, `POST /runs/:id/cancel`) — 기술통계·이변량·상관행렬·회귀·예측 공통 |
| `stats.export_results` | 전원 | 저장된 집계 결과 CSV 내보내기 (`POST /export`) |
| `stats.export_limited_rows` | **grant 필요** | 관리자 콘솔 표시명 "제한 데이터 열람(원본 값·원본 분포)"(마이그레이션 0034→0035). 분석 응답에 제한 행데이터 필드(이상치 원값·산점도 원시 점·회귀 관측치 진단값·원본 히스토그램(구간 경계를 보기 좋은 정수·소수 단위로 정렬해 공개용과 다를 수 있음)·원본 범주 빈도)를 포함하고, **기술통계(담당의 층화 포함)의 소수 셀(고유 인원 1~9명) 비공개·"기타" 병합·결측 건수 연결 억제를 응답 시점에 해제**(`limitedDisclosure:'applied'`, 회귀·이변량도 같은 방식으로 해제(조회 시 재계산, 완전사례·EPV·반복측정 등 통계 조건은 유지)하고, 상관행렬은 원본 행을 남기지 않으므로 권한자가 실행할 때 워커가 엔진 1회로 일반본과 해제본을 함께 만들어 `stats_runs.limited_result`(마이그레이션 0037)에 저장해 조회자의 현재 권한으로 고르며(CSV 불포함), 예측도 같은 저장형 구조로 해제한다(공개통제 ②와 곡선의 소수 인원 구간 병합만 풀고 최소 50명·사건/비사건 각 25·EPV 등 추정 가능 조건은 유지 — 사건이 1~9명이면 억제 대신 "사건/비사건 인원 부족" 사유가 보인다). 해제 수치는 결과 캐시에 저장하지 않으며 재조회를 위해 원본(`frozen_dataset`)이 보존된 실행만 해제 가능 — 그 외는 재실행 필요). differencing 제한이 걸린 요청은 해제하지 않는다. **행 단위 CSV 내보내기는 아직 없음**(집계 CSV는 저장된 집계 결과 그대로) |
| `stats.export_phi` | admin 역할 + grant + step-up + 사유 | 예약됨 — 행 단위·PHI 내보내기는 후속(PR5)이라 현재 노출 경로 없음 |

grant는 관리자 콘솔 **"통계 권한"** 탭(`/api/capabilities/*`)에서 부여·회수하며 모두 감사 로그에 남는다.

### 분석 모드

| 모드 | 내용 | CSV |
|---|---|---|
| 기술통계 | 연속형(n·평균·SD·중앙값·사분위·왜도·첨도·히스토그램·박스플롯)·범주형 빈도(그 변수 하나만 분석하면 소수 범주를 "기타"로 합쳐 공개)·결측 사유 분포. **Table 1 층화**(담당의별/범주형 변수별, 소수 인원 "기타" 병합, 한 그룹이라도 억제되면 total도 억제) | 지원 |
| 이변량 | 실행 가능 8종: Welch t · Mann-Whitney · ANOVA · Kruskal-Wallis · 카이제곱 · Fisher exact · Pearson · Spearman. 반복측정 쌍 검정(paired t · Wilcoxon)은 카탈로그에만 있고 현재 실행 불가 | 미지원 |
| 상관행렬 | 변수 C(k,2)쌍 상관 일괄 계산 + BH-FDR 보정, 히트맵 | 미지원 |
| 회귀 | OLS · 이분 로지스틱(HC3 / person-cluster CR1 표준오차, 완전·준완전 분리 판정), 진단 플롯 4종·VIF·condition number, 자연 3차 spline · interaction · 표준화 | 지원 |
| 예측 | L2(ridge) 로지스틱 — person 단위 grouped stratified K-fold CV(반복 5회) + grouped bootstrap optimism 보정. ROC-AUC(CI)·PR-AUC·Brier·calibration, ROC/PR/calibration 곡선. 공식 점수·`post_decision` 정보는 서버가 predictor에서 차단 | 지원(집계, 계수 제외) |

결과 화면은 4열(카탈로그 · 레시피 · 결과 · Inspector/리포트)이며 차트는 SVG(히스토그램·박스플롯·수평 바·100% 누적 바·산점도·상관 히트맵·포레스트·곡선)다. 분석은 먼저 동기로 실행하고(기본 4초), 끝나지 않으면 202로 전환해 **폴링**하며 취소할 수 있다(비동기 큐: admission→claim→finish, 사용자·조직별 동시/시간당 한도).

### 데이터와 공개통제

- **카탈로그**: 통합 83개 변수(`CATALOG_VERSION = v29-exclude-from-analysis`, 서버 통합 `v29-exclude-from-analysis+v1-snapshot-columns`) — 6개 평가 모듈 변수, 공통 인적사항·상병/직업 롤업, DB 컬럼(담당의·등록일, 필터 전용).
- **grain 3종**: `case`(사례, 환자 1행) · `job`(직력) · `disease`(상병). case 변수는 하위 grain으로 브로드캐스트되고, 한 사람이 여러 행이면 person 단위로 센다.
- **공개통제**: 최소 코호트(10명) 미만 소수 셀 억제(부분 억제 금지), 히스토그램 적응형 해상도 + 양 끝 소수 구간 병합(권한자는 보기 좋은 정수·소수 경계의 원본 히스토그램), 범주형 소수 범주 "기타" 병합(비순서형·변수 1개 요청일 때만 — 다른 변수의 값·결측으로 "기타"를 쪼개 역산하는 것을 막기 위해, 권한자는 원본 범주 빈도), 차분(differencing) 방지(15분 창 family당 30회·사용자 전역 100쿼리 예산), 분석 요청 사용자당 분당 20회 한도. 제한 필드는 **응답 시점에** capability를 확인한 뒤에만 부착한다.
- **재현성**: 모든 실행은 `stats_runs`에 recipe/source/result digest·catalog/engine 버전과 함께 저장되며, 결과 보존 기간은 `STATS_RUNS_RESULT_TTL_HOURS`(기본 168시간)다.

### 운영 환경변수 (docker-compose가 전달하는 항목, 기본값)

`STATS_WORKBENCH_ENABLED=false` · `STATS_ENGINE_TIMEOUT_MS=30000` · `STATS_ENGINE_KILL_GRACE_MS=2000` · `STATS_ENGINE_MAX_CONCURRENCY=1` · `STATS_MAX_CONCURRENT_ANALYZE_REQUESTS=4` · `STATS_RUNS_RESULT_TTL_HOURS=168`. 비동기 큐 노브(`STATS_ASYNC_*`)와 엔진 입출력 상한(`STATS_ENGINE_*_MAX_BYTES`)은 compose가 전달하지 않아 코드 기본값으로 고정된다. 통계 엔진은 app 컨테이너(메모리 6g·CPU 4 상한을 영상 분석과 공유) 안에서 실행되며 별도 컨테이너가 없다.

### 한계 (v7.0.0 기준)

행 단위·PHI 내보내기와 step-up 재인증은 후속(PR5/PR5-B)이다. 예측은 내부 검증(grouped CV·bootstrap)까지이며 temporal holdout·subgroup 성능은 후속, 외부 검증은 별도 연구 대상이다. 이변량·상관행렬 CSV와 반복측정 쌍 검정은 미지원이다. 카탈로그의 남은 필드 대량 롤아웃도 진행 중이다.

## AI 분석

통합 AI 분석 탭에서 **Google Gemini**(기본) 또는 **Anthropic Claude**를 선택하여 분석.

| 모델 | 특징 |
|------|------|
| Gemini 2.5 Flash (기본) | 빠름/저비용 |
| Gemini 2.5 Pro | 정밀 (thinking 기능 내장) |
| Claude Haiku 4.5 | 빠름/저비용 |
| Claude Sonnet 4.6 | 정밀 |

| 플랫폼 | 경로 | API 키 관리 |
|--------|------|-------------|
| 웹 (Vercel) | `POST /api/analyze` → 서버리스 | 서버 환경변수 `GEMINI_API_KEY` / `CLAUDE_API_KEY` |
| Electron | `window.electron.analyzeAI()` → IPC | 사용자 입력 키 (설정 모달) |

## 내보내기

각 Excel 버튼(현재/선택/전체)은 드롭다운으로 형식 선택 가능:

| 형식 | 모드 | 출력 |
|------|------|------|
| **EMR 형식** | 현재/선택/전체 | EMR 소견서 `.xlsx` (선택/전체는 `.zip`) |
| **일괄입력용** | 현재/선택/전체 | flat table `.xlsx` (75열, roundtrip 지원) |
| **일괄입력 양식** | 상시 | 헤더만 있는 빈 양식 `.xlsx` (`exportBatchTemplate`) — 환자 0명에서도 항상 노출 |
| PDF | - | 보고서 미리보기 영역 PDF 변환 |

"일괄입력 양식" 버튼은 상단 툴바와 일괄 Import 모달("빈 양식 다운로드")에 항상 표시되어, 환자가 한 명도 없는 처음 사용자도 작성용 양식을 받을 수 있다.

일괄 Import: 엑셀 파일에서 복수 환자 일괄 등록 (드래그 앤 드롭, 무릎+어깨+척추 작업+팔꿈치 BK 엔트리+등록일 포함)

## 디렉토리 구조

> **v7.3.6 기준** — 인트라넷 백엔드(환자 단위 편집 락 포함), 6개 신체 부위 평가 모듈, 영상 분석 파이프라인, 통계분석 워크벤치(`packages/analytics-core`·`services/stats-engine`·`/api/stats`), EMR 연동 및 운영·배포 구성을 반영함.

```
wr-evaluation-unified/
├── docker-compose.yml                  # 기본 compose (dev + intranet 공통)
├── docker-compose.prod.yml             # 프로덕션 오버레이 (앱은 127.0.0.1 루프백에만 게시, healthcheck)
├── .env.production.example             # 프로덕션 env 템플릿
│
├── server/                             # 인트라넷 API 백엔드
│   ├── Dockerfile
│   ├── migrations/                     # 0001~0033 SQL migration (기동 시 자동 적용)
│   │   └── 0001_init.sql ... 0024_patient_locks.sql, 0025_session_persistent_cookie.sql, 0026_session_family_id.sql,
│   │       0027_orphan_patient_persons.sql, 0028_capability_grants.sql, 0029_patient_completion_tracking.sql,
│   │       0030_server_verified_completion.sql, 0031_stats_runs.sql, 0032_stats_runs_analysis_run_id.sql,
│   │       0033_stats_runs_async_queue.sql
│   ├── src/
│   │   ├── index.ts                    # Express 진입점
│   │   ├── config.ts                   # 환경변수 검증
│   │   ├── middleware/
│   │   │   ├── auth.ts                 # JWT 검증
│   │   │   ├── audit.ts                # writeAuditLog 헬퍼
│   │   │   ├── corsMiddleware.ts
│   │   │   ├── rateLimit.ts
│   │   │   ├── patientAccess.ts        # 환자 접근 권한 검사
│   │   │   ├── csrf.ts, csp.ts         # CSRF/CSP 보안 정책
│   │   │   └── adminOnly.ts
│   │   ├── routes/
│   │   │   ├── auth.ts                 # /api/auth (login, refresh, signup-request, change-password)
│   │   │   ├── patients.ts             # /api/patients (CRUD + 충돌 감지)
│   │   │   ├── presets.ts              # /api/presets (custom preset CRUD)
│   │   │   ├── workspaces.ts           # /api/workspaces (자동저장/스냅샷)
│   │   │   ├── admin.ts                # /api/admin (users, devices, audit, ops)
│   │   │   ├── audit.ts                # /api/audit (POST 서명된 감사 로그 수신)
│   │   │   ├── devices.ts              # /api/devices/register
│   │   │   ├── ai.ts                   # /api/ai (Gemini/Claude 프록시)
│   │   │   ├── opsStatus.ts            # /api/ops/* (백업 상태, alert)
│   │   │   ├── videoAnalysis.ts        # 영상 업로드·분석·결과 API
│   │   │   ├── stats.ts                # /api/stats (catalog, preview, analyze, runs/:id, cancel, export) — v7.0.0
│   │   │   └── capabilityGrants.ts     # /api/capabilities (catalog, grants, revoke) — v7.0.0
│   │   ├── jobs/                       # 보존 정책·영상 클립 정리 잡
│   │   ├── workers/                    # 영상 업로드, 레시피 검증, 분석 worker
│   │   ├── db/                         # patient_persons, assigned_doctor 해결 등
│   │   ├── stats*.ts                   # 통계 워크벤치 서버 로직 (snapshot·dataset builder·카탈로그·공개통제·비동기 큐·엔진 호출·export)
│   │   └── cli/                        # seedAdmin, runRetention, seedStatsTestPatients, runStatsRunCleanup
│   └── package.json
│
├── services/
│   ├── backup-monitor/                 # 백업 stale 감지 + alert 컨테이너
│   │   ├── Dockerfile
│   │   ├── index.js
│   │   └── __tests__/isStale.test.js
│   ├── ruff.toml                       # Python lint 최소 규칙 (check:full)
│   ├── pose-inference/                 # 영상 분석 Python 추론 (app 이미지 내 /opt/pose-venv)
│   └── stats-engine/                   # 통계 Python 엔진 (v7.0.0, app 이미지 내 /opt/stats-venv)
│       ├── analyze.py, protocol.py     # stdin/stdout JSON 프로토콜 (--selfcheck 지원)
│       ├── schema/                     # request.schema·limits·version.json — shared/contracts에서 생성 (gen:engine-schema)
│       ├── fixtures/                   # R 기준값 · 프로토콜 말뭉치 (protocol-corpus.json)
│       ├── descriptive.py, bivariate.py, correlation_matrix.py, regression.py, prediction.py
│       └── requirements.txt            # numpy/scipy/statsmodels/pandas 고정 버전
│
├── packages/
│   └── analytics-core/                 # @wr/analytics-core (v7.0.0) — 클라이언트·서버 공유 계산·카탈로그
│       ├── modules/                    # knee/spine/shoulder/elbow/wrist/cervical 계산·변수 추출
│       ├── catalog.ts, grainEntities.ts, completion.ts
│       └── coverage/                   # 필드 coverage inventory (included/excluded_with_reason)
│
├── backup/
│   └── Dockerfile                      # backup 사이드카 (postgres:16-alpine + gnupg + cron)
│
├── caddy/
│   └── Caddyfile                       # HTTPS + 내부 CA 자동 발급
│
├── scripts/
│   ├── backup.sh                       # pg_dump → GPG 암호화 (alert 권한 fix 포함)
│   ├── restore.sh                      # 복호화 → pg_restore (GPG_PASSPHRASE 지원)
│   ├── audit-partition.sh              # 감사 로그 월별 파티션 생성
│   ├── backup-crontab, partition-crontab
│   ├── export-offline-package.ps1      # 오프라인 패키지 생성 (v5.0.0 신규)
│   ├── import-images.ps1 / .sh         # docker load 일괄
│   ├── install-prod.ps1                # Windows 자동 설치
│   ├── electron-dev.mjs                # Electron 개발 실행(타깃을 WR_BUILD_TARGET으로)
│   ├── verify-csp.mjs                  # CSP 헤더 검증
│   ├── prebuild-shared.mjs, prebuild-analytics-core.mjs  # @wr/contracts·@wr/analytics-core 선빌드
│   ├── verify-browser-compat.mjs       # 브라우저 하한(Chrome 108) 초과 기능 검사 — npm run check 포함
│   ├── mock-intranet-server.mjs        # 개발용 mock 서버
│   ├── fetch-pose-weights.ps1          # pose inference 모델 준비
│   ├── fetch-caddy.ps1, caddy-pin.ps1  # 호스트용 caddy.exe 다운로드·고정 SHA-512 검증 (패키징 전)
│   └── videoValidateReport.mjs         # 영상 분석 검증 보고서
│
├── shared/                             # contracts (server ↔ client 공유 타입, v5.0.0 신규)
│   └── contracts/
│       ├── auth.ts, patient.ts, preset.ts
│       └── index.ts
│
├── electron/                           # standalone/intranet Electron 데스크톱
│   ├── main.js                         # 메인 프로세스 시작부(창·IPC·업데이트는 main/ 아래)
│   ├── main/                           # buildTarget·state·appPaths·windows·menu·lifecycle·updater, ipc/·emr/·fs/·legacyImport/
│   ├── preload-standalone.js           # standalone 빌드용 preload
│   ├── preload-intranet.js             # intranet 빌드용 preload (device 등록 IPC 등)
│   ├── audit.js                        # device 키페어 + Ed25519 서명
│   ├── auditQueue.js                   # 감사 로그 디스크 큐
│   ├── migrationGate.js                # 인트라넷 모드 첫 진입 시 마이그레이션 게이트
│   ├── migrationDataReader.js          # standalone 데이터 → 서버 마이그레이션
│   ├── paths.js
│   └── emr-helper/                     # EMR 자동화 (C#)
│
├── src/                                # 프론트엔드 (React)
│   ├── App.jsx
│   ├── index.css                       # 전역 스타일 진입점(@import 목록만)
│   ├── styles/                         # 전역 스타일 조각(tokens.css + 화면별 조각, 순서는 index.css)
│   ├── core/
│   │   ├── modules/                    # 모듈 레지스트리(registry)·매니페스트 검사(manifest)
│   │   ├── api/                        # 요청 클라이언트 (apiClient·client·multipart·authApi — 401 refresh·CSRF 재시도)
│   │   ├── auth/                       # AuthContext, authChannel, session
│   │   ├── components/
│   │   │   ├── LandingScreen, IntakeWizard, PatientSidebar, MainHeader, ...
│   │   │   ├── LoginModal, ChangePasswordModal, AccountProfileModal
│   │   │   ├── AdminConsoleModal, SignupRequestModal
│   │   │   ├── ConflictResolveModal, MigrationReportModal
│   │   │   ├── VideoAnalysisStep, TargetPicker, SkeletonOverlay
│   │   │   ├── PresetSearch, PresetManageModal, PresetsSection
│   │   │   ├── BatchImportModal, SettingsModal, ...
│   │   │   ├── statistics/             # 통계분석 워크벤치 (StatisticsWorkbench, CatalogPanel, RecipePanel, ResultPanel, InspectorReportPanel)
│   │   │   └── charts/                 # 통계 차트 SVG (ForestPlot, CurveChart, 히스토그램·박스플롯·산점도·히트맵 등)
│   │   ├── hooks/
│   │   │   ├── useAIAnalysis, useAIAvailable
│   │   │   ├── usePatientList, usePatientCrud
│   │   │   ├── usePatientSync                 # 인트라넷 환자 동기화
│   │   │   ├── useMigration                   # standalone → 서버 마이그레이션
│   │   │   ├── useServerConfig, useOpsStatus
│   │   │   ├── useWorkspacePersistence, ...
│   │   ├── services/
│   │   │   ├── presetRepository, patientRecords, workspaceRepository
│   │   │   ├── patientServerRepository, intranetWorkspaceRepository
│   │   │   ├── patientConflictResolution, localToServerMigrator
│   │   │   ├── analysisClient, integrationStatus
│   │   │   ├── videoAnalysisClient, videoAnalysisRun, videoServerApply
│   │   │   └── videoValidation*, videoViewpoint*, videoProvenance
│   │   ├── utils/
│   │   │   ├── steps, data, diagnosisMapping, reportGenerator
│   │   │   ├── exportService, storage, platform, common
│   │   │   ├── csrfCookie, videoMapping
│   │   │   └── workspaceAutosavePolicy
│   ├── modules/
│   │   ├── knee, spine, shoulder, elbow, wrist, cervical
│   │   └── 각 모듈: Evaluation + components + utils + index.js
│
├── api/
│   └── analyze.js                      # Vercel 서버리스 AI 프록시
│
├── public/
│   ├── images/                         # G1~G11 자세 이미지
│   └── job-presets.json                # builtin 직업 프리셋
│
└── docs/                               # 운영/배포 문서
    ├── PRD.md, README.md
    ├── OFFLINE_DEPLOYMENT_PACKAGE.md   # 오프라인 설치 가이드 (v5.0.0)
    ├── PRODUCTION_RELEASE_PLAN.md      # 운영 절차서
    ├── UPDATE_5.1.0.md                 # v5.0.x → v5.1.0 현장 업데이트 절차 (v5.1.0 신규)
    ├── UPDATE_7.0.0.md                 # v6.x → v7.0.0 현장 업데이트 절차 (마이그레이션·WR_VERSION·통계 활성화, v7.0.0 신규)
    ├── T46_GO_NO_GO.md                 # 리허설 결과표
    ├── T46_IMPLEMENTATION_PLAN.md
    ├── OPERATIONS_RUNBOOK.md
    ├── BACKUP_MONITORING_PLAN.md
    ├── INTRANET_DEPLOYMENT.md          # HTTPS / 인증서 신뢰 등록
    └── BACKUP_RESTORE.md
```

프론트엔드 모듈의 세부 구조는 다음과 같습니다.

```
src/  # (기존 standalone 부분만 발췌)
├── App.jsx                          # 메인 앱 진입점 (로직 분리 후 200줄 이하)
├── index.css                        # 글로벌 스타일 진입점 — src/styles/ 조각의 @import 목록(순서가 곧 규칙 순서)
├── styles/                          # tokens.css(색 토큰) + base·screen·override 조각
├── core/                            # 공유 프레임워크
│   ├── modules/                     # 모듈 등록/조회 API(registry.ts)·매니페스트 검사(manifest.ts)
│   ├── components/                  # 핵심 UI 컴포넌트
│   │   ├── LandingScreen.jsx        # 홈 화면 및 환자 목록
│   │   ├── IntakeWizard.jsx         # 신규 환자 생성 3단계 위자드
│   │   ├── PatientSidebar.jsx       # 환자 목록 사이드바 (검색/필터)
│   │   ├── MainHeader.jsx           # 상단 헤더 (환자 정보, 설정)
│   │   ├── StepContent.jsx          # 활성 스텝 콘텐츠 렌더러
│   │   ├── StepIndicator.jsx        # 위자드 진행 표시기
│   │   ├── SaveLoadModals.jsx       # 저장/로드 모달
│   │   ├── BasicInfoForm.jsx        # 기본정보 입력 & 사이드패널
│   │   ├── DiagnosisForm.tsx        # 상병 입력
│   │   ├── AssessmentStep.tsx       # 모듈별 평가 스텝
│   │   ├── PresetSearch.jsx         # 프리셋 검색/적용
│   │   ├── PresetManageModal.jsx    # 프리셋 저장/삭제
│   │   ├── BatchImportModal.jsx     # 일괄입력 (드래그&드롭)
│   │   ├── SettingsModal.jsx        # 설정 모달 (AI 키, 폰트 등)
│   │   └── ...
│   ├── hooks/                       # 사용자 정의 훅
│   │   ├── useEMRIntegration.ts     # EMR 통합 상태 & 동기화
│   │   ├── useExportHandlers.js     # 내보내기 (Excel/PDF) 로직
│   │   ├── useIntakeWizard.js       # 신규 환자 위자드 상태
│   │   ├── usePatientCrud.js        # 환자 생성/조회/수정/삭제
│   │   ├── usePresetManagement.js   # 프리셋 로드/저장/캐싱
│   │   ├── useStepNavigation.js     # 스텝 네비게이션
│   │   ├── useWorkspacePersistence.js # 워크스페이스 자동 저장/복구
│   │   ├── useAIAnalysis.ts         # AI 모델 선택 (Gemini/Claude)
│   │   ├── usePatientList.js        # 환자 목록 로드
│   │   └── useIntegrationStatus.ts  # EMR 연동 상태
│   ├── services/                    # 비즈니스 로직 서비스
│   │   ├── presetRepository.js      # 프리셋 CRUD (builtin+custom 병합)
│   │   ├── patientRecords.js        # 환자 레코드 관리
│   │   ├── workspaceRepository.js   # 워크스페이스 저장/복구
│   │   └── ...
│   ├── utils/                       # 유틸리티 함수
│   │   ├── steps.js                 # buildSteps() — 동적 스텝 생성
│   │   ├── data.js                  # 데이터 초기화 & 마이그레이션
│   │   ├── diagnosisMapping.js      # ICD 코드 → 모듈 매핑
│   │   ├── reportGenerator.ts       # 통합 미리보기 보고서
│   │   ├── exportService.js         # 엑셀/PDF 내보내기
│   │   ├── patientCompletion.js     # 환자 완료 판정
│   │   ├── storage.js               # localStorage/Electron FS 추상화
│   │   ├── platform.js              # 웹/Electron 플랫폼 분기
│   │   └── common.js                # 공통 상수 & 헬퍼
│   └── auth/                        # 인증 컨텍스트·세션·탭 동기화
├── modules/
│   ├── knee/                        # 무릎 모듈 (한국 산재 기준)
│   │   ├── KneeEvaluation.jsx       # 메인 컴포넌트
│   │   ├── components/              # JobTab, KneeResultPanel, AssessmentTab
│   │   ├── utils/                   # calculations, data
│   │   └── index.js                 # 모듈 등록
│   ├── spine/                       # 척추 모듈 (MDDM)
│   │   ├── SpineEvaluation.jsx      # 메인 컴포넌트
│   │   ├── components/              # TaskManager, TaskEditor, SpineResultPanel
│   │   ├── utils/                   # calculations, formulaDB, thresholds, data
│   │   └── index.js                 # 모듈 등록
│   ├── shoulder/                    # 어깨 모듈 (BK2117)
│   │   ├── ShoulderEvaluation.jsx   # 메인 컴포넌트
│   │   ├── components/              # JobTab, ShoulderResultPanel
│   │   ├── utils/                   # calculations, data
│   │   └── index.js                 # 모듈 등록
│   ├── elbow/                       # 팔꿈치 모듈 (BK2101/2103/2105/2106)
│   │   ├── ElbowEvaluation.jsx      # 메인 컴포넌트
│   │   ├── components/              # ExposureForm, DiseaseSpecificFields, ElbowResultPanel
│   │   ├── utils/                   # calculations, data
│   │   └── index.js                 # 모듈 등록
│   ├── wrist/                       # 손목 모듈 (BK2113/BK2101/2103/2106)
│   │   ├── WristEvaluation.jsx      # 메인 컴포넌트
│   │   ├── components/              # ExposureForm, DiseaseSpecificFields, WristResultPanel
│   │   ├── utils/                   # calculations, data
│   │   └── index.js                 # 모듈 등록
│   └── cervical/                    # 경추 모듈 (BK2109)
│       ├── CervicalEvaluation.jsx   # 메인 컴포넌트
│       ├── components/              # TaskManager, TaskEditor, CervicalResultPanel
│       ├── utils/                   # calculations, data
│       └── index.js                 # 모듈 등록
```

## 상병 자동 매핑

ICD 코드 기반 모듈 자동 추천:

| ICD 코드 패턴 | 추천 모듈 |
|---------------|-----------|
| M17, M22, M23, M70.4, M76.5, S83 | 무릎 (knee) |
| M77.0, M77.1, T75.2 | 팔꿈치 (elbow) |
| G56.0, M65.3, M65.4, M65.8, M19.04 | 손목 (wrist) |
| M75, S43, S46, M19.01 | 어깨 (shoulder) |
| M50, M48.02 | 경추 (cervical) |
| M51, M54, M47, M48, M53 | 척추 (spine) |

## 향후 로드맵

| 우선순위 | 항목 | 설명 |
|----------|------|------|
| P1 | 고관절 모듈 | hip 모듈 추가 (플러그인 패턴 활용) |
| P2 | ~~척추 프리셋 연동~~ | ~~직업 프리셋 선택 시 MDDM 작업/변수 자동 채움~~ → v3.2.1 완료 |
| P2 | ~~EMR 데이터 추출~~ | ~~진료기록분석지/다학제회신 자동 추출~~ → v3.3.0 완료 |
| P2 | 통합 PDF/Word | 통합 보고서를 PDF/Word 형식으로도 출력 |
| P3 | ~~다중 사용자~~ | ~~서버 기반 데이터 저장 + 사용자 인증~~ → v5.0.0 완료 (인트라넷 모드) |
| P2 | 통계 행 단위·PHI 내보내기 | `stats.export_limited_rows`/`stats.export_phi` 기반 행 단위 export + step-up 재인증 (PR5/PR5-B) |
| P2 | 통계 예측 확장 | temporal holdout·subgroup 성능 (외부 검증은 별도 연구) |
| P3 | 통계 카탈로그 잔여 롤아웃 | 남은 필드·롤업 후보 변수화 (현재 통합 83개) |
| P3 | 현장 device smoke | 실제 병원 PC에 인트라넷 인스톨러 배포 + 의료진 device 등록 검증 |
| P3 | 백업 자동 재해 복구 훈련 | 분기별 1회 복구 전용 환경에서 실제 복원 검증 |

---

## 변경 이력

### v7.3.6 (2026-12-06) — Phase 4 종료 릴리스 R4: 계약·Python (P4-00 ~ P4-22) (#605~#627)

Phase 4(계약·Python)를 인트라넷 서버에 내보내는 서버 전용 릴리스다(`docs/REFACTORING_ROADMAP.md` Phase 4 절). 새 DB 마이그레이션 없음, Electron 설치본은 인트라넷·독립형 모두 7.3.5 그대로, 화면에서 달라 보이는 것은 없다. 공개 웹에는 각 PR을 머지할 때 이미 나갔다.

- **통계 엔진 요청 계약 한 곳(P4-06 ~ P4-09)**: 요청 구조·입력 상한·프로토콜 버전을 `shared/contracts/statsEngineConstants.ts`·`statsEngineProtocol.ts`에서 정하고, 통계 엔진(Python)은 거기서 생성한 `services/stats-engine/schema/*.json`을 읽는다(ADR 0004). 프로토콜 버전 6·판정·결과는 그대로다.
- **영상 분석 요청·추론 결과 검사(P4-12 · P4-13)**: 분석 프로필은 앱이 보내는 세 값(`posture-basic`·`repetition-upper-limb`·`hand-wrist`)만 받고 목록 밖 값은 요청 단계에서 거부한다(400, 값이 없으면 지금처럼 받는다). 모양이 맞지 않는 추론 결과는 그 작업의 추론 오류로 끝나고, GPU 감지 결과가 맞지 않으면 "감지 불가"로 보인다. 추론 인자는 서버 한 곳(`server/src/workers/poseArgs.ts`)에서 만든다.
- **Python 쪽 범위 검사(P4-14)**: 영상 추론 스크립트는 범위 밖 실행 인자를, 통계 엔진은 입력 크기 상한을 넘는 입력을 거부한다 — 둘 다 서버가 이미 막던 값이라 정상 사용에는 변화가 없다.
- **비밀번호 해시 라이브러리 bcrypt 5 → 6(P4-15)**: 기존 비밀번호는 그대로 쓴다.
- **동작이 같은 정리**: 카탈로그 버전 가드와 변경 이력 문서(P4-01 · P4-02) · 공유 패키지 산출물 구성(P4-04 · P4-05 — 화면 초기 JS 약 60 KB 감소) · Python 시험 설정(P4-10 · P4-11) · 팔꿈치·손목 계산 코드 한 벌(P4-17 ~ P4-21 — 결과 같음, 골든으로 고정).
- **배포 영향**: ① 운영 서버가 7.3.5인 상태에서 올린다(7.3.5를 먼저 배포한다) ② `WR_VERSION`만 바꾸는 서버 업데이트이고 DB 복원 없이 7.3.5로 되돌릴 수 있다 ③ 새 패키지의 `updates\`는 비어 있으므로 이전 서버 폴더의 `updates\` 파일(피드·설치 파일)을 새 폴더로 복사한다 ④ 운영에서 영상 분석을 쓰므로 업데이트 뒤 영상 분석 한 건을 검수 화면까지 확인한다.
- **운영 절차**: `docs/UPDATE_7.3.6.md`(서버 7.3.5 → 7.3.6, 서버 전용 — 설치본 교체 없음 · 분석 중이던 영상 작업은 새 서버에서 다시 분석된다 · DB 복원 없이 7.3.5로 되돌릴 수 있다).

### v7.3.5 (2026-12-05) — Phase 3 종료 릴리스 R3b: 독립형 저장본 암호화·백업·AI 키 저장소·인트라넷 이관 리더 (P3-23a ~ P3-29) (#573~#600)

Phase 3 구간 B를 내보내는 릴리스다(`docs/REFACTORING_ROADMAP.md` Phase 3 절 "구간 B 마감"). 서버 코드·DB는 7.3.3과 같고(새 DB 마이그레이션 없음) 서버 이미지에서는 화면 묶음만 달라진다. 화면에서 인트라넷 사용자에게 달라지는 것은 이관(로컬 데이터 서버 마이그레이션) 부분뿐이다. 동작 설명은 `docs/STANDALONE_STORAGE.md`(유지보수용) · `docs/STANDALONE_DATA_GUIDE.md`(사용자 안내).

- **독립형 저장본 암호화(P3-23 · P3-24)**: 환자 데이터·설정·사용자 프리셋을 Windows 사용자 계정에 묶인 암호화로 저장한다. 첫 실행 때 옛 평문 데이터를 옮기고 원본은 14일(그 사이 재시작 한 번 이상) 보관한 뒤 지운다. 암호화를 쓸 수 없는 PC는 예전처럼 저장하고 화면 위에 계속 알린다. 읽지 못한 항목은 "확인이 필요한 저장 항목"으로, 안전하게 열 수 없으면 잠김 화면으로 보인다(어느 단추도 데이터를 지우지 않는다).
- **AI API 키(P3-25)**: 독립형의 키를 따로 암호화해 보관하고 설정에서는 "저장됨"으로만 보인다.
- **백업(P3-27 · P3-28)**: 설정 › 백업에서 비밀번호(10자 이상) 백업 파일 만들기 · 가져오기(지금 데이터를 바꾸고 직전 상태를 한 벌 보관) · 되돌리기. 백업에 AI 키는 넣지 않는다. 옮긴 직후 백업 안내가 한 번 뜬다.
- **인트라넷 이관(P3-26)**: 설치본이 암호화된 독립형 데이터도 읽고, 올릴 파일 하나라도 읽지 못하면 일부만 보내지 않고 전체를 멈추며 어떤 파일 때문인지 화면에 보인다. 올릴 것이 없으면 "이관할 데이터가 없습니다". 서버 화면은 옛 설치본(7.3.4 이하)에서는 이관을 시작하지 않고 "설치본 업데이트"를 안내한다.
- **배포 영향**: ① 서버를 먼저 올리고(`WR_VERSION`만 바꾸는 서버 업데이트, DB 복원 없이 되돌릴 수 있다) 그 뒤 인트라넷 설치본(시범 PC 수동 → 자동 업데이트 스위치) — 서버를 올린 뒤 설치본이 올라가기 전까지 7.3.4 PC에서는 이관만 막힌다 ② 자동 업데이트 스위치가 켜져 있으면 서버를 올리기 전에 먼저 끈다 ③ 독립형 설치본은 서버 확인 뒤 직접 전달한다 — 첫 실행에서 데이터가 암호화로 옮겨지므로 설치 전에 데이터 폴더를 복사해 두고, 예전 버전으로 되돌려 설치하면 데이터가 보이지 않는다.
- **운영 절차**: `docs/UPDATE_7.3.5.md`(서버 7.3.3 → 7.3.5 · 인트라넷 설치본 7.3.4 → 7.3.5 — 스위치 끄기 → 서버 → 시범 PC → 스위치 켜기 → 끄기) · 독립형 사용자 안내문 `docs/STANDALONE_UPDATE_7.3.5.md`.

### v7.3.4 (2026-12-01) — Phase 3 중간 릴리스 R3a: 설치본 구조 정리·패키징·단일 실행·감사 대기열·EMR 전달 (P3-00 ~ P3-21) (#549~#570)

설치본(Electron 셸)만 바뀌는 릴리스다(`docs/REFACTORING_ROADMAP.md` Phase 3 절). 서버·화면 코드와 DB는 7.3.3과 같고, 운영에는 오프라인 패키지의 `updates\`(인트라넷 설치본 피드)만 쓴다. 독립형 설치본은 7.1.4 뒤 처음 나가므로 7.3.1 ~ 7.3.3의 화면 변경이 함께 실린다.

- **두 번 실행(P3-18)**: 설치본이 이미 실행 중일 때 다시 실행하면 새 창 대신 기존 창이 앞으로 온다(최소화돼 있으면 복원).
- **EMR 전달(P3-20)**: EMR 직접입력·진료기록 추출 때 EMR 연동 프로그램에 환자 정보를 넘기는 방식이 바뀌었다 — 결과·문구는 같다.
- **감사 기록 재전송(P3-19)**: 서버가 재전송을 오래 늦추라고 해도 30분 뒤에는 다시 보내고, 대기열 파일 쓰기를 보강했다(교체 직전 잠금 재확인·디스크 동기화).
- **빌드 종류(P3-14)**: 설치본은 설치 파일에 들어 있는 빌드 종류만 따르고, 그 정보가 없으면 "설치 파일 오류" 창을 띄우고 끝난다. 독립형 설치 파일 이름이 `… Standalone Setup 7.3.4.exe`로 바뀐다(인트라넷 설치 파일 이름은 그대로).
- **설치 파일 크기(P3-15)**: 설치본에 실리는 앱 내용이 약 31.6MB에서 독립형 13.2MB · 인트라넷 6.4MB로 줄었다(`npm run verify:asar`로 내용과 상한을 검사).
- **독립형만**: 인트라넷 전용 IPC 채널을 등록하지 않는다(P3-12 — 화면 동작은 같다). 글꼴 번들·다크 모드·소견서와 EMR 문구·직력 표기·어깨 `[직력별 기여]` 하루 시간 표기 등 Phase 2 화면 변경이 처음 나간다.
- **구조 정리(동작 불변)**: `electron/main.js` 1,422 → 111줄(`electron/main/**`로 분할) · G7 스냅샷·타깃별 채널 집합 골든·설치본 기동 스모크(`npm run verify:electron-smoke`) · preload 공통 함수 키 고정 · 버전 스크립트(`scripts/bump-version.mjs`)와 `check`의 버전 일관성 단계 · ADR 0003(Electron 22 유지).
- **배포 영향**: ① 서버 재시작·DB 마이그레이션 없음 — 운영 서버의 `updates\`에 인트라넷 설치본 파일 4종만 넣는다(서버 화면의 버전 표기는 7.3.3으로 남고, 공개 웹은 7.3.4로 보인다 — 화면은 같다) ② 인트라넷 설치본은 시범 PC 한 대를 수동으로 먼저 바꾼 뒤 자동 업데이트 스위치로 나머지 ③ 독립형 설치본은 직접 전달한다(자동 업데이트 없음) — 인트라넷 설치본이 깔린 PC에는 설치하지 않는다 ④ 되돌리기 = 스위치 끄기 + 옛 피드 파일 되돌려 놓기 + 7.3.2 설치 파일로 다시 설치(서버 되돌리기 없음).
- **운영 절차**: 인트라넷 설치본은 `docs/UPDATE_7.3.4.md`(피드 교체 → 시범 PC 수동 설치 → 자동 업데이트 스위치, 급히 멈추기·롤백 포함), 독립형 사용자에게는 `docs/STANDALONE_UPDATE_7.3.4.md`를 설치 파일과 함께 전달한다.

### v7.3.3 (2026-11-30) — 클라이언트 리팩터링 2차·Phase 2 종료(P2-48 ~ P2-100, FX-1 ~ FX-9, 게이트 C·D) (#366~#545)

운영 7.3.2 이후 main에 들어간 Phase 2의 나머지를 묶은 종료 릴리스다(`docs/REFACTORING_ROADMAP.md` Phase 2 절 — 7.3.2의 EMR 감사 수정은 main에도 들어 있어 그대로 이어진다). 대부분은 동작을 바꾸지 않는 구조 정리이고(골든·특성화 테스트로 고정한 뒤 진행), 화면에 드러나는 변화와 서버 1건·운영 도구 1건이 함께 실린다. 새 DB 마이그레이션은 없다. 운영 절차는 `docs/UPDATE_7.3.3.md`(운영 7.3.2 → 7.3.3, 서버 전용 패키지).

- **화면 전체**: 글꼴 Pretendard·IBM Plex Mono를 번들에 실었다 — 인트라넷 화면과 설치본이 시스템 글꼴 대신 이 글꼴로 보인다(P2-96b) · 다크 모드에서 읽기 어렵던 글자와 밝은 판, 메뉴 hover·EMR 추출 진행 막대·'▶ 평가' 제목 색(P2-93a ~ d) · 통계 화면·영상 분석 단계·관리자 콘솔·프리셋 창은 처음 열 때 받는다(초기 JS 1,287,072 → 1,001,692바이트), 받지 못하면 한국어 새로고침 안내(P2-95a·b, FX-5).
- **소견서·EMR 문구(게이트 C·C8)**: 소견서와 EMR 4번 칸·6번 칸의 부위 순서 = 평가 부위 선택 순서, 4번 칸 = 소견서 전문(경추는 길어져 넘으면 전송 전 확인창이 알리고 뒤쪽이 잘림), 직력 번호는 [직업력] 번호와 같게, 종합소견을 직접 편집해 둔 환자는 낡음 안내가 한 번(P2-66a ~ e) · 화면의 직력 표기 `직력1`·`(미입력)`·근무 기간 `-`, 출력의 빈 직종명 `직업 미입력`(P2-72f·h) · 팔꿈치 결과의 선후관계 표시(P2-74c) · 손목 결과 카드 간격(P2-93d).
- **로컬 데이터 삭제(게이트 D)**: 로컬 모드 설정 창의 "이 브라우저의 데이터"(설치본은 "이 프로그램의 데이터") — 그 브라우저에 저장된 환자 데이터·설정·내 직업 프리셋·저장된 로그인 기록을 지운다(서버 데이터는 그대로) · 랜딩·대시보드의 주의 한 줄 · 같은 브라우저의 다른 탭에서 삭제하면 로컬 모드 화면이 스스로 새로고침(ADR 0002).
- **관리자 콘솔·설정·가져오기·프리셋·EMR**: 가입 거절 확인창(설치본은 앱 대화상자)·배정 직후 재배정·처리 중 버튼 잠김·운영 경고 배너 → 운영 상태 탭·알림 처리 뒤 바로 갱신(P2-83c·e) · 설정 창 서버 주소 예시와 잠긴 주소 칸의 포트 표기(P2-87) · 일괄 가져오기 안내 이름 9곳과 팔꿈치 옛 필드 6개(FX-2), 샘플 일괄입력 파일 삭제(FX-8) · 프리셋 관리 창의 경추 작업 칩(FX-3) · EMR 일괄 추출 완료 알림에 실패 사유(FX-4).
- **서버·운영 도구**: 설치본 EMR 감사 기록이 다시 와도 감사 행은 한 번만(FX-6 — 스키마 변경 없음) · `install-caddy-host.ps1 -Reconfigure`가 앱 포트가 같아도 템플릿 변경을 반영(FX-7 — 호스트 Caddy 응답 압축을 켜는 선택 단계에 쓴다).
- **구조 정리(동작 불변)**: 모듈 매니페스트 검증·프리셋·일괄 내보내기·가져오기·서술을 모듈로(core → modules import 0) · 팔꿈치·손목 쌍둥이 한 벌 · 큰 화면 아홉 개 쪼개기 · 전역 스타일 28조각과 색 토큰(CSS에 직접 쓴 hex 0) · 옛 경로 shim 제거 · TS 줄 비율 57.9%·`@ts-nocheck` 24.
- **배포 영향**: ① DB 마이그레이션 없음, `.env.production`은 `WR_VERSION=7.3.3` ② 서버 전용 패키지 — Electron 설치본 교체 없음(7.3.2 인트라넷 설치본이 새 화면을 서버에서 받는다, 독립형 설치본은 이번 변경을 받지 않는다) ③ 패키지 폴더를 바꿀 때 이전 폴더의 `updates/`(설치본 피드)를 새 폴더로 복사 ④ 업데이트 순간 열려 있던 화면은 모두 새로고침, 설치본은 다시 실행 ⑤ 7.3.2 이미지로 DB 복원 없이 되돌릴 수 있다 — 되돌린 동안 로컬 모드로 저장한 데이터는 다시 올리기 전에 내보내 둔다 ⑥ 호스트 Caddy 응답 압축은 업데이트가 정상인 것을 확인한 뒤 따로 하는 선택 단계 ⑦ 웹(Vercel)은 main 머지 때마다 반영되므로 이 변경은 이미 웹에 나가 있다.

### v7.3.2 (2026-11-24) — EMR 감사 기록 전송 경로 수정(서버 + 인트라넷 설치본) + 운영 설정 2건 (EA-1 ~ EA-12)

운영 7.3.1 코드에 이 수정만 더해 `release/7.3.2` 가지에서 만드는 릴리스다(main의 C5·C6 리팩터링은 들어 있지 않다). 운영 절차는 `docs/UPDATE_7.3.2.md`.

- **서버 — EMR 감사 수신**: 헤더의 장치 ID가 아니라 서명한 키(PC)로 장치를 찾는다(헤더 ID는 서명 대상에만). 승인된 PC에서 같은 기관 사용자의 기록을 받는다(사용자 일치 검사 → 기관 일치). 기록의 기관은 PC의 기관, 여러 기관에 걸친 키는 행위자·기관 없이 `org_unresolved`. 이전 설치본의 기록은 `legacy_shell`·`actor_uncertain`·`burst` 표시, 새 설치본의 기록은 시작한 사용자·발생 시각을 확인해 남기고 세션과 다르면 `actor_unverified`. 서버 예약 `extra` 키를 걷어낸다(직접입력 출처는 `client_source`). 주소별 제한은 실패만 세고, PC별 제한은 응답을 늦춘다(300건 + 초당 10건).
- **서버 — 장치**: 등록이 PC 단위(같은 기관의 두 번째 사용자는 새 행 없음, 다른 기관은 거부), 해지는 PC의 모든 행, 해지된 PC의 승인 거부, 해지·승인 대기 PC의 서명된 요청은 `emr_audit_denied` 요약(PC당 10분에 한 건), 장치 목록에 지문 앞자리.
- **관리자 콘솔**: 감사 로그 "비고" 열(발생 시각·옛 설치본·행위자 불확실/미검증·몰아서 전송·기관 미확정), 디바이스 "PC" 열과 같은 PC 표시, 승인·해지 실패 한국어 문구.
- **인트라넷 설치본 7.3.2**: 새 서버 응답을 받은 뒤 EMR 버튼이 PC가 속한 기관의 로그인에서만 열림, 해지 반영(재시작 또는 다음 EMR 사용), 통신 오류로 잠기지 않음, 기록에 동작 시작 때의 사용자·시각, 재전송 회차 하나·응답별 처리(429 Retry-After·항목 단위 격리)·전송 중 추가 기록 보존. 판단 로직을 Electron 비의존 모듈로 분리해 단위 테스트(분리 전 코드와 같은 특성화). preload·IPC 변경 없음.
- **운영 설정**: 컨테이너 로그 json-file 50 MB × 5개, 백업 컨테이너 `TZ=KST-9`(크론 02:00 = 한국 시간 02:00, 백업 파일 이름·보존 태그도 한국 시간).
- **시험**: Tier-3 `scripts/tier3/emr-audit-smoke.mjs` — 7.1.4 설치본 감사 코드 사본과 현재 설치본 코드를 실서버에 대해 실행(가짜 `electron` 모듈 `scripts/lib/fakeElectron.cjs`).
- **배포 영향**: ① DB 마이그레이션 없음, `.env.production`은 `WR_VERSION=7.3.2` ② 서버를 EMR 사용이 없는 시간에 먼저 올리고 PC별로 쌓인 기록이 들어온 것을 확인한 뒤 EMR 재개 ③ 설치본은 시범 PC 한 대 뒤 나머지를 미루지 않고 교체(수동 설치 기본) ④ 서버는 7.3.1 이미지로 DB 복원 없이 되돌릴 수 있다 ⑤ 백업 시각이 바뀌는 날은 배포 직후 수동 백업 1회.

### v7.3.1 (2026-11-18) — 클라이언트 리팩터링 1차(Phase 2 P2-00 ~ P2-46b) + 최신 목록 병합 수정 7건 (#284~#361)

v7.3.0 이후 병합된 화면 쪽 변경을 묶은 Phase 2 중간 릴리스다(`docs/REFACTORING_ROADMAP.md` Phase 2 절의 "Phase 2 진행" 표). 대부분은 동작을 바꾸지 않는 구조 정리이고(골든·특성화 테스트로 고정한 뒤 진행), **동작이 바뀌는 수정 7건이 있다**. 서버는 정적 파일 캐시 헤더만 바뀌었고 7.3.0 대비 새 DB 마이그레이션은 없다. 운영 절차는 `docs/UPDATE_7.3.1.md`(운영 7.2.0에서 7.3.0을 건너뛰고 바로 올리는 한 권).

- **구조 정리(동작 불변)**: 플랫폼 어댑터(`src/platform/` — `window.electron`을 읽는 곳 1곳)·요청 계층(`src/core/api/` — 제품 코드의 raw `fetch` 0)·저장 계층(`src/core/storage/`) · 환자 목록 쓰기를 이름 붙은 전이로(`patientTx`), 앞서 실행하는 스토어와 동기화 엔진(`src/core/sync/patientSyncEngine.ts`) · `src/App.jsx`(1,004줄) → `src/app/App.tsx`(97줄, TS strict — 컨트롤러 훅 7개·작업 공간 Context 1개·ModalHost·ScreenRouter).
- **동작이 바뀌는 수정(기다리는 동안 바뀐 최신 목록을 보존)**: ① 서버 삭제를 기다리는 동안 들어온 다른 환자의 편집·동기화 결과·추가가 사라지지 않고 그사이 고른 환자를 덮지 않는다(P2-39a) ② EMR 추출·다학제 회신을 적용 시점의 최신 값에 병합 — 기다리는 동안 등록번호·재해일자가 바뀌었거나 환자가 삭제되면 적용하지 않고 완료 알림에 "건너뜀 N명"(P2-39b) ③ 평가일자 자동 설정은 편집할 수 있는 환자에만(다른 의사 담당 환자에 쓰지 않음, 인트라넷 서버 환자는 편집 락을 얻은 뒤, P2-39c) ④ 동기화가 꺼지는 순간 도착한 저장 응답은 목록에 남아 있는 환자에만 반영(P2-43a) ⑤ 일괄 가져오기는 행이 실제로 바꾼 환자만 최신 목록에 병합하고 그사이 바뀐 환자는 "건너뜀 N명"(P2-43b) ⑥ 저장할 수 없는 환자가 있을 때 약 1초마다 반복되던 요청 해소(D3, #349) ⑦ 로컬 세션으로 바뀐 직후의 탭에는 다른 탭의 토큰 갱신 알림을 반영하지 않는다(로그인 상태는 그대로, P2-46b #360).
- **성능**: 정적 파일 캐시 헤더(`/assets/*`는 1년 `immutable`, `index.html`은 매번 재검증 — 재방문 때 해시 자산을 다시 받지 않음, P2-21) · 응답 압축(`encode zstd gzip`, 인증 응답 제외)은 Docker Caddy 설정(`caddy/Caddyfile`)과 호스트 Caddy 템플릿에 들어갔지만 **호스트 Caddy(host 모드) 운영 서버에는 이번에 적용하지 않는다**(설치된 설정을 바꾸지 않음) · 일괄입력 엑셀 처리를 처음 열 때 받음(첫 화면 초기 로드 1,834 → 1,354 KiB, 받지 못하면 새로고침 안내, P2-22) · 환자가 많을 때 입력 반응(500명 입력 1글자 commit 27.9 → 2.0 ms, P2-42).
- **그 밖(화면에 거의 드러나지 않음)**: 오류 문구의 서버 주소 끝 `/` 정규화와 웹 AI 요청의 주소 선택 순서 통일(P2-12) · 직종 필터 기본값 잠복 버그(P2-28) · 불러오기 때 중복 마이그레이션 제거(P2-20) · 삭제·동기화 내부 정의 정리(P2-40d·P2-41d) · 두 preload에 `buildTarget` 추가(P2-09 — 셸은 이번에 배포하지 않으며 없으면 화면이 키로 판별).
- **배포 영향**: ① 7.3.0 대비 새 DB 마이그레이션은 없다(7.2.0에서 바로 올리면 7.3.0의 마이그레이션 0042와 테이블 소유권 이전이 함께 적용된다), `.env.production`은 `WR_VERSION=7.3.1` ② 운영이 7.2.0이면 7.3.0을 건너뛰고 바로 올린다 — 7.3.0의 DB 계정 분리·비밀번호 2개 추가·첫 EMR 감사 기록 확인을 함께 한다(`docs/UPDATE_7.3.1.md`) ③ Electron 설치본 교체 불필요 — 인트라넷 셸은 서버가 주는 화면을 연다(독립형 설치본은 이번 변경을 받지 않는다) ④ 업데이트 순간 열려 있던 화면은 모두 새로고침한다 ⑤ 7.3.0과 DB가 같으므로 7.3.0 이미지로는 DB 복원 없이 되돌릴 수 있다 ⑥ 웹(Vercel)은 main 머지 때마다 반영되므로 이 변경은 이미 웹에 나가 있다.

### v7.3.0 (2026-11-13) — 서버 리팩터링 2차(Phase 1 S7·S8·S9·S11) + DB 역할 분리(M9) + 보안 P1-22 + 체크섬 enforce (#252~#279)

v7.2.0 이후 병합된 변경을 묶은 Phase 1 마지막 릴리스다(`docs/REFACTORING_ROADMAP.md`의 Phase 1 S7~S11·M9·P1-22). 화면 동작은 거의 그대로이고, 서버 내부 구조·운영 구성·보안이 바뀐다. 운영 절차는 `docs/UPDATE_7.3.0.md`.

- **환자 저장 경로 수렴 (S7, #252~#265)**: `patient_records`에 쓰는 코드가 `server/src/db/patientRecordsRepo.ts` 한 곳으로 모였다(워크스페이스 저장·영상 적용·생성·수정·삭제·재배정·신원 정정 — 경로마다 실DB 테스트로 순서형 테스트 대체, 골든 G5 불변). 같은 새 등록번호를 두 요청이 동시에 저장하면 500이던 것이 201/200 또는 409로(#259).
- **큐 namespace (S8, #266~#269)**: 마이그레이션 **0042** — 통계 run·영상 job에 `queue_namespace`. 같은 DB를 쓰는 개발 서버·워커가 운영 작업을 가져가거나 종결하지 않는다. 다른 namespace의 통계 run 취소·영상 clip/job 접근·적용은 404. standalone 배포에 통계 플래그만 켠 경우 통계 워커는 뜨지 않는다.
- **정상 종료·관측 (S9, #270~#272)**: SIGTERM에 처리 중 요청을 마치고 워커를 멈춘 뒤(진행 중 통계 run·영상 job은 취소가 아니라 대기열로 돌아감) 풀을 닫고 종료 코드 0. 서버 로그는 JSON 한 줄씩(pino), 접근 로그(메서드·쿼리 없는 경로·상태·소요 시간·요청 ID)가 추가됐다 — 읽기 좋게 보려면 `npx pino-pretty`.
- **의존성 (S11, #273~#274)**: 서버·백업 모니터 이미지 Node 22, supertest 7, 운영 코드의 `console.*` 0.
- **DB 역할 분리 (M9, #275~#278)**: 앱이 부트스트랩 슈퍼유저 `wr_user` 대신 **`wr_app`**(소유권 없음, `audit_logs`는 INSERT만)으로 접속한다. 1회성 **`migrate`** 서비스가 `docker compose up`마다 역할 3종(`wr_owner`·`wr_app`·`wr_audit_reader`)의 비밀번호를 env 값으로 맞추고, 마이그레이션을 `wr_owner`로 적용하고, 권한을 정책대로 부여한 뒤 역할 분리 상태를 검증하고 끝난다(감사 조회 계정 비밀번호 수동 `ALTER ROLE` 없음). 앱은 미적용 마이그레이션이 있거나 자기 역할이 감사 로그를 바꿀 수 있으면 기동을 거부한다. 파티션 사이드카는 `wr_owner`로 접속하고 기동 때 한 번 실행된다. 통합 테스트도 `wr_app`으로 돈다.
- **보안 P1-22 (#279)**: 분석용 Python 프로세스(통계·영상·GPU 확인)는 서버 env 중 허용 목록만 받는다(DB 주소·비밀키 미전달) · `docker-compose.yml`의 DB 비밀번호 기본값 제거(개발 값은 `docker/dev.env`) · base compose `TRUST_PROXY` "0" 고정 · Docker Caddy 로그에서 쿼리스트링 제거.
- **마이그레이션 체크섬 enforce**: 7.2.0에서 경고만 하던 체크섬 불일치가 이제 기동 실패다(compose의 `MIGRATION_CHECKSUM_MODE: warn` 두 줄 삭제).
- **계정 전환 때 작업 화면 분리 (AS-1~AS-7, `release/7.3` #332 — main은 #326~#331·#333·#334)**: 로그아웃하면 화면의 환자 목록을 비운다(저장되지 않은 환자가 있으면 먼저 묻고, 취소하면 로그아웃하지 않는다). 다른 계정으로 로그인하면 작업 화면이 새로 시작되고, 세션 만료 뒤 같은 계정으로 다시 로그인하면 이어진다. 같은 브라우저의 다른 탭에서 다른 계정으로 로그인하면 먼저 쓰던 탭은 로그인 화면으로 간다. 로컬 작업 중 로그인하면 로컬 작업은 로컬 자동저장으로 남는다(`docs/UPDATE_7.3.0.md` "무엇이 바뀌나").
- **배포 영향**: ① `.env.production`에 `OWNER_DB_PASSWORD`·`APP_DB_PASSWORD` 추가(없으면 설정 검증에서 중단) ② `up` 전에 같은 DB를 쓰는 서버를 모두 멈춘다(0042·소유권 이전) ③ 테이블 소유자가 `wr_owner`로 바뀌고 0042가 적용되므로 7.2.x로의 이미지 롤백은 불가 — 업데이트 직전 백업 복원으로 ④ 복원 절차가 "정지 → 복원 → `up -d` → 검증"으로 바뀌었다.

### v7.2.0 (2026-11-08) — 서버 리팩터링 1차(Phase 0 안전망 · Phase 1 S1~S6·S10) + 보안 강화(SEC-A·SEC-B) + 마이그레이션 체크섬 (#186~#247)

v7.1.6 이후 병합된 변경을 묶은 릴리스다(`docs/REFACTORING_ROADMAP.md`의 Phase 0 전부, Phase 1의 S1~S6·S10, 보안 묶음 SEC-A·SEC-B). 대부분은 동작을 바꾸지 않는 구조 정리이고(계산·출력·API 응답을 골든 테스트로 고정한 뒤 진행), **보안 강화에 따른 동작 변경과 DB 마이그레이션 0038~0041이 있다**. Electron 셸 코드는 바뀌지 않았다.

- **안전망 (Phase 0, #186~#212)**: 병합 전 검증 `npm run check`(lint·typecheck·test·build:web — CI 대신 로컬)와 `npm run check:full`(+ 일회용 PostgreSQL 실DB 통합 테스트·운영과 같은 버전의 Python pytest·운영 의존성 audit·gitleaks 비밀 정보 검사). 계산·출력·서버 API·통계 엔진 요청·preload 노출 표면 골든(특성화) 테스트 G1~G10. 브라우저 하한 Chrome 108 고정과 하한 초과 기능 자동 검사(`color-mix()` 결함 수정). `.jsx` 린트, 클라이언트 타입검사(TS strict + JS checkJs, `@ts-nocheck` 래칫). npm workspaces·lock 하나·공유 패키지 always-dist(Dockerfile 4단계 재구성 — 서버 dev 의존성이 이미지에서 빠짐). `createApp(deps)` 추출, 서버 공용 테스트 하네스, 성능 기준선(`docs/PERF_BASELINE.md`). 운영 의존성 보안 패치, 미사용 `drizzle-orm`·모듈별 exportHandlers·`html2pdf.js` 제거.
- **서버 구조 정리 (Phase 1, #213~#246)**: S1 중앙 오류 처리기·`asyncHandler`(라우트의 `res.status(500)` 0개)·requestId·pino logger · S2 config를 zod 스키마로(기동 때 검증, `process.env` 직접 읽기 금지) · S3 서버 테스트를 공용 하네스로 · S4 인가 조합 `http/authz.ts`·`requirePatientAccess`·`http/lockToken.ts` · S5 큰 라우트 파일(admin·patients·videoAnalysis·workspaces·auth)을 폴더로 분할 · S6 통계 코드를 `server/src/stats/` 9개 폴더로 옮기고 엔진 래퍼·레시피 검증을 관심사별 파일로 분할.
- **보안 강화 (SEC-A #231~#233, SEC-B #234~#237)**: JWT HS256 고정·`ACCESS_TOKEN_SECRET` 32바이트 미만이면 기동 실패·미사용 `REFRESH_TOKEN_SECRET` 제거, 새 비밀번호 최대 128자 · 요청 본문 한도를 경로별로(환자·워크스페이스·자동저장·영상 분석 적용 10MB(`JSON_BODY_LIMIT`), AI 2MB, 통계 1MB, 나머지 256KB), `/api/auth/refresh`·EMR 감사 수신 속도 제한 · EMR 감사 nonce 중복을 DB에서 차단(0038)·CSV TAB·CR 이스케이프 · 로그인 ID별 실패 backoff(5회 실패 시 1분 잠금, 이후 2배씩 최대 15분, 0039) · 세션 절대 수명 12시간·유휴 24시간(0040, 이전 유휴 7일) · 가입 요청은 항상 202 접수, 승인·거절에 처리 관리자의 조직 기록(0041) · 환자 삭제 시 자동저장 항목 정리, retention CLI 기본 dry-run, 운영에서 관리자가 있으면 seedAdmin 재실행 거부.
- **마이그레이션 체크섬 (S10, #247)**: 적용한 마이그레이션 파일의 sha256을 기록하고 기동 때마다 비교한다(체크섬 열은 번호 마이그레이션이 아니라 러너가 추가, 기존 기록은 첫 기동에 채움). 7.2.0은 `docker-compose.yml`에 `MIGRATION_CHECKSUM_MODE: warn`이 고정돼 경고만 남긴다(7.3.0부터 불일치 시 기동 실패). 병합 전 `npm run check`가 기존 마이그레이션 수정을 막는다.
- **사용자에게 보이는 변화**: ① 같은 ID로 비밀번호를 5번 틀리면 잠시 로그인할 수 없다(남은 시간 안내) ② 로그인 후 12시간이 지나거나 24시간 쓰지 않으면 다시 로그인한다 ③ 웹은 로그인 화면의 "로그인 유지"를 켜지 않으면 브라우저를 닫을 때 로그아웃된다 ④ 가입 요청은 아이디 중복 여부와 관계없이 같은 접수 메시지를 보여 준다 ⑤ 관리자는 자기 조직과 조직 미배정 가입 요청만 본다.
- **배포 영향**: ① 마이그레이션 0038~0041과 체크섬 열이 첫 기동 때 자동 적용된다(업데이트 전 DB 백업, 첫 기동 로그에 `Recorded checksums for N previously applied migration(s).` 한 번) ② `WR_VERSION=7.2.0` ③ `.env.production`의 `ACCESS_TOKEN_SECRET`이 32바이트 이상인지 확인(미만이면 기동 실패), `REFRESH_TOKEN_SECRET`은 더 이상 읽지 않지만 7.1.6으로 롤백할 때 그 compose가 필수로 요구하므로 7.2.0이 자리 잡을 때까지 남겨 둔다 ④ 배포 직후 로그인한 지 12시간이 넘은 세션은 다시 로그인한다 ⑤ Electron 설치본 교체 불필요(셸 코드 변경 없음 — 화면은 서버가 제공) ⑥ Dockerfile이 바뀌었으므로(npm workspaces) 오프라인 패키지 리허설(`export-offline-package.ps1` → `verify-stack.ps1`)을 먼저 한다. 상세 절차는 `docs/UPDATE_7.2.0.md`.
- **알려진 사항**: ① P1-22(Python 자식 프로세스 env 최소화·compose 기본값 정리·Caddy 로그의 query string 제거)는 GPU·검증 스택 확인이 필요해 이번 릴리스에 없다 ② 오류 응답 세부가 일부 바뀌었다 — 없는 `/api` 경로는 JSON 404, 통계 워크벤치가 꺼져 있으면 `/api/stats`는 인증 전에 404, 조직 없는 세션의 일부 응답 400→403(앱 화면 동작은 같다).

### v7.1.6 (2026-11-04) — 운영 패치: 호스트 Caddy 시범 설치·8443 전환·롤백 도구 · 호스트 CA 사본 백업 · 검증 스택 수용 시험 · 운영 절차 (#178~#184)

v7.1.5 이후 병합된 운영·배포 변경을 묶은 **서버 전용 패치**다. **앱 코드·Electron 셸·DB 스키마는 7.1.5와 같다**(마이그레이션 없음, 설치본 교체 불필요). Caddy를 Windows 호스트 서비스로 옮겨 관리자 콘솔의 감사 로그·세션·장치에 접속자 실제 IP를 남기는 작업의 **2·3단계 도구와 절차**를 담는다. **이 업데이트 자체는 접속 방식을 바꾸지 않는다** — 업데이트 뒤에도 8443은 Docker Caddy가 맡고, 시범 설치(2단계)와 8443 전환(3단계)은 따로 시간을 잡아 `docs/PRODUCTION_RELEASE_PLAN.md` 9절대로 한다.

- **caddy.exe 고정·패키징 (#179)**: `caddy/CADDY_VERSION`(2.11.7)과 zip·exe SHA-512를 저장소에 고정하고, 빌드 PC의 `scripts/fetch-caddy.ps1`이 내려받아 대조한다. 오프라인 패키지에 `caddy-host/`(caddy.exe·LICENSE·설치 스크립트·템플릿)를 넣고 `release-manifest.json`의 `caddyHost`에 버전·해시(보안 프로그램 허용 기준 `exeSha512`)를 기록한다. 이후 패키지를 만들 때는 `fetch-caddy.ps1`이 먼저 필요하다.
- **호스트 Caddy 시범 설치 `install-caddy-host.ps1 -Install/-Status/-Uninstall` (#181)**: 시범 포트(9443/9080)에서 서비스 `wr-caddy`(sc.exe, NT AUTHORITY\LocalService, 실패 시 재시작)를 설치한다. CA는 클라이언트 지문·CA 백업·Docker 볼륨 세 지문이 같을 때만 읽기 전용으로 복사하고, 설치 폴더 ACL을 CA 복사 전에 잠근다(관리자·SYSTEM만 쓰기, CA·로그는 서비스 계정만 읽기, junction·사용자 소유 폴더 거부). 관리 API·HTTP/3를 끄고 로그의 URL 쿼리 문자열(환자 검색어)을 지운다(`caddy/Caddyfile.host.template`). Windows PowerShell 5.1 호환.
- **8443 전환·롤백·재구성 `-Cutover/-Rollback/-Reconfigure` (#182)**: 전환은 셸 변수·실행 중인 caddy 컨테이너의 compose 라벨·바뀐 뒤의 compose 구성(앱 루프백·같은 CA 볼륨·같은 도메인)을 먼저 검사한 뒤, env의 `WR_CADDY_HTTPS_BIND`/`WR_CADDY_HTTP_BIND` 두 줄만 고치고 **Docker Caddy 컨테이너만** 다시 만들어(`up -d --no-deps caddy`) 루프백(18443/18080)으로 비켜 세운다. 실패하면 스스로 Docker Caddy로 돌아간다. 롤백은 서비스를 Disabled로 두고 그 두 줄만 되돌린다(`WR_VERSION`·비밀번호는 그대로). env는 원본 ACL로 독점 생성한 임시 파일을 거쳐 교체하고(BOM·줄마다의 줄바꿈 보존), 전환 기록(`host-mode.json`)으로 중단된 전환을 롤백이 마무리한다. 변경 동작은 머신 범위 잠금으로 한 번에 하나만 실행된다.
- **검증 스택 호스트 모드·수용 시험, CA 사본 백업 (#183)**: `verify-stack.ps1`이 host 모드를 알아보고(8443을 쥔 `wr-caddy`를 정상으로 본다) 새 동작 `accept`가 출발지별 감사 IP·로그인 제한 버킷 분리·8 KiB 헤더를 확인한다. `backup-caddy-ca.ps1 -SourceDir`는 관리자만 읽을 수 있는 호스트 CA 사본을 컨테이너 표준입력으로 넘겨 메모리에서 SHA-256을 대조한 뒤에만 암호화한다(평문은 디스크에 남지 않는다).
- **운영 절차 (#184)**: `PRODUCTION_RELEASE_PLAN.md` 9절(사전 준비·시범·전환·사후 확인·평소 운영·롤백·제거·알려진 한계), 7-1 상황별 CA 복구, 1절 방화벽 포트 정정(8443/8080), `INTRANET_DEPLOYMENT.md`·로드맵 보강.
- **운영 수정 (#178, #180)**: 서버 전용 export가 `release\`에 남은 이전 버전 설치본 yml 때문에 실패하던 문제를 고쳤다. 운영 서버(Windows PowerShell 5.1)에서 실패하던 업데이트 안내서 명령을 고치고, 백업 반출 스크립트 2종(`export-backup-snapshot.ps1`·`register-backup-export-task.ps1`)을 패키지 `scripts\`에 넣었다.
- **배포 영향**: ① 마이그레이션 없음 ② `WR_VERSION=7.1.6`(`WR_CADDY_*_BIND`는 직접 넣지 않는다 — 전환 스크립트가 넣고 뺀다) ③ Electron 설치본 교체 불필요 — 서버 전용 패키지라 7.1.5 폴더의 `updates/`를 통째로 옮긴다 ④ 업데이트 뒤 `caddy-host\caddy.exe version`으로 보안 프로그램 반응을 먼저 확인한다 ⑤ 7.1.5를 먼저 배포·관찰한 뒤 올린다(`docs/UPDATE_7.1.6.md`).
- **알려진 사항**: ① caddy.exe에는 코드 서명이 없다(보안 프로그램 허용 협의 필요) ② 개발 PC 검증 스택에서 관리자 리허설로 설치·전환·롤백·중단 복구·자동 복귀를 확인했으나, 운영 서버(구버전 Docker Desktop·Compose v2.22.0)에서는 아직 실행하지 않았다 — 2단계(시범)를 먼저 한다 ③ NAT·강제 프록시를 거친 연결은 그 장비의 IP로 남는다(Electron 설치본은 직접 연결).

### v7.1.5 (2026-10-28) — 운영 패치: 앱 루프백 게시(접속자 실제 IP 보존 1단계) · 기동 전 게시 점검 · Caddy 내부 CA 키 백업 · 설치본 검증 스택 (#173~#176)

v7.1.4 이후 병합된 운영·배포 변경을 묶은 **서버 전용 패치**다. **앱 코드·Electron 셸·DB 스키마는 7.1.4와 같다**(마이그레이션 없음, 설치본 교체 불필요). 관리자 콘솔의 감사 로그·세션·장치 IP가 모두 같은 값으로 찍히는 문제(Docker Desktop의 포트 포워더가 접속자 IP를 가림)를 고치려고 Caddy를 Windows 호스트 서비스로 옮기는 작업의 **1단계**를 담는다 — 이 릴리스는 접속 방식을 바꾸지 않고 앱에 서버 PC 전용 뒷문만 만든다(호스트 Caddy 시범·8443 전환은 이후 릴리스).

- **앱 루프백 게시 (#176)**: `docker-compose.prod.yml`이 앱을 `127.0.0.1:${WR_APP_PORT:-3001}`에만 게시한다(이전: 게시 없음). 호스트 주소는 파일에 고정하고 변수는 포트 번호만 받아 env 파일·셸 값으로 전 주소 게시가 될 수 없다(`WR_APP_PORT=0.0.0.0:3001`은 Compose가 주소 오류로 중단). base의 앱 게시는 개발 전용 `docker-compose.override.yml`로 옮겼고(개발 동작 불변), Caddy 게시 주소는 `WR_CADDY_HTTP(S)_BIND`로 바꿀 수 있게 했다(기본값 8080/8443 그대로). 운영 Compose v2.22.0은 `!override` 태그를 오류 없이 무시하므로(공식 바이너리 실측) 병합 태그에 기대지 않는다. 예제 env의 `DEV_PORT`는 `WR_APP_PORT=3001`로 바뀌었고 기존 `.env.production`의 `DEV_PORT=` 줄은 무시된다.
- **기동 전 게시 점검 `scripts/check-app-publish.ps1` (#176)**: 읽기 전용, Windows PowerShell 5.1. 셸의 `WR_APP_PORT`·`WR_CADDY_*_BIND`가 env 파일을 덮어쓰는지, 해석된 게시가 `127.0.0.1`·env 포트인지, 그 포트를 이 프로젝트의 app 말고 다른 컨테이너·프로세스가 쓰는지(실제 HostIp/HostPort 매핑과 compose 라벨로 판별), Docker 엔진이 루프백 게시를 지키는지(Docker Desktop, 또는 Linux Engine 28.0.0 이상 — 이전 엔진은 같은 L2 네트워크에서 localhost 게시 포트에 닿는다, moby#45610)를 확인한다. `install-prod.ps1`이 compose up 전에 실행하고 오프라인 패키지에 포함된다.
- **Caddy 내부 CA 키 백업 `scripts/backup-caddy-ca.ps1` (#175)**: 내부 CA 키가 든 `caddy_data` 볼륨은 일일 DB 백업 대상이 아니었다(잃으면 모든 PC에 루트 인증서 재설치). DB 백업과 같은 GPG 공개 키로 암호화해 내보내는 스크립트와 복구·지문 대조 절차(`PRODUCTION_RELEASE_PLAN.md` 7-1)를 추가하고, 볼륨 정책 문서의 "재생성 가능" 서술을 정정했다.
- **설치본 검증 스택 `scripts/verify-stack.ps1` (#174, 개발 PC 전용)**: 오프라인 패키지의 compose·이미지를 그대로 띄워 인트라넷 설치본을 시험하는 스택(프로젝트 `wr-verify`)을 켜고 끈다. #176에서 앱 포트 13001(개발 서버 3001 회피)·셸 변수 거부·루프백 게시 검사·실제 포트 매핑 기반 점유자 판별을 더했다.
- **리팩터링 로드맵 (#173)**: `docs/REFACTORING_ROADMAP.md` 추가(Phase H 결과 반영).
- **배포 영향**: ① 마이그레이션 없음 ② `WR_VERSION=7.1.5` ③ **업데이트 전에 `.\scripts\check-app-publish.ps1`을 실행한다**(포트 3001이 이미 쓰이면 `WR_APP_PORT`로 다른 번호) ④ Electron 설치본 교체 불필요 — 서버 전용 패키지(`-AllowMissingElectronInstaller`)라 새 패키지의 `updates/`가 비어 있으므로 7.1.4 폴더의 `updates/`를 통째로 옮긴다 ⑤ 운영 점검 "app 포트 미노출"의 기준이 "`port app 3001` 빈 출력"에서 "`127.0.0.1`에만 게시, LAN에서 거부"로 바뀌었다 ⑥ 7.1.4를 먼저 배포·관찰한 뒤 올린다(`docs/UPDATE_7.1.5.md`).
- **알려진 사항**: ① 점검은 운영 `docker info`가 OperatingSystem을 "Docker Desktop"으로 보고한다고 가정한다(개발 PC에서 확인, 운영 서버 값은 미확인 — 다르면 점검이 중단한다) ② 따옴표·인라인 주석이 붙은 `WR_APP_PORT` 값은 점검이 거부한다(숫자만 적는다) ③ 접속자 실제 IP 기록은 아직 바뀌지 않는다 — 다음 단계(호스트 Caddy 시범 → 8443 전환)에서 이루어진다.

### v7.1.4 (2026-10-18) — 보안 핫픽스: 워크스페이스 저장 인가 · 임시 비밀번호 강제 변경 · Electron IPC·권한 가드 · AI 3경로 비식별 입력 · 업데이트 피드 서명 · multer 2.x·xlsx 0.20.3 (#159~#167, #169~#172)

v7.1.3(운영 배포 완료) 이후 병합된 보안 핫픽스(Phase H의 HF1~HF9)를 묶은 패치 릴리스다. 기능 추가 없이 보안 결함을 닫는 것이 목적이고, **DB 마이그레이션은 없다**(0036·0037은 7.1.3에 포함). 통계 계산·카탈로그·결과 스키마 버전도 바뀌지 않아 분석 캐시는 그대로다. 사용자에게 보이는 동작 변경은 아래 "동작 변경"에 모았다. **7.1.3과 달리 Electron 셸(`main.js`·preload) 변경이 있어 설치본 교체가 필요하다.** 업데이트 피드 서명(HF8)은 처음에는 7.1.5로 나눌 계획이었으나, 셸 교체를 PC마다 두 번 하지 않도록 이 릴리스에 합쳤다.

- **HF1 — 워크스페이스 저장 인가 (#159)**: 워크스페이스 저장이 조직 안의 다른 사용자 환자를 담당의·revision·편집 락 검사 없이 덮어쓸 수 있었다. 저장은 환자별로 담당의(또는 관리자)·서버 revision 일치·편집 락을 확인하고, 통과하지 못한 환자는 쓰지 않으며(스냅샷 목록에는 남는다) 응답에 제외 사유(담당의 아님·충돌·타인 편집 중)를 돌려준다. 같은 환자 id의 동시 최초 저장 경합은 id별 advisory lock으로 직렬화한다. 클라이언트는 응답을 반영해 충돌·락 환자를 기존 충돌 해결 화면으로 보내고, 저장 직후 revision·담당의를 갱신해 본인 환자가 읽기 전용으로 잠기거나 자기 저장과 충돌하지 않게 한다. 거절은 감사 로그(`workspace_patient_write_rejected`)에 남는다.
- **HF2 — 임시 비밀번호 강제 변경 (#160)**: 관리자가 비밀번호를 초기화한 계정이 변경 전에도 모든 API를 쓸 수 있었다. `mustChangePassword` 세션은 `/api/auth/me`·`/api/auth/change-password` 외 전부 403 `PASSWORD_CHANGE_REQUIRED`다. Electron은 이 상태에서 EMR 디바이스 등록 요청을 보내지 않아(IP 제한 소모 방지) 비밀번호 변경 직후 등록이 진행된다.
- **HF3 + HF9(Electron) — IPC·권한·내비게이션 가드 (#162)**: preload의 이벤트 구독이 IPC 이벤트 객체를 노출하지 않고 해제 함수를 돌려준다. 인트라넷 빌드는 독립형 전용 채널(`analyze-ai`·`load-legacy-data`·`fs-*`)을 아예 등록하지 않고, 모든 IPC 핸들러가 송신 창을 검증한다. 권한 요청은 `clipboard-sanitized-write`(관리자 콘솔의 임시 비밀번호 복사)만 허용하고 나머지는 거부하며, 새 창은 전부 차단하고 독립형 빌드는 내비게이션 가드(`file://`·개발 `localhost`·`blob:`만 허용)를 둔다.
- **HF4 + HF9(서버) (#161)**: `/api` 응답에 `Cache-Control: no-store`를 붙인다(환자 정보 응답이 중간 캐시에 남지 않게). 동작하지 않던 CSRF 예외 경로를 제거했고 `.dockerignore`를 보강했다.
- **HF5 — multer 1.x → 2.4.0 (#163)**: 알려진 취약점 4건이 있던 업로드 라이브러리를 올리고 영상 업로드에 `files: 1`·`fields: 0` 제한을 둔다. 종결 경계 없이 끊긴 업로드가 임시 파일을 남기던 것도 해소된다(구 버전에서 실측). 정상 업로드 동작은 같다.
- **HF6 — xlsx 0.18.5 → 0.20.3 (#164)**: 프로토타입 오염·ReDoS 취약점이 수정된 SheetJS 공식 배포본(`cdn.sheetjs.com` 타르볼, lock에 해시 고정)으로 교체했다. 같은 입력의 읽기·쓰기 결과를 두 버전에서 비교해 동일함을 확인했다. **빌드 환경이 `cdn.sheetjs.com`에 접근할 수 있어야 한다**(`npm ci`가 타르볼을 받는다).
- **HF7 — AI 3경로 비식별 구조화 입력 (#165~#167)**: 외부 AI 벤더로 환자 보고서 전문이 나갈 수 있던 문제를 닫았다. 세 경로(인트라넷·Electron 독립형·웹)가 모두 숫자·불리언·열거형만 담은 구조화 입력을 받고, 프롬프트는 받는 쪽이 직접 조립한다(이름·등록번호·생년월일·직종명·상병명·자유 서술은 보내지 않는다).
  - **계약 (#165)**: `@wr/contracts`에 `aiModels`·`aiAnalysis`·`aiPrompt` 추가(동작 변경 없음).
  - **인트라넷 (#166)**: `/api/ai/analyze`가 `{ input, fullReport? }`만 받는다. `fullReport`(보고서 전문, 60,000자 이하)는 내부 LLM 설정(`AI_PROVIDER=internal`)에서만 허용하고 외부 벤더 설정에서는 400으로 거부한다. 업스트림 오류 상세는 응답에 싣지 않고(502/504), 사용자당 분당 20회·`AI_TIMEOUT_MS`(기본 60초) 제한을 둔다. 운영은 `AI_PROVIDER=none`이라 이 경로는 내부 LLM 도입 전까지 휴면이다.
  - **웹 Vercel·Electron 독립형 (#167)**: 웹 함수는 Origin 허용 목록 → 클라이언트 토큰(`X-WR-Client`, 필터 용도) → Upstash 속도 제한(IP 분당 10·일당 100 + 전역 일일 예산 `WEB_AI_DAILY_BUDGET`, 호출 횟수 기준) → 구조화 입력 → 모델 허용 목록 순으로 검사하고, 설정이 빠지면 열어 두지 않고 503으로 닫는다(fail-closed). Redis 시간 초과도 장애로 취급한다. Electron 독립형은 모델명 허용 목록·60초 제한·1MB 응답 상한·오류 비노출을 적용한다. Vercel이 함수를 CommonJS로 변환하므로 계약은 `.cjs` 빌드로 가져온다(미리보기에서 `ERR_REQUIRE_ESM`으로 함수가 로드되지 않던 문제를 재현·수정, 회귀 테스트 포함).
- **HF8 — 업데이트 피드 서명 (#169~#172)**: 자동 업데이트(electron-updater)의 sha512 검사는 yml이 적어 둔 해시와 설치본만 맞춰 볼 뿐이라, `/updates/`에 쓸 수 있는 쪽이 설치본과 yml을 함께 바꿔치기하면 통과했다. `<channel>.yml`에 **Ed25519 서명(`<channel>.yml.sig`)** 을 붙이고, 셸이 내장 공개 키로 서명을 확인한 뒤에만 설치본을 내려받는다.
  - **검증 (#169·#170)**: 서명 확인 → YAML 파싱 → `electron-updater`가 받은 정보와 깊은 비교 순서로, 서명되지 않은 입력은 YAML 파서에 넣지 않는다. `autoDownload=false`로 바꾸고 서명 게이트가 `downloadUpdate()`를 부르는 유일한 경로다. 서명 없음·다른 키·바꿔치기·정보 불일치·공개 키 없음·검증 중 오류는 모두 다운로드하지 않는다(fail-closed). 거부는 메뉴에 "업데이트 서명 검증 실패 (n회)"로 표시하고 15분 → 1시간 간격으로 다시 확인한다. 셸에는 사용자가 릴리스 PC에서 만든 키 쌍의 공개 키(지문 `f87a108f…`)가 내장되며, 비밀 키와 암호는 저장소·서버 어디에도 없다.
  - **다운로드 실패 재시도 (#171)**: 서명을 통과한 뒤 다운로드가 연속 실패해도 15분 → 1시간으로 늘어나도록 실패 횟수 초기화를 다운로드 완료 시점으로 옮겼다(기존부터 있던 한계).
  - **서명 도구·패키징 (#169·#172)**: `scripts/sign-update-feed.mjs`(`--generate-keypair`는 저장소 안에 만들지 않고 비밀 키를 출력하지 않으며, `--sign`, `--verify`는 비밀 키 없이 재검증한다). `export-offline-package.ps1 -UpdateSigningKey`가 서명 → 사전 검증 → `electron/`·`updates/`에 yml + `.sig` 쌍 복사 → 복사본 재검증 순으로 진행하며 키가 없으면 실패한다(서명 생략은 `-AllowUnsignedUpdateFeed`로만). `release-manifest.json`에 `updateFeedSigned`를 기록한다.
  - `js-yaml`을 `^4.3.2` 직접 의존성으로 올렸다(npm audit의 high 4건 해소). `electron-updater` 6.1.9는 올리지 않았다 — 해당 권고는 미서명 설치본·토큰 없는 피드 구성에는 적용되지 않는다.
- **동작 변경(사용자에게 보이는 것)**: ① 워크스페이스 저장 뒤 "담당의가 아니어서 환자 데이터가 서버에 반영되지 않은 환자 N명(저장 목록에는 포함됨)", "서버에 더 새로운 버전이 있어 반영되지 않은 환자 N명", "다른 사용자가 편집 중이라 반영되지 않은 환자 N명" 안내가 나올 수 있다(충돌·편집 중 환자는 기존 충돌 해결 화면으로 간다). ② 비밀번호를 초기화받은 계정은 비밀번호를 바꾸기 전에는 다른 기능을 쓸 수 없다. ③ AI 입력은 직력 31개 이상·상병 21개 이상·직력별 작업/구간 31개 이상이면 거부되고 사유 메시지가 나온다(이전에는 일부가 조용히 누락된 채 분석됐다). ④ 웹 AI는 Vercel 환경변수가 없으면 503으로 닫힌다. ⑤ 자동 업데이트는 서명이 검증된 피드만 받는다 — `updates/`에는 yml과 `.sig`를 한 쌍으로 둬야 하고, yml만 복사하면 모든 PC가 업데이트를 거부한다.
- **배포 영향**: ① 마이그레이션 없음 ② 운영 `.env.production`의 `WR_VERSION=7.1.4` ③ 선택 `AI_TIMEOUT_MS`(기본 60000, 운영은 AI 휴면) ④ **Electron 설치본 교체 필요**(셸 변경) ⑤ 웹 Vercel은 `WEB_AI_CLIENT_TOKEN`·`VITE_WEB_AI_TOKEN`(같은 값)·`UPSTASH_REDIS_REST_URL/TOKEN` 등을 Production·Preview 양쪽에 등록해야 하며 `vercel.json`에 `installCommand`가 추가됐다 ⑥ 패키지·이미지 빌드 PC는 `cdn.sheetjs.com` 접근이 필요하다 ⑦ **패키지를 만드는 릴리스 PC에 서명 키가 필요하다**(`export-offline-package.ps1 -UpdateSigningKey`, 키가 암호 보호면 환경변수로 암호). 서버에는 키·암호·새 환경변수가 필요 없다.
- **알려진 사항**: ① 7.1.4 서버 + 7.1.3 이하 셸 조합에서, 장치 상태가 `active`가 아닌 PC가 임시 비밀번호로 로그인하면 비밀번호 변경 뒤에도 EMR 디바이스 등록 요청이 최대 20분 늦어질 수 있다(앱 재시작이면 즉시 해소, 7.1.4 셸에는 없음). ② **7.1.3 이하 셸은 서명 검증기가 없어 서명 없는 피드로 7.1.4를 받는다 — 이 한 번의 전환은 서명 보호 밖이다**(고위험 PC는 수동 설치). 서명 키를 분실하면 모든 PC에 셸을 재배포해야 하며, 설치본 자체의 코드서명(Authenticode)은 여전히 없다. ③ 내부 LLM은 GPU 미확보로 구축되지 않았고 compose의 `AI_INTERNAL_*` 전달은 도입 시점으로 미뤘다. ④ **Electron 설치본 수동 점검(실기기 업데이트 시험 포함)은 7.1.4 최종 설치본으로 한 번에 수행하며, 통과 전에는 배포하지 않는다**(`docs/UPDATE_7.1.4.md` "배포 전 점검").

### v7.1.3 (2026-10-09) — 제한 데이터 열람 권한자 소수 셀 해제를 회귀·이변량·상관행렬·예측으로 확장 + 예측 추정 불가 시 완전사례 인원 표시 + 통합 테스트 기대값 정정 (#150~#155)

v7.1.2 문서 반영(#148·#149) 이후 병합된 여섯 건을 묶은 패치 릴리스다. v7.1.2에서 기술통계에만 적용되던 제한 데이터 열람 권한자(`stats.export_limited_rows`)의 소수 셀(1~9명) 공개 제한 해제가 회귀·이변량·상관행렬·예측으로 확장되어 통계 워크벤치의 모든 분석에 적용된다. 권한이 없는 사용자의 화면·결과와 기존 통계 캐시는 바뀌지 않는다.

- **전 분석 모드로 소수 셀 해제 확장 (#150~#153)**: 권한자는 소수 인원(1~9명) 때문에 통째로 가려지던 결과를 볼 수 있다. 풀리는 것은 소수 셀 판정뿐이고, 통계적 계산 가능 조건과 차분(differencing) 제한은 풀지 않는다.
  - **풀리는 것**: 회귀(공개통제 ③과 전체 N<10), 이변량(쌍 포함/제외 인원, 방법 사유 가림, 그룹·표 칸 n, 제외 사유 상세, 그룹별 이상치 수, 산점도 그리드), 상관행렬(쌍별 포함/제외 인원), 예측(공개통제 ②와 곡선의 소수 인원 구간 병합).
  - **풀리지 않는 것**: 회귀의 완전사례 30·EPV·rank·분산 0 등, 이변량·상관행렬의 반복측정 게이트·그룹 수·표 차원·엔진 계산 불가, 예측의 최소 50명·사건/비사건 각 25명·EPV 10·fold 클래스 누락·수렴·작업량 상한, 그리고 모든 분석의 differencing. 그래서 사건이 1~9명인 예측은 "억제" 대신 `INSUFFICIENT_EVENT_PERSONS`(사건/비사건 인원 부족) 사유가 보인다.
  - **조회 시 재계산 (회귀 #150·이변량 #151)**: 기술통계와 같은 방식이다. 원본 행이 남아 있으므로 응답 시점에 소수 셀 게이트만 끈 컨텍스트로 다시 계산하고 저장하지 않는다(`stats_runs.result`는 집계본 그대로). 해제 후 선택한 방법이 실행 불가로 드러나면(예: 반복측정) 집계본에 `unavailable_method_not_executable` 상태를 붙여 돌려준다(이변량은 대신 사유가 붙은 억제 결과를 해제본으로 보낸다). 회귀 점별 진단처럼 엔진을 한 번 더 부르는 단계 뒤에는 권한을 다시 확인하고, 회수됐으면 해제본·진단값을 버리고 일반 응답으로 돌려보낸다.
  - **실행 시 해제본 저장 (상관행렬 #152·예측 #153)**: 이 두 분석은 성공 직후 원본 행을 지워 조회 때 다시 계산할 수 없고 예측은 계산에 수 분이 걸린다. 그래서 요청 시점에 권한자였던 실행(`requested_disclosure_profile='lift_eligible'`, `execution_digest` 입력이라 권한자·비권한자 캐시가 섞이지 않음)은 워커가 권한을 다시 확인한 뒤 엔진을 한 번만 돌려 일반본(`result`)과 해제본(`limited_result`, 마이그레이션 0037)을 함께 저장한다. 해제본은 일반 조회 컬럼 목록·캐시 적중·CSV 경로가 읽지 않으며, 조회는 조회자의 현재 권한 확인 → 해제본 조회 → 재확인 → strict 감사(실패 시 500, 일반본으로 강등하지 않음) 뒤에만 내보낸다. 접수 뒤 워커 시작 전에 권한이 회수되면 일반 억제 결과로 종결하고, 해제본 없는 행은 캐시에 남기지 않는다(`cacheable=false`).
  - **해제 후에도 결과가 없을 때의 사유**: 이변량 `bivariate.unavailableReason`(방법 사유 또는 엔진 계산 불가 사유), 상관행렬 억제 셀 `reasonCode`(`REPEATED_MEASURES_NOT_ALIGNED`·`NOT_COMPUTABLE`)를 카드·히트맵에 보여 준다. 일반 응답에는 붙지 않는다(소수 인원 때문인지 통계 불가인지 구분되지 않게 하는 기존 원칙 유지). 남은 억제 셀이 있으면 상관행렬의 보정 p값은 계속 비공개다.
  - **미리보기**: 공개 게이트가 닫히면 방법 목록이 비어 권한자도 실행 버튼이 잠기던 문제를, 미리보기가 소수 셀을 푼 기준으로 방법 목록을 만들게 해 해소했다. 가려진 것이 없으면 권한 조회를 하지 않는다.
  - **그 밖**: 모든 분석 결과에 "소수 인원 보호가 해제된 결과" 배너가 뜨고, CSV 내보내기는 계속 집계본만 나간다. 권한을 받기 전에 만든 상관행렬·예측 실행은 해제본이 없어 같은 실행 ID로는 풀리지 않고(`unavailable_source_missing`) 다시 실행해야 한다.
- **예측 추정 불가 시 완전사례 기준 인원 표시 (#155)**: 권한자의 예측 결과가 "사건/비사건 인원 수가 부족합니다"로만 나와, 미리보기의 사건/비사건 수(결과변수만 관측된 인원)와 예측이 실제로 쓰는 완전사례(예측변수 값이 모두 있는 사람)가 다를 때 이유를 알 수 없었다(예: 미리보기 비사건 138명인데 완전사례는 8명). 해제본의 추정 불가 카드에 전체·사건·비사건 인원을 필요 기준(50·25·25명 이상)과 충족/부족 판정으로 함께 보여 준다. 필요 기준은 서버 정책의 클라이언트 사본이며 서버 정책과 같은지 확인하는 테스트가 있다.
- **통합 테스트 기대값 정정 (#154)**: `knee.relatedness.max` 표시값이 구간 최댓값에서 구간 중점으로 바뀐(2026-09-26) 뒤 낡은 채 계속 실패하던 통합 테스트 3건의 기대값을, 하드코딩 대신 실제 계산 함수와 정의에서 독립 계산하도록 고쳤다. 서버 코드 변경은 없다.
- **버전 상수**: `CATALOG_VERSION` v31-knee-load-weighted-cumulative, `RESULT_SCHEMA_VERSION` v11-limited-disclosure, `SUPPRESSION_RULE_VERSION` v7-discrete-other-merge(모두 변경 없음) — 기존 분석 실행 결과(캐시)는 그대로 재사용된다. 새 캐시 구분(`lift_eligible`)은 권한자가 실행한 상관행렬·예측에만 적용된다.
- **배포 영향**: ① 마이그레이션 0037(서버 기동 시 자동 적용 — `stats_runs.limited_result` 컬럼과 CHECK 2개 추가. 운영이 v7.1.1이면 v7.1.2의 0036(권한 설명 UPDATE)과 0037 두 개가 새로 적용되고, v7.1.2를 이미 배포했다면 0037 하나다) ② 운영 `.env.production`의 `WR_VERSION=7.1.3` ③ 기존 저장 레시피·캐시는 영향 없음.
- **알려진 사항**: ① 해제본은 권한자가 실행할 때만 저장되고 행과 함께 만료(기본 168시간)될 때 삭제된다. ② 회귀·이변량의 조회 시 재계산이 엔진 timeout(기본 30초) 안에 끝나지 않으면 집계본과 `unavailable_computation_failed`를 돌려준다. ③ 이변량 미리보기는 방법 목록이 가려져 있을 때만 소수 셀을 푼 기준으로 바뀐다. ④ 해제된 화면에는 소수 인원이 그대로 보이므로 화면 캡처·반출·공유에 주의해야 한다.

### v7.1.2 (2026-10-09) — 무릎 노출 변수 직력 기간 가중평균·누적 개편 + 대표 직종명 disease grain 선택 + 제한 데이터 열람 권한자 기술통계 소수 셀 해제 + 오프라인 패키징 수정 (#143~#147)

v7.1.1 문서 반영(#142) 이후 병합된 다섯 건을 묶은 패치 릴리스다. 통계 워크벤치의 무릎 쪼그려앉기·중량물 변수가 직업력 단순합에서 직력 기간 가중평균·누적으로 바뀌었고, 대표 직종명을 상병(disease) grain에서도 고를 수 있게 되었으며, 제한 데이터 열람 권한자는 기술통계의 소수 셀 제한을 응답 시점에 해제해 볼 수 있다. 운영에는 v7.1.1까지 배포되어 있고 이 버전이 다음 배포 대상이다.

- **무릎 쪼그려앉기·중량물 변수 개편 (#146·#147, 카탈로그 v30·v31)**: 직업력 단순합이던 `knee.case.sumSquattingMinutesPerDay`·`knee.case.sumDailyLoadKg`를 삭제하고 같은 방식의 변수 4개로 교체했다. 단순합은 직력이 많을수록 값이 부풀고 기간이 반영되지 않았다.
  - **가중평균**: `knee.case.weightedSquattingMinutesPerDay`(분/일)·`knee.case.weightedDailyLoadKg`(kg/일) = Σ(노출값 × 종사 연수) ÷ Σ 종사 연수.
  - **누적**: `knee.case.cumulativeSquattingHours`(시간 = Σ 분/일 ÷ 60 × 연간 근무일 × 종사 연수)·`knee.case.cumulativeLoadTon`(톤 = Σ kg/일 ÷ 1000 × 연간 근무일 × 종사 연수). 예: 3000kg·2년 + 2000kg·8년(근무일 250) → 가중평균 2200 kg/일, 누적 5500톤.
  - **공통 규칙**: 네 변수가 한 구현을 공유한다. 신체부담평가 미포함 직력은 분자·분모에서 제외하고 전부 미포함이면 `not_applicable`, 노출값이 blank인 직력은 건너뛰며 입력한 0은 정상 0, 손상값·기간/근무일 invalid는 부분값 없이 `not_entered`+`invalid`, 노출값을 입력했는데 기간(누적은 근무일 포함)이 blank면 `not_entered`다. 종사 연수는 `job.identity.tenureYears`와 같은 엄격 규칙(`jobTenure.ts`)을 쓴다. 평가자 판정의 근거 입력값이라 예측 predictor로 허용하되 용도는 "판정 일관성 점검"이다.
  - **옛 변수**: 서버가 `UNKNOWN_VARIABLE`로 거부하고 화면이 대체 변수를 안내한다. 값의 의미가 달라 자동으로 바꾸지 않는다. 카탈로그는 analytics-core 83개(case 50 / job 19 / disease 14) + 서버 전용 2개 = 통합 85개.
- **대표 직종명 disease grain 선택 (#146)**: `job.rollup.longestTenureJobNameNormalized`는 유사식별자·고카디널리티라 case→job/disease 복제가 일괄 차단돼 있었다. 이 변수에만 `broadcastToGrains: ['disease']` 변수별 예외를 두어 상병 grain에서 선택할 수 있게 했다(일반 규칙과 job grain 차단은 그대로, 허용 목적은 연관성만). 플래그는 카탈로그 DTO 계약으로 클라이언트에 전달된다. 기술통계 억제가 고유 인원 기준이라 상병 행 복제로 소수 셀이 우회되지 않는다.
- **제한 데이터 열람 권한자의 기술통계 소수 셀 해제 (#145)**: 결측 인원이 1~9명이라는 이유로 변수 전체가 비공개되던 문제를 줄이기 위해, `stats.export_limited_rows` 권한자에게는 기술통계(일반 + 담당의 층화)의 범주별 억제·"기타" 병합·결측 연결 억제·total 강제 억제를 응답 시점에 해제한다. 캐시에는 집계 결과만 저장하고 해제는 조회자의 현재 권한으로 원본 행에서 다시 계산하며, 계산 뒤 공개·감사 직전에 권한을 재검사한다. 일반 사용자의 억제 규칙은 그대로다. 결과·미리보기 계약에 `limitedDisclosure`를 추가했고 마이그레이션 `0036`은 관리자 콘솔 권한 설명 문구만 갱신한다.
- **오프라인 패키징 수정 (#143·#144)**: 패키지에 `updates/` 디렉터리를 포함하고(설치본·`.blockmap`·`latest.yml`), 콘솔 인코딩이 cp949일 때 한글 설치본 파일명이 깨져 설치본이 패키지에서 조용히 빠지던 문제를 고쳤다(검증기 출력을 ASCII로 고정, 복사 실패 시 중단).
- **버전 상수**: `CATALOG_VERSION` v31-knee-load-weighted-cumulative, `RESULT_SCHEMA_VERSION` v11-limited-disclosure, `SUPPRESSION_RULE_VERSION` v7-discrete-other-merge(변경 없음) — 기존 분석 실행 결과는 재사용되지 않고 새 규칙으로 다시 계산된다.
- **배포 영향**: ① 마이그레이션 0036(서버 기동 시 자동 적용, 권한 설명 UPDATE만 — 운영이 v7.1.1이므로 새로 적용되는 마이그레이션은 0036 하나) ② 운영 `.env.production`의 `WR_VERSION=7.1.2` ③ 쪼그려앉기·중량물 합계 변수를 쓴 저장 레시피는 재실행 시 삭제 안내가 나오므로 새 변수로 다시 선택 ④ Electron 재설치는 필요 없다(서버 SPA 로드, EMR 헬퍼 변경 없음).
- **알려진 사항**: ① 연간 근무일은 앱이 모든 직력에 250을 기본으로 채우고(빈 입력·0도 250으로 복원, 구형 무릎 마이그레이션도 250 백필) 입력값과 기본값을 구분할 수 없어, 근무일을 확인하지 않은 직력의 누적은 250일/년 가정값으로 계산된다. 입력 여부 추적은 후속 과제다. ② 저장해 둔 통계 레시피에는 카탈로그 버전이 없어, 의미가 바뀐 변수를 다시 실행하면 값이 달라질 수 있다(실행 캐시만 버전으로 분리됨). ③ #145의 서버 통합 테스트는 실제 Postgres로 돌렸지만 #146·#147은 단위·UI 테스트와 웹 빌드까지만 확인했고 실DB 통합 테스트와 실화면 확인은 하지 않았다. ④ bcrypt 네이티브 빌드 의존 테스트, Python 모듈이 필요한 예측 smoke, 이변량·회귀 통합 일부는 이 변경과 무관하게 변경 전에도 실패한다.

### v7.1.1 (2026-10-08) — 직력별 신체부담평가 미포함 선택 + EMR·엑셀 확인 상병 내보내기 변경 + 범주형 "기타" 병합·원본 히스토그램 경계 정렬 (#137~#141)

v7.1.0 이후 병합된 다섯 건을 묶은 패치 릴리스다. 직력 단위로 신체부담 평가 대상을 고를 수 있게 되었고, EMR·엑셀의 "확인 상병" 칸이 신청 상병 복사에서 종합소견 입력 기준으로 바뀌었으며, 기술통계의 범주형·히스토그램 공개통제가 보강되었다.

- **직력별 "신체부담평가 미포함" 선택 (#140)**: 직력 카드의 직종명 옆에 `신체부담평가 [포함] [미포함]` 라디오를 두었다(기본 "포함"). 미포함 직력은 카드가 음영·점선으로 바뀌고 헤더에 배지가 붙으며, 입력 필드는 그대로 편집할 수 있다.
  - **평가·결과·완료 판정에서 제외**: 무릎·어깨·팔꿈치·손목·경추·척추 6개 모듈의 평가 화면(직력 탭·입력 카드), 결과, 완료 판정에서 미포함 직력이 빠진다. 입력해 둔 값(`jobExtras`·`jobEvaluations`·task·구간)은 지우지 않으므로 다시 "포함"으로 바꾸면 그대로 돌아온다(모듈 sync에는 항상 전체 직력을 넘기고 계산 결과 단계에서만 거른다). MDDM·전신진동은 `sharedJobId`가 없는 task·구간의 귀속(첫 직력)을 필터 전 전체 직력 기준으로 정한 뒤 미포함 직력에 귀속된 항목만 제외하며, 검증 메시지·최대값·합산·완료 판정이 같은 목록을 쓴다.
  - **직업력 출력**: 종합소견 미리보기·엑셀 "4.직업적 요인"·EMR `txtJobCusCont`/`txtSyth1Cont`의 `[직업력]`에는 미포함 직력도 남기되, 포함 직력을 먼저 두고 미포함 직력을 가장 끝에 `신체부담평가에는 미포함`을 붙여 출력한다(공통 함수 `jobHistory.js`로 세 곳을 통일). 포함 직력은 직력1..k로 모듈 블록의 직력 번호와 일치하며, 어깨 `[직력별 기여]`의 번호도 직업력 번호와 맞춘다. 미포함 직력이 없는 환자의 출력은 종전과 같다.
  - **전부 미포함**: 모듈은 "평가 대상 없음"으로 완료 처리되고(상병 평가 입력은 여전히 필요), 결과 패널과 종합소견·EMR의 모듈 블록은 "누적 신체부담 불충분" 같은 임상 결론 대신 평가 대상 없음 한 줄만 출력한다. 팔꿈치·손목의 완료 판정 순서는 상병 평가 → 직력 0개 → 전부 미포함 → 공통·직력별 입력으로 재배치했다.
  - **구형 직업 필드 보호**: `shared.jobs`와 함께 구형 직업 필드(`modules.knee.jobs`, `modules.spine`의 `jobName`·`careerYears`·`careerMonths`·`workDaysPerYear`)가 남은 환자는 직력과 연결을 확정할 수 없어 미포함 설정을 로드 시점에 해제하고 UI에서 선택을 막는다(`migratePatient`, 클라이언트 완료 판정, 서버 `verifyAllModulesComplete`, `deterministicMigrate`). 정상적으로 마이그레이션된 환자에게는 영향이 없다.
  - **영상 분석**: 새 공정의 기본 직력을 첫 "포함" 직력으로 잡고, 직력 선택 목록에 `(신체부담평가 미포함)`을 표기한다.
  - **경추 화면**: 조기 return이 hook보다 앞에 있던 기존 결함(환자 전환 시 hook 개수 변동)을 함께 수정했다.
- **통계 워크벤치: 신체부담 변수만 제외 (#141, 카탈로그 v29)**: job grain 신체부담 변수(`knee.job.*`, `shoulder.job.*`)는 미포함 직력도 행(엔터티)을 유지한 채 값만 `not_applicable`로 반환한다(데이터셋 빌더의 엔터티:관측 1:1 검증 때문에 관측을 생략하지 않는다). case 집계(무릎·어깨 합계·`relatedness`·`anyExceeded`, 경추 누적부하·비중립시간, 팔꿈치·손목 부담등급, 척추 MDDM 선량·진동 DV)는 포함 직력만 반영하고, 전부 미포함이면 `not_applicable`(미입력 `not_entered`와 구분, 노출 상태 `unknown`의 `not_assessed`보다 먼저 판정)이다. 미포함 직력의 손상값이 포함 직력의 통계에 `invalid`로 남지 않도록 품질 검증을 계산에 쓴 목록 기준으로 맞췄고, 경추는 전체 직력 기준으로 task 귀속을 확정한 뒤 미포함 직력의 task만 제거한다. 직종명·근속 같은 직업력 정보 변수(`job.identity.*`)는 미포함 직력도 그대로 집계한다. 신체부담 변수 24곳의 `dependsOn`에 `shared.jobs[].excludeFromAnalysis`를 연결하고 `CATALOG_VERSION`을 `v29-exclude-from-analysis`로 올렸다.
- **EMR·엑셀 "확인 상병"을 종합소견 입력 기준으로 (#139)**: 엑셀 "3.최종 확인 상병명"과 EMR `txtAppv_Sick_Cont`에 신청 상병 전체가 아니라 종합소견에서 상병 상태를 "확인"으로 입력한 상병만 내보낸다(낮음 사유의 "상병 미확인"은 보지 않음). 양측 상병에서 한쪽만 확인되면 `(우)`/`(좌)`를 붙이고, 단측 상병·양쪽 모두 확인·척추·경추는 방향 없이 `코드 이름`만 쓴다. 방향 미선택 상병은 제외되고, 패턴 그룹 모드에서는 원본 순번(`#N.`)을 유지한다. 확인 상병도 CP949 한도로 절단하고 절단 필드에 기록한다. 전송 전 경고는 종합소견 한도 초과와 확인 상병(0건·한도 초과)을 확인창 한 번으로 합쳐 보여준다. EMR 헬퍼는 빈 값이면 칸을 건드리지 않으므로, 확인 상병이 0건이면 EMR에 이미 입력된 값이 남는다는 점을 경고로 알린다(헬퍼 변경 없음).
- **범주형 소수 범주 "기타" 병합 + 권한자 원본 범주 빈도 (#137)**: 범주형(`high_cardinality` 포함) 기술통계에서 1~9명인 소수 범주를 "기타"로 합쳐 공개한다(합이 10명 미만이면 가장 작은 공개 범주부터 끌어와 채운다). 이름 붙은 범주가 2개 미만이면 억제하고, 최빈값은 "기타"를 제외한다. 병합은 일반 기술통계 경로에서 ordinal이 아니며 요청 변수가 그 범주형 하나뿐이고 결측 인원이 소수셀이 아닐 때만 한다(다른 변수가 "기타" 안을 쪼개 보여 소수 범주가 역산되는 것을 구조적으로 막음). `stats.export_limited_rows` 권한자에게만 응답 시점에 원본 범주 빈도(`rawLevels`)를 붙이고(결과 캐시에 저장 안 함, 붙을 때 감사 기록), 동점 최빈값은 코드유닛 순서로 고정해 서버 로케일에 따라 갈리지 않게 했다. 마이그레이션 `0035`로 권한 표시명을 "제한 데이터 열람(원본 값·원본 분포)"로 넓혔다(키 불변).
- **권한자 원본 히스토그램 경계 정렬 (#138)**: 권한자가 보는 원본 히스토그램의 구간 경계를 최솟값 기준 균등분할 대신 1·2·5 × 10^e 폭의 배수(보기 좋은 정수·소수)로 정렬하고, 정수 데이터는 반개구간 `[k, k+1)`으로 최댓값도 자기 구간을 갖게 했다. 정렬이 불가능하거나 검증에 실패하면 균등분할로, 그것도 유효하지 않으면 구간 수를 줄여 어떤 입력에서도 폭 0 구간 없이 건수 합이 맞는다. 가로축 눈금은 막대 경계 좌표에 두고 라벨 겹침을 방지한다. 공개용 히스토그램은 바뀌지 않았고(같은 변수라도 권한자 원본과 경계가 다를 수 있음, 화면에 안내), 결과 스키마·마이그레이션 변경은 없다.
- **버전 상수**: `COMPLETION_ENGINE_VERSION` v2 / `COMPLETION_SCHEMA_VERSION` 2(완료 판정 의미 변경 — 서버가 새로 검증해 기록하는 행부터 v2), `CATALOG_VERSION` v29-exclude-from-analysis, `SUPPRESSION_RULE_VERSION` v7-discrete-other-merge, `RESULT_SCHEMA_VERSION` v10-discrete-other-raw-levels — 기존 분석 실행 결과는 재사용되지 않고 새 규칙으로 다시 계산된다.
- **배포 영향**: ① 마이그레이션 0035(서버 기동 시 자동 적용, 권한 라벨·설명 UPDATE 1건) ② 운영 `.env.production`의 `WR_VERSION=7.1.1` ③ 원본 값·분포를 볼 사용자에게는 7.1.0과 같이 관리자 콘솔 "통계 권한" 탭에서 "제한 데이터 열람(원본 값·원본 분포)"을 부여(이미 부여된 사용자는 그대로 유지). Electron 재설치는 필요 없다(서버 SPA 로드, EMR 헬퍼 변경 없음) — 다만 EMR 주입으로 달라지는 확인 상병·직업력은 서버 배포 후 다음 로드부터 적용된다.
- **알려진 사항**: ① 일괄 입력 양식 엑셀은 raw 데이터 export라 미포함 직력도 행에 그대로 들어가며, 그 파일을 다시 가져오면 미포함 설정은 "포함"으로 돌아간다. ② 저장해 둔 통계 레시피를 다시 실행하면 미포함 직력이 있는 환자의 신체부담 변수 값이 달라질 수 있다(실행 캐시만 버전으로 분리됨). ③ `statsBivariateHttp` welch_t 2건·`statsRegressionHttp` 표준화 1건 통합 테스트 실패는 v7.0.0(main)에서도 동일하게 재현되는 기존 문제다 — 별도 수정 예정. ④ 서버 DB 통합 테스트와 도커 postgres 종단 확인은 이번 변경에 대해 실행하지 않았다.

### v7.1.0 (2026-10-06) — 통계 히스토그램: 양 끝 소수 구간 병합 + 권한자 원본 히스토그램 (#135)

실서버 기술통계에서 히스토그램 대부분이 "분포를 표시하기에는 공개 가능한 구간이 부족합니다"로 억제되던 문제를 고쳤다. 균등분할의 끝 구간(치우친 분포의 꼬리, 극단값)에 1~9명만 있어도 재분할 사다리(최소 3구간)가 전부 실패했기 때문이다.

- **공개 판정 (기본 사용자)**: 해상도마다 "그대로 → 양 끝 소수셀 구간을 안쪽 이웃과 병합" 순으로 시도하고, 실패하면 기존처럼 재분할 후보로 내려간다. 병합 인원은 person 합집합으로 다시 세고, 가운데에 소수셀이 남거나 3구간 미만이면 그 해상도는 실패한다(가운데 병합은 하지 않음). 병합 구간의 바깥 경계는 이미 공개되는 최솟값·최댓값이다.
- **원본 구간 기준 구현을 Node로 통일**: `buildOriginalHistogram` 하나가 집계 경로와 권한자 원본 모두를 만든다. 경계는 numpy `linspace`와 같은 연산 순서로 계산한다(기존 식은 [0,1]·5구간에서 0.6을 다른 구간에 배정). numpy 대조 픽스처 58케이스로 경계·건수 정확 일치를 고정했다. Python 엔진의 `histogram` 출력은 더 이상 쓰지 않는다(제거는 후속).
- **권한자 원본 히스토그램(`rawHistogram`)**: `stats.export_limited_rows` 권한자에게만 응답 시점에 붙인다(결과 캐시에 저장 안 함, 응답마다 감사 기록). 공개 조건은 변수 공개뿐이며 이상치 원값 게이트와 독립이다. 권한 회수는 다음 서버 응답부터 반영된다.
- **화면**: 병합 막대는 옅은 면+점선 테두리, 툴팁·표에 병합 구간 폭 표시, 세로축 제목 "구간별 관측 건수", 원본 표시 시 외부 공유 주의 안내.
- **권한 표시명 변경 (마이그레이션 0034)**: 관리자 콘솔 "통계 권한" 탭의 `stats.export_limited_rows` 표시명을 "행 단위 제한데이터 내보내기"에서 **"제한 데이터 열람(원본 값·원본 히스토그램)"**으로 바꿨다(키 불변). 이 권한은 이상치 원값·산점도 원시 점·회귀 관측치 진단값·원본 히스토그램을 함께 연다. 행 단위 파일 내보내기는 여전히 없다.
- **버전 상수**: `CHART_DISCLOSURE_POLICY_VERSION` v3-histogram-tail-merge, `RESULT_SCHEMA_VERSION` v9-histogram-tail-merge-raw — 기존 분석 실행 결과는 재사용되지 않고 새 규칙으로 다시 계산된다(버전이 다른 과거 실행 조회는 저장된 집계만 반환).
- **효과 (합성 데이터 억제율, 기존 → 변경 후)**: 로그정규 100명 99% → 13%, 정수 몰림 100명 79% → 0%, 정규 50명 68% → 10%, 극단값 1~3개 200명 100% → 60%. 극단값 분포와 30명 이하는 구조적으로 여전히 많이 억제된다(후속 후보: 수염 범위 구간 + 열린 끝 구간).
- **배포 영향**: ① 마이그레이션 0034(서버 기동 시 자동 적용, 라벨·설명 UPDATE 1건) ② 운영 `.env.production`의 `WR_VERSION=7.1.0` ③ 배포 후 원본 히스토그램을 볼 사용자에게 관리자 콘솔 "통계 권한" 탭에서 "제한 데이터 열람(원본 값·원본 히스토그램)" 부여. Electron 재설치는 필요 없다(서버 SPA 로드).
- **알려진 사항**: `statsBivariateHttp` welch_t 2건·`statsRegressionHttp` 표준화 1건 통합 테스트 실패는 v7.0.0(main)에서도 동일하게 재현되는 기존 문제다(knee.relatedness 평균 변경 후 기대값 미갱신 추정) — 별도 수정 예정.

### v7.0.0 (2026-10-05) — 통계분석 워크벤치 도입 + 권한(capability)·환자 완료시각 추적 기반 (#104~#132)

인트라넷 서버에 누적된 평가 데이터를 연구용으로 집계·분석하는 **통계분석 워크벤치**를 도입했다(PR0-A~PR4-B2 + 폴리싱, 29개 PR). 클라이언트는 `AnalysisRecipe`만 보내고 **서버가 조직 격리 스냅샷에서 데이터셋을 조립**하며, 파생 공식은 클라이언트·서버가 같은 코드를 import하는 `@wr/analytics-core`로 일원화했다. **인트라넷 전용·기본 비활성**(`STATS_WORKBENCH_ENABLED=false`면 `/api/stats/*` 전체 404). 서버·DB·배포 구조(마이그레이션 6건, Python 엔진, 공유 패키지) 변경 폭이 커 major로 표기한다.

- **권한·완료 추적 (#104, #106)**: capability 권한 모델(`capabilities` + `user_capability_grants`, 마이그레이션 0028) — `stats.view`·`stats.regression`·`stats.export_results`는 **기본값 전원 허용(grant 불필요)**, `stats.export_limited_rows`(분석 응답의 이상치 원값·산점도 원시 점·회귀 관측치 진단값 노출)는 grant 필요, `stats.export_phi`는 admin+grant+step-up 예약(행 단위·PHI 내보내기는 후속 PR5로 **미구현**). 관리자 콘솔에 "통계 권한" 탭. 환자 완료시각 추적(0029) + 서버가 클라이언트 신고 없이 직접 재검증하는 `server_verified_modules_complete_at`(0030, `completion.ts`) — 환자 저장·워크스페이스 저장·영상분석 적용 경로 전부 배선.
- **공유 계산 패키지·카탈로그 (#105~#107, #113~#115, #121, #125~#126, #130)**: `packages/analytics-core`로 6개 평가 모듈의 계산·변수 추출 이관(결정적 마이그레이션·`canonicalSerializer`·coverage inventory 275개 필드 분류). 스냅샷 데이터셋 빌더(REPEATABLE READ·READ ONLY) + `GET /api/stats/catalog`·`POST /api/stats/preview`. 카탈로그는 통합 83개 변수(`v28-age-at-injury+v1-snapshot-columns`), grain 3종(case/job/disease), 공통변수 브로드캐스트, 롤업 변수(상병 any 판정·부위군·최장 근속 등), 필터 전용 변수, 어깨·경추·무릎 case 합계 변수.
- **엔진·화면 (#108, #110)**: Python subprocess 통계 엔진(`services/stats-engine/`, 별도 venv — numpy 1.26.4·scipy 1.13.0·statsmodels 0.14.2·pandas 2.2.3), `stats_runs`(0031·0032), 4열 워크벤치 화면(카탈로그·레시피·결과·Inspector/리포트), 집계 결과 CSV 내보내기.
- **분석 기능 (#111~#112, #116~#118, #120, #122)**: 기술통계 + **Table 1 층화**(담당의별/범주형 변수별) · 이변량 8종(Welch t·Mann-Whitney·ANOVA·Kruskal-Wallis·카이제곱·Fisher exact·Pearson·Spearman; 반복측정 쌍 검정은 카탈로그만 있고 실행 불가) · 상관행렬(BH-FDR) · 회귀(OLS·이분 로지스틱, HC3/person-cluster CR1, 분리 판정, 진단 플롯 4종·VIF·spline·interaction·표준화) · 예측(L2 로지스틱, grouped CV + bootstrap optimism 보정, ROC-AUC·PR-AUC·Brier·calibration) · SVG 차트 · 비동기 실행 큐(0033, admission→claim→finish, 폴링·취소). CSV는 기술통계·회귀·예측만 지원(이변량·상관행렬은 `*_EXPORT_NOT_SUPPORTED` 400).
- **공개통제**: 최소 코호트(10명) 미만 소수 셀 억제, 히스토그램 적응형 해상도, 차분 방지(15분 창 family 30회·사용자 전역 100쿼리 예산), 분석 요청 사용자당 분당 20회, 제한 필드는 응답 시점 capability 확인 후 부착.
- **UX·기타 (#109, #123, #127~#132)**: 웹(로컬) 모드 환자 전환 시 오탐 저장 실패 경고 제거 · 영상 분석 UI 가독성(우측 검토 패널·공정 입력 카드, 6.0-19)과 문구 정리 · 통계 필터 칩 제거 UI · 분석 목적 비호환 변수 비활성·숫자 서식·회귀 라벨 · 평가 시점 나이를 **만 나이(재해일자 기준)** `patient.identity.ageAtInjury`로 교체 · 상병 입력 진단명 잘림 수정 + 코드:이름 폭 1:3 · 등록 마법사 필수값 안내(이동은 허용) · 대시보드 의사명·나이 기준 수정.
- **Electron**: 메뉴 "통계분석 워크벤치" 추가(IPC `set-stats-available`/`open-statistics`). 서버가 SPA를 서빙하므로 **기존 클라이언트도 서버 업데이트만으로 헤더/랜딩 "통계분석" 버튼으로 접근 가능** — 새 설치본은 네이티브 메뉴 항목에만 필요하다.
- **배포 영향**: ① 마이그레이션 0028~0033(서버 기동 시 순차 자동 적용 — 업데이트 전 백업 필수) ② 서버 이미지에 stats venv 추가(venv 약 391MB, app 이미지 약 2.75GB 실측 — v6.5.4는 2.22GB) ③ `.env.production`의 `WR_VERSION=7.0.0` 필수, `STATS_WORKBENCH_ENABLED=true`는 통계를 켤 때만 ④ compose가 `STATS_*` env와 `WR_GIT_COMMIT` build arg를 전달(오프라인 패키지는 자동 주입) ⑤ 절차는 [docs/UPDATE_7.0.0.md](docs/UPDATE_7.0.0.md), 오프라인 패키징은 [docs/OFFLINE_DEPLOYMENT_PACKAGE.md](docs/OFFLINE_DEPLOYMENT_PACKAGE.md) §16. 패키징 스크립트는 설치본 버전이 `package.json`과 다르면 중단하고, 안내서(`UPDATE_7.0.0.md`·`OFFLINE_DEPLOYMENT_PACKAGE.md`)를 패키지에 동봉한다.
- **릴리즈 사전 검증 (격리 컨테이너·임시 DB)**: `wr-app-server:7.0.0-pre` 이미지 빌드 성공(app 약 2.75GB·stats venv 약 391MB), `--network none` selfcheck 통과, v6.5.4 스키마(0027)와 기존 환자 데이터 위에 마이그레이션 0028~0033이 자동 적용되고 기존 행은 `draft`로 보존됨을 확인. 시험 환자 약 1,800명으로 컨테이너 대상 HTTP 종단 검증 — 기술통계·Table 1·이변량(Welch t·Pearson)·상관행렬·회귀(OLS·이분 로지스틱)·예측(L2 로지스틱, 202→폴링→완료)·비동기 취소·CSV(기술통계·Table 1·회귀 성공, 이변량·상관행렬은 `*_EXPORT_NOT_SUPPORTED` 400) 통과. 권한은 기본 3종이 grant 없이 통과하고, `stats.export_limited_rows`는 grant 전·부여 후·회수 후에 제한 필드(`pointDiagnostics`·`scatter.points`·`outlierValues`) 노출이 나타났다 사라짐을 확인. 분당 20회 한도(429)와 차분 방지 예산 억제가 실제로 동작하는 것도 관측. 롤백 호환: 구버전 6.5.4 앱이 0033 스키마 DB에서 마이그레이션 없이 기동하고 로그인·환자 목록이 정상. **미검증**: 실제 병원 데이터, Electron 실기 메뉴, 구형 Chrome(80) 실브라우저 렌더링.

### v6.5.4 (2026-09-01) — 무릎 관절염 상병 K-L Grade 입력창 숨김 수정 (#102)

종합평가 패턴 그룹화 작업(#72)에서 K-L Grade를 조건부 표시로 바꾸며 넣은 화이트리스트가 실제 무릎관절염 상병 상당수를 걸러내던 문제를 수정. 입력창이 아예 렌더되지 않아 K-L Grade를 새로 입력하거나 고칠 수 없었다(기존 저장값 자체는 보존).

- **코드 조건 확장**: `supportsKlGrade()`가 M17.0/M17.9만 인정하던 것을 M17 하위코드 전체로 확장 — M17은 전 코드가 무릎관절증(gonarthrosis)이고 M17.1~M17.5(원발성·외상후·이차성 / 편측·양측)도 모두 K-L Grade 대상이다. 같은 파일의 모듈 자동 매핑(`ICD_MODULE_MAP`)은 이미 M17 전체를 무릎으로 잡고 있어 기준이 서로 어긋나 있었다.
- **상병명 조건 확장**: "무릎"+"관절증/골관절염" 인접 표기만 받던 패턴을 공백 제거 후 비교로 바꾸고 슬관절 표기·"관절염"·조사("무릎의 관절증")·수식어("퇴행성")·영문명(gonarthrosis, osteoarthritis of knee)을 수용. 이전에는 "퇴행성 슬관절염", "슬관절 골관절염", "무릎 관절염", "무릎의 관절증", "Osteoarthritis of knee"가 전부 숨겨졌다.
- **원인 기록**: 좁은 화이트리스트의 출처는 기존 테스트가 M17.5를 "원판형 반월판"(실제로는 M23 계열)으로 잘못 단정하고 false를 고정해 둔 것 — 그 단정을 뒤집고 M17.1~M17.5·상병명 표기 변형 7종을 테스트로 고정, 오탐 방지 false 케이스(M22.4 슬개골 연골연화증, M23.2 반월판장애, M75.1 회전근개 증후군)도 추가했다.
- 카드 뷰(AssessmentTab)와 패턴 그룹 뷰(AssessmentIndividualFields)가 이 게이트 함수 하나를 공유하므로 컴포넌트 변경은 없음. 검증: vitest 전체 99개 파일 / 1326건 통과.

### v6.5.3 (2026-08-27) — 손목 영상분석 timeout 오분류 수정 + dev 서버 포트 충돌 가드 (#100)

테스트 서버에서 손목(hand-wrist) 영상 분석이 GPU 없이 CPU로만 돌며 10분 job deadline을 초과해 실패하는 문제를 조사 — 실제 원인은 예전에 남아있던 도커 `app` 컨테이너(CPU 전용 pose-venv)가 포트 3001을 선점해 GPU 있는 네이티브 dev 서버가 EADDRINUSE로 조용히 죽어있던 것. 재발 방지 및 실패 원인 가시성 개선.

- **timeout 오분류 수정**: execFile timeout(deadlineMs)으로 추론 subprocess가 kill되는 경우를 `err.killed`로 식별해 error_code를 뭉뚱그린 `INFERENCE_ERROR` 대신 `DEADLINE_EXCEEDED`로 명확히 표시(stderr가 ONNX 경고로 500자를 다 채워 실제 원인이 안 보이던 문제).
- **dev 서버 포트 사전 점검**: `dev-intranet-server.ps1` 기동 전 포트(3001) 점검 추가 — 도커 app 컨테이너가 선점 중이면 자동으로 내리고 재확인, 그 외 알 수 없는 프로세스면 즉시 에러로 중단(과거엔 EADDRINUSE로 조용히 죽어 `-NoExit` 창만 몇 시간째 방치됨).
- **down 스크립트 안전 가드**: `dev-stack-down.ps1`이 포트 소유 프로세스가 `node.exe`일 때만 강제 종료하도록 수정 — 그 외(도커 포워딩 프로세스 등)는 경고만 남기고 건너뜀(잘못하면 Docker Desktop 전체가 죽을 위험이 있었음).
- 검증: 신규 vitest 케이스 포함 22건 통과, `tsc --noEmit` 클린, 실제 환경에서 포트 충돌 재현 후 수정 → 손목 분석이 `inference_device_used=cuda`로 정상 완료 확인.

### v6.5.2 (2026-08-27) — 영상분석 flat 참고 후보 골격 검수·근거 패널 배선 (#98)

무릎/어깨(job-scope)·척추/경추(task-scope) candidate에만 있던 골격 검수·"왜 이 값?" 근거 패널이, 나머지 4개 모듈(무릎 비틀림·어깨/팔꿈치 반복·손목 반복/각도)의 candidate가 모이는 "flat 참고 후보" 리스트에는 배선돼 있지 않던 문제를 수정. evidence 데이터 자체는 서버 실분석 경로에 이미 있어(candidate도 evidenceByFeatureKey·fusion.candidates·segments를 받음) 렌더 배선만 추가.

- **골격 검수·근거 패널 배선**: flat 참고 후보의 공정별 서브행(processId 단위)에 골격 검수 버튼 + "왜 이 값?" 근거 패널 연결. 검증 불가능한 "호출 누락" 성격의 버그라 순수 헬퍼가 아닌 jsdom 렌더 테스트(신규 `FlatCandidateList` 컴포넌트 추출)로 stub 호출 여부·인자를 직접 검증.
- **Left/Right 반복시간 근거 환산식 오류 수정**: `repetitiveMediumHoursLeft/Right`·`repetitiveFastHoursLeft/Right` 4종은 candidate value가 raw ratio라 근거 패널이 비율을 환산된 시간/일 값인 것처럼 오표시(예: "0.2 시간/일 = 자세비율 0.2 × 활동 200분/일 ÷ 60")하던 문제 — 근거 패널 전달 직전에만 `candidateHoursPerDay`로 보정.
- 손목 각도 하드게이트로 "비교 시점" 버튼이 안 뜨는 것이 정상 동작임을 주석·테스트로 고정.
- 검증: 배선/환산식 보정을 일시 제거해 신규 테스트가 실제로 실패하는 것을 확인 후 원복(회귀 검출력 직접 증명). 클라이언트 전체 1326건 통과.

### v6.5.1 (2026-08-27) — 비담당 환자 조회 시 막혀 있던 조회 전용 토글 상호작용 수정 (#96)

담당 아님(read-only)으로 열람 중인 환자 화면에서 데이터 편집뿐 아니라 화면 전환용 토글까지 통째로 막혀 있던 문제를 수정. StepContent의 capture-phase 차단(blockInteraction/blockMutatingKeys)에 이미 있던 `data-readonly-allow` 탈출구를 조회 전용 컨트롤들에 적용했다.

- **종합평가**: 그룹/개별 카드 보기 전환, 그룹→개별 상병 칩 이동(그룹 카드·방향 미선택 섹션·개별 입력 항목 3곳), 구성원 펼치기/접기, 우/좌 분리 표시.
- **영상분석**: 골격 검수 열기/닫기, "왜 이 값?" 근거 패널(제안/관찰값 행).
- **척추/경추**: 작업·구간 목록 행 선택, 직력 탭, MDDM/전신진동 탭.
- **이중 용도 토글 분리**: "보기 전환"과 "저장"이 겹친 컨트롤(패턴 그룹/개별 카드, MDDM/WBV 탭, 노출 여부 미평가·노출없음·노출있음 — 실데이터이자 하위 컨텐츠 표시 게이트)은 canMutate=false일 때 저장을 시도하는 대신 로컬 오버라이드로만 화면을 전환하도록 분리, 환자 전환 시 오버라이드가 새지 않도록 리셋 effect에 patient.id 포함.
- **접근성 정리**: 컨테이너 레벨 aria-disabled(혼합 활성/비활성 컨테이너에 부적합한 패턴) 제거 — 배너·스타일로만 read-only 안내.
- 검증: 실제 프로덕션 차단 로직을 씌운 read-only 래퍼 안에서 클릭 허용/차단을 검증하는 테스트 추가, 클라이언트 전체 98개 파일/1305건 통과.

### v6.5.0 (2026-08-09) — Electron 셸 자동 업데이트(트랙 2) + 종합소견 직접 편집 오버라이드 + 특이 사항 메모 개편 (#88, #89, #90, #91, #92, #93)

v6.4.0 이후 누적된 5건의 PR을 한 번에 반영.

- **Electron 셸 자동 업데이트 도입 — 트랙 2 (#93)**: electron-updater(6.1.9, generic provider), `canary`/`latest` 채널. `/updates/update-policy.json` 관리자 on/off 스위치로만 체크가 활성화되고(파일 없음/파싱 실패/형식 오류는 전부 비활성 — fail-closed), 평상시엔 전 PC가 완전히 휴면. 종료/새로고침 draft 보호 뮤텍스에 설치 흐름 통합. Windows 네이티브 메뉴가 `MenuItem` 직접 변경으로는 갱신되지 않는 문제를 발견해 재빌드 방식으로 수정. 에어갭 export 스크립트에 SHA-512 기반 설치본/메타데이터 정합성 검증 게이트 추가. 코드서명은 후속 과제로 연기(보안 함의·승인 절차는 `docs/INTRANET_DEPLOYMENT.md` 7절). 로컬 풀스택 실측 + 실제 설치본 E2E(감지→다운로드→설치→재시작→재확인) 확인, 실제 병원 PAC·Win7/ia32·canary 실사용은 서버 배포 후 별도 진행.
- **종합소견 직접 편집 오버라이드 — B-1/B-2 (#90, #91)**: 의사가 자동 생성된 종합소견 문장을 직접 다듬어 EMR로 보낼 수 있도록 오버라이드 기능 추가(`shared.reportOptions.assessmentOverride`), 낡음(stale)/깨진 오버라이드 판정과 "자동 생성으로 되돌리기" 지원. 미저장 draft를 스텝/환자 전환·홈 이동·로그아웃·내보내기 6종 등 전 영역에서 가드(Electron은 IPC로 boolean만 동기화, 웹은 `beforeunload`). 선행 작업으로 종료/새로고침 시 네이티브 confirm 기반 exitFlow 상태 머신과 감사 로그 `_source` 분리(#90)를 먼저 배포.
- **특이 사항 메모 개편 (#89)**: 종합소견 탭의 "복귀 고려사항"을 "특이 사항 메모"로 개명하고 EMR 직접입력 전송 대상에서 제외(저장 키는 하위호환을 위해 유지). 5개 모듈에 흩어져 있던 조회 로직을 공통 `selectModuleNote()`로 통합.
- **모듈 편집 가드 stale 클로저 수정 (#88)**: 서버 동기화 환자에서 락 취득/상실 직후 `updateModuleById` 등이 메모이즈 시점의 오래된 권한 상태를 참조해 편집 가능/불가를 오판하던 문제 수정.
- **인증 부팅 루프 수정 (#92)**: 인트라넷 빌드에서 미로그인 부팅 시 401 → 무조건 토큰 갱신 시도 → 갱신 실패 → 세션 리셋이 매번 새 객체를 만들어 재-트리거되는 자기영속 루프(초당 수백 건) 수정 — local 세션은 애초에 갱신을 시도하지 않도록, 세션 리셋을 멱등화, probe effect가 객체 identity 대신 원시 필드에만 반응하도록 수정.

### v6.4.0 (2026-08-03) — 등록번호 "유령 충돌" 해소 + 생년월일 정정 경로 + 등록일 KST 타임존 표시 수정 (#85, #86)

일괄입력에서 생년월일 셀을 텍스트 서식으로 붙여넣어 `4110-02-12` 같은 오염값이 저장되면 사용자가 어떤 방법으로도 복구할 수 없던 문제와, 그 과정에서 겹쳐 있던 등록번호 재사용/삭제 관련 결함들을 함께 수정(#85). 별도로 환자 등록일이 KST 자정~오전 사이에 하루 전날로 표시되던 표시 버그도 수정(#86).

- **정정 API 신규**: `POST /api/patients/:id/identity-correction` — 담당의/관리자 + If-Match + 락 게이트, 활성 case가 여럿이면 관리자 전용으로 전체 case의 birth_date/payload/revision을 함께 갱신.
- **달력 검증 공통화**: `shared/contracts/patientDates.ts` — 클라이언트·서버가 같은 규칙(실재 날짜·1900 이상·KST 기준 오늘 이하)으로 검증하고 canonical 형식으로 정규화, BatchImport 미리보기·POST/PATCH·workspace 저장 전 구간에 적용.
- **고아 person 정리**: 등록번호 변경/공란 전환/삭제 시 옛 person이 활성 상태로 번호를 계속 점유하던 결함들을 트랜잭션 내에서 함께 해제하도록 수정, 기존 오염 데이터 일괄 해제 migration(0027) 포함.
- **동시성**: 정정 락 검사 TOCTOU, workspace upsert ↔ DELETE 경합, 등록번호 교환 시 데드락(`withDeadlockRetry`)을 실 PostgreSQL로 재현 후 수정.
- **등록일 표시(#86)**: `createdAt`(UTC ISO) 문자열 앞 10자를 그대로 잘라 쓰던 사이드바 등록일 표시·정렬/필터·대시보드 최근 활동을, 공용 유틸 `toLocalDateString`으로 통일해 항상 로컬(KST) 캘린더 날짜로 표시하도록 수정.
- 검증: 서버 624 / 클라이언트 1097 tests pass, 실 PostgreSQL 12건(락 통과/차단, 번호 해제·재사용, 데드락 재현·재시도) 확인.

### v6.3.3 (2026-08-03) — 종합소견 그룹 형식 미리보기를 개별 형식과 통일 (#83)

종합평가에서 패턴 그룹 선택 시 미리보기(및 EMR/엑셀 출력에 공유되는 `formatGroupedAssessment`)가 `[상병 확인 · 업무관련성 높음] N개`처럼 그룹명·구성원 수를 대괄호로 맨 앞에 표시하던 것을, 개별 종합소견과 같은 순서(상병 목록 → 상병 상태/업무관련성 → 낮음 사유)로 변경. 좌/우 표기는 상병 목록 줄에 이미 있어 상태 줄 앞에 중복 표시하지 않는다.

### v6.3.2 (2026-08-01) — zod record 타입 optional 처리에 맞춘 테스트 수정 (#80)

zod 3.x는 enum 키 `z.record()`라도 값 타입에 `| undefined`를 포함해 추론한다(런타임 파싱 결과가 모든 enum 키를 다 갖는다는 보장이 없어서 — 실제로 안전한 설계). `squatDuration`/`overheadHours` 같은 features 접근이 항상 존재를 가정하고 있어 `tsc --noEmit`에서 possibly undefined 오류가 나던 것을 두 테스트 파일에 non-null assertion을 추가해 해소. CI에 typecheck 게이트가 없어 그동안 방치돼 있었다.

### v6.3.1 (2026-08-01) — Electron 종료 후 로그인 유지 문제 + logout 동시성 경쟁 조건 수정 (#79)

Electron 앱을 X 버튼/메뉴 종료/Ctrl+Q로 닫아도 재실행 시 자동 로그인되던 문제와, 그 과정에서 발견된 서버 세션 동시성 버그들을 함께 수정.

- **클라이언트**: 로그인 시 `rememberMe` 플래그 전송(Electron=false, 웹=true 유지) → 서버가 Electron 세션은 리프레시 쿠키를 세션 쿠키(만료시각 없음)로 발급해 앱 재시작 시 자동 로그인되지 않게 함. 앱 시작 시 레거시(업데이트 이전) 영구 쿠키 정리. 정상 종료(X/메뉴/Ctrl+Q) 시 렌더러 경유 IPC 핸드셰이크로 서버 로그아웃 시도(single-flight, 3초 타임아웃 백스톱). `logout()`이 `_retry:true`로 401-refresh 인터셉터를 타지 않도록 함(서버가 refresh 쿠키만으로 revoke하므로 액세스 토큰 refresh 불필요). `useAuthSync`에 auth epoch 가드 추가 — 로그아웃 이후 뒤늦게 도착한 refresh 결과나 크로스탭 브로드캐스트가 세션을 되살리지 못하도록 방어.
- **서버**: `POST /api/auth/logout`을 refresh 쿠키 기반 인증으로 재작성(auth/csrf 미들웨어 제거) — 액세스 토큰 없이도 동작, 만료된 세션도 즉시 revoke 가능. `sessions.family_id` 도입 + `rotateSession`/`revokeSessionFamily` 모두 family 단위 advisory lock(`pg_advisory_xact_lock`) 적용 — 동시 refresh 두 개가 같은 토큰으로 경합하거나, logout이 예전 세대 토큰을 든 채 동시 refresh가 새 세대 세션을 만드는 경우에도 세션이 살아남지 않도록 직렬화. CSRF 검증을 `revokeSessionFamily` 트랜잭션 안으로 이동 — 별도 사전조회의 grace window 불일치로 오래된 토큰이 CSRF 검증 없이 family를 revoke할 수 있던 구멍을 닫음.
- 검증: 클라이언트 AuthContext/useAuthSync/LoginModal 신규 테스트 포함 전체 vitest 통과(3회 연속 확인), 서버 mock 유닛 테스트 전체 통과 + 실제 Postgres 동시 커넥션 통합 테스트(`sessionStore.integration.test.ts`) 신규 — 두 경쟁 조건(같은 토큰 동시 rotation, 이전/현재 세대 간 logout↔refresh 경합) 모두 수정 전 상태로 되돌려 실패 재현 후 수정 복원해 통과까지 확인. 서버/루트 typecheck 클린, lint 0 errors.

### v6.3.0 (2026-08-01) — 환자 단위 편집 락(TTL lease lock) 구현 (#78)

동일 계정 다중 클라이언트 동시 편집 시 "저장 안 됨" 사고에 대응하는, 서버가 실제로 강제하는 환자 단위 편집 락. 기존 revision 기반 optimistic lock은 최종 안전망으로 그대로 유지한다.

- **서버**: `patient_locks` 테이블(migration 0024) — `lease_token_hash`로만 소유권 판정, `client_instance_id` 자기매칭으로 F5 복구 지원, TTL 만료로 스윕 잡 없이 자연 정리. `server/src/db/patientLocks.ts` — acquire/renew/force/peek/release + 쓰기 게이트(`checkLockForWrite`), `patient_records` FOR UPDATE 앵커로 락 관련 트랜잭션 전체를 직렬화. `patients.ts`에 `POST`/`DELETE`/`GET /:id/lock` 신설, patch/delete/assignPatient에 앵커+게이팅 배선, 소프트 삭제 시 락 행 정리. `videoAnalysis.ts` applyJob에도 동일 게이팅. `LOCK_ENFORCEMENT_MODE`(off/observe/enforce) 3단계 롤아웃 플래그 — off는 기존 동작과 완전 동일.
- **프론트**: `usePatientLock`(신규) — 환자를 열면 즉시 acquire 시도, `ttlMs/4` renew 하트비트, force-takeover, 세대번호로 stale 응답 방지, 창 포커스/탭 활성화/30초 주기 안전망 + 지수 백오프(30초~5분)로 'lost'/'held-by-other' 상태 재시도. `usePatientSync`가 락 상태로 활성 환자 push를 게이팅, `flushPatient`는 기존 autosync 큐에 합류. `useSyncStatusSummary`(신규) — 충돌/락상실/저장대기/오프라인 통합 배너용. `App.jsx`에 락↔싱크 브리지, 세션 identity 변화 시 토큰 초기화, held-by-other/lost 배너 + 강제 획득 버튼.
- **외부(코덱스) 리뷰 3라운드**로 배포 전 발견·수정한 결함: TOCTOU 권한 검사 레이스, `clock_timestamp()` 미사용(TTL이 트랜잭션 시작 시각에 고정), observe 모드 감사로그 누락, 만료 경계에서 `peekLock()`의 `null`을 LockRow로 위장하던 버그, `syncPaused` 재진입/local-only 환자 해제 누락, `<StrictMode>` 중복 acquire, 영상 분석 apply 누락 토큰, 프리셋 모달의 락 가드 우회.
- 검증: mock 단위 테스트 90건 + 실제 두 DB 커넥션으로 acquire 경합·FOR UPDATE 직렬화를 검증하는 통합 테스트(`TEST_DATABASE_URL` 있을 때만 실행).

### v6.2.4 (2026-08-01) — 경추/팔꿈치/손목 모듈 저장 무한루프 수정 (#77)

`syncCervicalModuleData`/`syncElbowModuleData`/`syncWristModuleData`가 `JSON.stringify`로 변경 여부를 비교하는데, 정규화 과정에서 객체 키가 고정 순서로 재정렬되면서 원본과 키 순서만 달라도 `changed=true`로 오판했다. PostgreSQL JSONB는 키 삽입 순서를 보존하지 않아 서버 왕복 시마다 이 오판이 반복되어 동일 payload가 계속 재저장되는 무한 루프가 발생했다.

- 키 순서에 무관한 `stableStringify()`를 `core/utils/common.js`에 추가하고 세 모듈의 `serialize()`에 적용. 회귀 테스트 추가.

### v6.2.3 (2026-07-30) — 경추 모듈 부담 작업 0건 시 완료 배지 오판정 수정

경추 상병 평가(상병 상태·업무관련성)를 다 채워도 부담 작업을 하나도 입력하지 않으면(= "경추부담 작업 없음", 유효한 상태) 환자 목록 사이드바가 영원히 미완료(빨간 점)로 남던 문제 수정.

- **원인**: `isCervicalAssessmentComplete()`(사이드바 완료 배지 판정)가 화면 표시 로직과 별개로 자체 완료 기준을 갖고 있었는데, 모든 직업의 작업 수가 0건이면 무조건 `false`를 반환하는 조기 반환문이 있었음 — 부담 작업이 실제로 없는 정상 케이스와 "작업 입력을 깜빡한" 케이스를 구분하지 못했음.
- **수정**: 조기 반환문 제거 — 작업이 0건인 직업은 입력 누락 판정에서 제외(빈 배열은 자연히 완료로 처리)하고, 상병 평가만 채워지면 완료로 판정하도록 변경. 화면에 표시되는 "경추부담 작업 없음" 처리와 판정 기준을 일치시킴.
- **변경 파일**: `cervical/utils/calculations.js`, 신규 `cervical/utils/__tests__/calculations.test.js`(회귀 테스트 7건).
- 검증: 클라이언트 964 tests pass(신규 7건), `npm run lint` 0 errors, `build:web` 통과. Playwright로 실제 환자(경추 상병만, 작업 0건, 상병 평가만 입력) 생성해 사이드바 완료(초록 점) 표시 확인.

### v6.2.2 (2026-07-30) — 종합소견 미리보기 그룹/개별 탭 정리 + 낮음 사유 그룹 구분 표시

종합평가 패턴 그룹화(v6.2.0) 도입 후 실사용 피드백을 반영해 미리보기 탭 구성과 그룹 카드 표시를 다듬음.

- **미리보기 탭 명칭·연동 정리**: "EMR 종합소견"/"통합 리포트 초안" 탭을 "종합소견(그룹)"/"종합소견(개별)"로 이름을 바꾸고, 좌측 패턴 그룹/개별 카드 토글을 바꾸면 미리보기 탭도 자동으로 따라가도록 연동(수동으로 다른 탭을 눌러 비교하는 것은 계속 허용). 두 탭 모두 CP949 byte 게이지를 표시(기존에는 그룹 탭에만 있었음). `generateUnifiedEMR(patient, groupOutputOverride)`에 override 파라미터를 추가해 저장된 `reportOptions` 값과 무관하게 그룹/개별 두 형식을 동시에 계산.
- **낮음 사유 그룹 제목 구분**: 상병 상태·업무관련성은 같지만 낮음 사유만 달라 별도 그룹으로 갈린 카드들이 제목이 똑같아 보여 헷갈리던 문제 — 업무관련성이 낮음인 그룹은 제목 뒤에 "낮음 사유 N" 연번을 붙여 구분. 그룹 카드 하단 캐션은 "낮음 사유" → "낮음 사유 상세"로 문구 변경.
- **그룹 카드 구성원 기본 펼침**: 그룹을 펼쳐야 상병 구성원이 보이던 기본값을 반전 — 이제 기본으로 펼쳐져 보이고, "구성원 접기" 버튼으로 감출 수 있음.
- **손목/팔꿈치 요약 가독성**: EMR 종합소견의 손목/팔꿈치 직업별 노출 요약에 직업명이 표시되지 않아 어느 직업 얘기인지 헷갈리던 문제 — 직업명 헤더(`[직업명]`)를 추가하고 직업이 바뀔 때마다 줄바꿈.
- **변경 파일**: `AssessmentGroupView.jsx`, `AssessmentStep.jsx`, `emrReport.js`(`generateUnifiedEMR` override + `buildExposureSummary` 직업명 헤더).
- 검증: 클라이언트 957 tests pass(신규 4건), `npm run lint` 0 errors, `build:web`/`build:electron` 통과. Electron/서버 무변경.

### v6.2.1 (2026-07-30) — 손목/팔꿈치 BK유형 그룹 자동 동기화 수정

동일 BK유형으로 묶인 상병 카드가 대표값만 화면에 보여주고 개별 진단의 실제 저장값은 비어있는 채로 남아, 입력 순서(신규 상병 자동 합류 / 개별 카드 첫 BK유형 수동 선택 / 진단코드 변경에 의한 자동추론 변경)에 따라 "다 채웠는데 미완료" 플래그가 뜨던 문제 수정.

- **세 가지 합류 경로 모두 동기화**: 신규 진단이 기존 필드 그룹에 자동 합류, 개별 카드에서 BK유형을 처음 수동 선택, 진단코드 수정으로 자동추론 BK유형이 바뀌는 경우 — 모두 그룹 내 최고점수(가장 많이 채워진) entry를 donor로 찾아 즉시 동기화. 동기화 발생 시 "○○ 상병에 △△ 상병과 동일한 값이 자동 적용되었습니다" 안내 배너 표시(`bkAutoSyncedFrom` 마커, 사용자가 직접 편집하면 자동 해제).
- **대표값 선택 로직 정합화**: 자동 동기화의 donor 선택을 첫 매치(`.find()`)에서 화면 표시(`pickRepresentativeEntry`)와 동일한 최고 점수 기준으로 통일.
- **기존 mismatch 경고 정정**: "통합되었습니다"라는 사실과 다른 문구를 "실제 저장값이 서로 다릅니다"로 정정하고, "표시된 대표값을 전체 상병에 적용" 복구 버튼 추가.
- 검증: `npm run lint` 0 errors, `npm run build:web` 통과, 클라이언트 953 tests pass.

### v6.2.0 (2026-07-30) — 종합평가 패턴 그룹화 + EMR byte 절감 + K-L/Ellman 조건부 표시

상병이 50건을 넘어가면 종합소견 좌측 패널에서 우/좌 개별 클릭이 과도해지고, EMR 종합소견(txtSyth1Cont)이 CP949 3,950byte를 넘어 잘리던 문제를 해결.

- **종합평가 패턴 그룹화**: 상병+방향(평가단위) 단위로 동일한 상태·업무관련성 패턴을 묶어 그룹 단위로 일괄 입력/Undo 할 수 있는 `AssessmentGroupView`/`AssessmentPatternEditor` 신규. 기존 환자는 `shared.reportOptions.groupAssessmentResults` 옵션 미설정 시 출력이 그대로 유지되고, 그룹 뷰 자체는 이 옵션과 무관하게 항상 열려 있어 기존 환자의 미완료 건도 그룹 화면에서 바로 처리 가능.
- **EMR byte 절감**: `emrText.js`로 CP949 byte 계산/절단 유틸 분리 + b6 신체부담 평가 요약본(`buildExposureSummary`) 추가로 b8 축소, 미리보기에 byte 게이지 탭 추가. EMR 전송 전 종합소견이 한도를 초과하면 확인창 표시.
- **K-L/Ellman 조건부 표시**: `supportsKlGrade`/`supportsEllmanClass` — 무릎관절증(M17.0/M17.9)·회전근개(M75.1) 등 조건에 맞는 상병에만 K-L Grade/Ellman Class 입력창 노출(무관한 상병에 불필요한 입력란이 뜨던 문제 해소).
- 검증: 리뷰 지적사항(방향 미선택 상병 그룹 출력 누락, byte 게이지 반올림 오판정, 그룹 전체수정 모달 초기값 미채움 등) 다수 후속 수정 포함. 상세는 커밋 이력(#72) 참조.

### v6.1.6 (2026-07-10) — 환자 목록 의사별 필터 + 비담당 환자 열람성(복사/스크롤) 개선 + EMR 디바이스 rate-limit 수정

- **의사별 필터 드롭다운**: 환자 목록 사이드바의 "내 담당"/"전체" 버튼 토글을 대시보드 통계와 동일한 드롭다운(전체/내 담당/의사별/미배정)으로 교체 — 서버가 이미 지원하던 `GET /api/patients?scope=<의사UUID>`를 프론트에서 노출. admin이 특정 의사·미배정을 선택해도 무조건 `all`로 되돌아가던 기존 버그 수정. 명부 로딩 상태(loading/ready/error)를 도입해 사이드바·대시보드 두 곳의 scope 유효성 가드를 하나로 통합(정책 충돌 제거).
- **비담당 환자 복사·스크롤 허용**: 비담당 환자 조회 시 HTML `inert` 속성으로 전체 콘텐츠를 감싸던 방식이 텍스트 선택(복사)과 스크롤까지 막아 내용이 길면 읽을 수조차 없던 문제 수정 — capture-phase 이벤트 차단(클릭/키보드/입력/붙여넣기/드롭)으로 교체해 편집 상호작용만 막고 복사·스크롤은 허용. 프리셋 적용 경로에 누락돼 있던 담당의 권한 체크도 함께 보강.
- **EMR 디바이스 등록 rate-limit 자기악순환 방지**: `tryRegister()`가 5분 flush 주기 그대로 재등록 확인을 보내 시간당 12회로 서버 한도(5회/시간/사용자)를 항상 초과했고, 429 응답을 하드 실패로 오인해 상태를 error로 강등 — 관리자가 승인해도 클라이언트가 "장치 등록 필요"를 계속 표시하던 문제. 재시도 간격을 20분으로 늘리고 429는 상태를 유지한 채 조용히 재시도하도록 수정.
- **테스트 인프라**: jsdom + `@testing-library/react`/`user-event` 신규 도입(이 저장소 첫 컴포넌트 렌더링 테스트). 관련 로직 단위/렌더 테스트 36건 추가.
- 검증: 클라이언트 872 tests pass, `build:web` 통과. 서버/Electron 무변경 → 인트라넷 설치본 재배포 불필요(서버 이미지만 갱신하면 반영).

### v6.1.5 (2026-07-10) — 영상분석 어깨 반복 시간합 계산기 + 공정별 값 표시 (6.0-16·6.0-17)

- **어깨 반복 시간합 계산기(6.0-16)**: 계약·모듈 필드·집계·환산까지 배선만 돼 있고 계산기가 없던 `repetitiveMediumHours`/`repetitiveFastHours`(상완거상 반복 4~14회·15회↑ 시간합) 구현 — 사이클(half-swing 2개) 온셋 간격을 순간빈도로 밴딩(medium 4~15회/분, fast 15회/분↑). 좌/우 개별 표시용 candidate 4키(`repetitiveMedium/FastHoursLeft/Right`) 신규. 어깨 반복 계열 6키 전부 "상지반복" 프로필에서만 요청·생성·표시(신규 `videoFeatureProfiles.js`가 프로필 정책 단일 source).
- **공정별 값 표시(6.0-17)**: 직업 단위 제안(무릎·어깨) 각 행 아래 공정별 기여값+원값 서브행 병기(서브행 합=직업 합계 정합). flat 참고 후보는 featureKey별로 그룹핑해 헤더 1개 + 공정별 서브행으로 재구성(이전엔 공정마다 라벨이 중복 노출). `processFeatureAggregationMode` 계약 필드 신규 — 리로드 후에도 공정별 기여값 재계산이 정확하도록 분석 소스(mock/서버)를 영속화.
- 검증: Python(services/pose-inference) 전체 PASS(버스트-휴지·gap 경계 회귀 포함), 클라이언트 836 tests pass, `build:web`/`lint` 통과. dev 라이브(Playwright)로 공정별 기여값 합=직업 합계 수치 정합 확인. **Electron 셸 무변경 → 인트라넷 설치본 재배포 불필요(서버 이미지만 갱신, 오프라인 패키지의 `electron/` 폴더는 v6.1.4 인스톨러 재사용)**. 상세는 [docs/VIDEO_ANALYSIS_IMPLEMENTATION_PLAN.md](docs/VIDEO_ANALYSIS_IMPLEMENTATION_PLAN.md) 6.0-16/6.0-17 항목.

### v6.1.4 (2026-06-30) — EMR 재해일자 매칭 회귀 수정 + 일괄입력 빈 양식 다운로드

- **EMR 재해일자 매칭 회귀 수정**: EMR 페이지 VBScript 핸들러 시그니처는 `SSRHPLANLIST_DblClick(iCol, iRow)`=(열, 행)·행 1-based인데 v6.1.3 리팩터에서 `(row, 1)`로 호출해 **항상 1번 행만 로드**되던 문제 → `(0, row)` + 1-based 스캔으로 복구. 사용자가 입력한 재해일자는 보존(미입력 시에만 자동 채움)하여 불일치 폴백이 입력값을 덮어쓰지 않음.
- **일괄입력 빈 양식 다운로드 상시 제공**: 환자가 0명이어도 상단 툴바 "일괄입력 양식" + 일괄 Import 모달 "빈 양식 다운로드"로 헤더만 있는 양식(`exportBatchTemplate`)을 받을 수 있음 — 처음 사용자가 작성용 엑셀을 만들 수 있게.
- 검증: C# 빌드 0 errors / 0 warnings, 클라이언트 812 tests pass. 오프라인 패키지(906MB) 빌드. **Electron/C# 헬퍼 변경 포함 → 인트라넷 설치본 재배포 필요.**

### v6.1.3 (2026-06-30) — EMR 추출 재해일자별 신청건 매칭 + 성별 자동입력 + 직접입력 바이트 한도 완화

- **재해일자별 신청건 매칭**: EMR 추출 시 입력내역(`SSRHPLANLIST`)에 재해일자가 다른 여러 신청건이 있으면 환자 재해일자와 일치하는 건만 로드. 미입력 시 1번 항목 + "재해일자가 다른 신청건이 있습니다" 경고, 일치 건 없으면 1번 항목 + 경고. 배치 모드 stale-grid 방지 witness(`txtSsnNo`) + 변경감지 폴링.
- **성별 자동 추출**: `txtSex`(남/여) 우선, 비어 있으면 주민번호 7번째 숫자(1·3·5·7=남, 2·4·6·8=여)로 파생 → 앱 `male`/`female` 매핑.
- **직접입력 바이트 한도 완화**: 소견서 주입 시 바이트 계산을 UTF-8(한글 3바이트)에서 **CP949 근사(한글 2바이트)·한도 3950**으로 교체 — 한글이 실제 EMR 4000바이트 한도 내에서 더 많이 들어가도록(이전엔 ~2,600바이트에서 일찍 잘림).
- 검증: C# 빌드 0 errors, 클라이언트 812 tests pass.

### v6.1.2 (2026-06-30) — 직업 프리셋 조직 공유

직업 노출 프리셋을 개인(private) 저장에서 **조직 공유(organization)** 로 확장. 저장 모달 공개범위 토글(인트라넷 기본=조직 공유) + 검색/조회 소유자 배지·읽기전용 + 관리자 '프리셋 공유' 탭(양방향 전환) + 마이그레이션 0023(기존 private 백필, 토글 UI와 동일 릴리스로만 배포). **Electron 셸 무변경 → 서버 이미지만 갱신.**

### v6.1.1 (2026-06-28) — 영상분석 처리시간 안정화 + 추론 디바이스(GPU) 토글 (6.0-12)

손목(wholebody) 추론 처리시간 deadline 일관화(클라 폴링이 추론보다 먼저 포기하던 문제 해결) + 조직별 추론 디바이스 토글(auto/cpu/cuda) + 검수 overlay 손 keypoint 가독성 개선. 마이그레이션 0022. **Electron 셸 무변경.** (상세: [docs/VIDEO_ANALYSIS_IMPLEMENTATION_PLAN.md](docs/VIDEO_ANALYSIS_IMPLEMENTATION_PLAN.md))

### v6.1.0 (2026-06-28) — 영상분석 손목(wholebody) + 상지 반복빈도 candidate

근골격계 부담작업 영상분석에 손목/손가락(wholebody 포즈)·상지 반복빈도를 "참고용 candidate"(자동입력 없음)로 추가. 손목은 "손목·손" 프로필 클립만 on-demand wholebody 추론(굴곡=측면·편위=정면 시점 게이트), 어깨/팔꿈치 반복빈도(cycles/min) candidate. 에어갭 모델 manifest role 분리(`pose-body`/`pose-wholebody`). (M4 6.0-10·6.0-11 — 상세는 [docs/VIDEO_ANALYSIS_IMPLEMENTATION_PLAN.md](docs/VIDEO_ANALYSIS_IMPLEMENTATION_PLAN.md))

### v6.0.0 (2026-06-22) — M4 영상분석 시범 운영(참고용) + 에어갭 패키징

근골격계 부담작업 영상분석(자세 추정)을 "참고용 시범 운영"(미검증 배너 + 수정사유 피드백, 자동 게이팅 비활성)으로 활성화하고 에어갭 오프라인 배포 패키지를 완성.

- **영상분석 요약**: 레시피 버전관리(코드 commit·가중치 sha·키포인트 계약 기록, 미검증은 apply fail-closed) + Python 포즈 추론(onnxruntime-cpu)을 app 이미지에 동봉(`.onnx` SHA256 대조). 상세는 [docs/VIDEO_ANALYSIS_IMPLEMENTATION_PLAN.md](docs/VIDEO_ANALYSIS_IMPLEMENTATION_PLAN.md).
- **오프라인 패키지**: `scripts/export-offline-package.ps1` — 실파일 sha 검증·dirty 가드·`release-manifest.json` 생성. compose에 `video_uploads` 볼륨 + 추론 mem/cpu 제한.
- **대시보드**: 관리자 의사별 통계 드롭다운 + 위험도 '낮음' 사유 7항목 분할.
- 검증: 서버 513 / 클라이언트 770 tests pass, docker build + `--network none` 추론 smoke 통과.

### v5.1.8 (2026-06-13) — 보안 점검 적용: AI 프록시 모델 allowlist + Electron IPC 보강 + PDF 푸터 이스케이프

전체 코드 리뷰(보안/리팩터링/정리) 1차 적용분. 즉시 적용 가능한 보안 보강과 정리 작업.

- **AI 프록시 모델 allowlist** (`api/analyze.js`): 허용된 Gemini/Claude 모델 외 요청은 400 반환 — 비용 탈취·경로 조작 방지.
- **Electron IPC 보강** (`electron/main.js`): `fs-migrate` 핸들러 3곳에 `sanitizeId()` 적용(path traversal 방지), `set-access-token`에 `isAllowedSender` origin 검사 추가.
- **PDF 푸터 XSS 방지**: elbow/wrist/shoulder 모듈 export의 PDF 푸터에 `escapeHtml` 적용 (knee는 기존부터 적용됨).
- **정리**: 미사용 `electron/preload.js`, `types/placeholder.d.ts`, `artifacts/elbow_module_structure.md` 삭제 + CLAUDE.md/AGENTS.md/README.md의 구조 참조를 `preload-intranet.js`/`preload-standalone.js`로 갱신.
- 검증: 클라이언트 446 tests pass, `npm run build:web` 통과. package.json 버전 미변경.

#### 2차 적용분 (2026-06-15) — 코드 구조 리팩터링 + 종합소견 Excel 일괄입출력

- **BatchImportModal 모듈화**: 587줄짜리 `handleImport`를 knee/shoulder/elbow/wrist/
  cervical/spine 6개 모듈의 `registerModule().batchImportConfig(columns/applyRow)`로
  분리, 공통 헬퍼는 `src/core/utils/batchImportHelpers.js`로 이동.
- **App.jsx 오케스트레이션 분할**: 987줄 → 624줄. 신규 훅 5개(`useAuthSync`,
  `useAppSettings`, `useEvaluationDateSync`, `useElectronMenuEvents`,
  `useConflictResolution`) + `AppModals.jsx` 컴포넌트로 순수 이동(로직 변경 없음).
- **AI 호출 모델 상수 공유**: 레포 루트에 `ai-models.config.cjs` 신설
  (ALLOWED_MODELS / DEFAULT_CLAUDE_MODEL / DEFAULT_GEMINI_MODEL / CLAUDE_MAX_TOKENS /
  GEMINI_MAX_OUTPUT_TOKENS) — `api/analyze.js`(ESM)와 `electron/main.js`(CJS) 양쪽의
  하드코딩 제거 후 공용 참조.
- **createTestPatients lazy 분리**: `src/core/utils/data.js`(859줄)의 테스트 데이터
  생성 로직을 `src/core/fixtures/createTestPatients.js`로 이동, `usePatientCrud.js`에서
  동적 import로 로드 — 빌드 시 별도 청크(`createTestPatients-*.js`)로 분리.
- **종합소견 Excel 일괄내보내기·일괄입력**: "일괄입력 형식" 엑셀(`BATCH_HEADERS`/
  `generateBatchRows`)의 'Ellman(좌)' 컬럼 뒤에 **상병상태(우/좌)·업무관련성(우/좌)·
  업무관련성낮음사유(우/좌)·수직분포원리·동반척추증** 8개 컬럼 추가. 재import 시
  `batchImportHelpers.js`의 `applyDiagnosisAssessment`가 값을 진단에 반영(spine
  전용 필드는 `moduleId === 'spine'`일 때만). 기존 환자·기존 진단의 평가값만 갱신되는
  재import도 "가져올 데이터가 없습니다"로 막히지 않도록 `stats.updatedAssessments`
  카운터를 완료 조건에 추가했고, 기존 값과 동일한 평가값은 갱신 건수에서 제외.
- **문서**: CLAUDE.md에 cervical/wrist/server(11개 라우터)/shared-contracts 섹션 추가,
  `docs/VERCEL_AI_PROXY_HARDENING.md` 신규(운영자용 Vercel 보안 설정 가이드).
- 검증: vitest 471 passed, `npm run build:web` / `build:electron` 통과, `npm run lint` 0 errors.

### v5.1.7 (2026-06-04) — 척추 MDDM dailyDose 임계치·중증도 사다리 하향 (임상 피드백)

v5.1.3 공식 환자의 일일선량(dailyDose) 임계치가 너무 높다는 임상 피드백 반영. 임계치는 평생누적용량 포함/제외 게이트이자 중증도 "중등도하" 진입값이라, 사다리 전체를 함께 하향.

- **dailyDose 임계치** (`thresholds.dailyDose.v513`): 남 5.5 / 여 3.5 → **남 4.0 / 여 3.0 kN·h** (legacy 남 2.0 / 여 0.5 불변).
- **중증도 사다리** (`classifySpineSeverity`): 정연한 비례(여=남×0.75)로 재설계 — 남 `중등도하 ≥4.0 / 중등도상 >6.0 / 고도 >8.0`, 여 `≥3.0 / >4.5 / >6.0`. 압박력(N) 경계(6,000/5,000/4,000N)와 단일 사다리 "모든 환자 일괄 적용" 구조는 불변.
- 단일 사다리라 legacy 공식 환자의 중증도 라벨도 새 기준을 따름(legacy dailyDose 스케일이 작아 실무 영향 미미).
- 변경: `thresholds.js`, `calculations.js`(classifySpineSeverity), 테스트(경계값 가드 보강), `docs/PRD.md`. 테스트 446개 통과.

### v5.1.6 (2026-06-01) — 척추 모듈에 전신진동(BK2110) 평가 추가 + MDDM과 공존

척추 모듈에 전신진동(BK2110) 평가를 추가하고, 기존 요추 압박력(MDDM)과 한 환자에서 독립적으로 공존하도록 구조 개편.

**전신진동(BK2110) 신규:**
- 진동가속도(aw)를 최소~최대 **범위**로 입력 → 하한·상한 시나리오로 Amax(8)·DV를 구간으로 산출(단일 대표축 단순화). 구간별 `A(8)=aw·√(T/8h)`, 직업 내 다구간 에너지합, 평생 `DV=Σ Amax(8)²·근무일수·근속연수`(Amax(8)≥0.63 게이트).
- 판정 기준: 일일 `Amax(8)≥0.63 m/s²`, 평생 `DV,RI=1400 (m/s²)²`. 다중 직업은 Amax(8) 직업별 최대 집계 + DV 직업 간 합산. 위험도는 평생 DV 기준.
- 입력 UI: aw 범위·1일 노출시간(단위별 max), invalid 구간(상한<하한) 계산 제외+경고, 직업력 없으면 추가 비활성, 장비별 진동가속도 참고표(접기/펼치기).
- 신규 파일: `vibrationCalc.js`(계산), `VibrationEvaluation.jsx`·`VibrationIntervalManager/Editor`·`VibrationResultPanel`(UI), `time.js`(순환참조 회피용 leaf), `sectionText.js`(WBV 섹션 텍스트), 테스트 `vibrationCalc.test.js`.

**MDDM ↔ WBV 공존 (구조 개편):**
- `computeSpineCalc`가 MDDM(top-level 평탄 필드) + WBV(`calc.vibration` 서브객체)를 함께 반환. 기존 `evalMethod` 디스패처(상호배타) 폐기 → 종합소견·EMR·엑셀에 두 평가 모두 출력.
- 두 평가 모두 3상태 토글(미평가/노출없음/노출있음). **present일 때만** 결과 패널·종합소견·내보내기에 표시(none·unknown은 공간 절약 위해 전부 생략). MDDM은 입력 부담↓ 위해 기본 present, WBV는 기본 unknown.
- 단일 패널 상단 탭(`activeSpineTab`)으로 MDDM/WBV 편집 전환, 결과 패널은 둘 다 렌더(각자 status로 게이트).
- 완료 판정: `(MDDM 유효 || WBV 유효) && 상병` — 둘 중 하나만 평가해도 완료.
- 하위호환: `resolveMddmStatus`/`resolveVibrationStatus` 헬퍼로 기존 환자(MDDM 작업 있으면 present)·1차 WBV 환자(intervals 있으면 present) 마이그레이션. 일괄 엑셀은 MDDM present일 때만 작업 행 생성.
- `patientCompletion`이 `isComplete`에 `activeModules` 전달(진단 모듈 매핑 fallback 보강). AI 시스템 프롬프트에 BK2110 기준 추가. cervical `generateJobNarrative` 미사용 인자 제거(lint).

테스트 442개 통과, build:web 성공.

### v5.1.5 (2026-05-29) — 척추 임계치·중증도 v5.1.3 스케일 재조정 + 위험/업무관련성 BSG 단일화

v5.1.3 일일선량 공식 정정으로 `dailyDoseKNh` 자릿수와 분포가 바뀐 뒤에도 임계치·중증도·위험/업무관련성 분기는 옛 공식 기준 그대로였음. 새 공식 스케일에 맞춰 일괄 재조정하고, KPI/위험/업무관련성이 비교 대상으로 삼는 기준을 독일 법원(BSG) 단일로 통일.

**척추(spine):**
- `thresholds.dailyDose` 버전별 분기 — v5.1.3: 남 5.5 / 여 3.5 kN·h, legacy: 남 2.0 / 여 0.5 kN·h (보존). `calculateLifetimeDose(..., formulaVersion)`이 환자 버전에 따라 임계치 선택.
- `classifySpineSeverity` 새 공식 스케일로 재조정 — 남 고도 `>10 kN·h`, 중등도상 `>8.0`, 중등도하 `≥5.5`; 여 고도 `>8.0`, 중등도상 `>5.5`, 중등도하 `≥3.5` (최대압박력 기준은 남녀 모두 6000/5000/4000N으로 통일).
- KPI "평생 누적 용량" 카드: 비교 기준 DWS2 → 독일 법원(BSG). 서브 = `독일 법원(BSG) NN%`, highlight = `court.percent ≥ 80`. 하단 3개 비교 카드(MDDM/독일 법원/DWS2)는 참고용으로 그대로 유지.
- 위험 배너(`assessRisk`): `comparison.court.percent` 직접 판정. `>100%` danger / `80~100%` warning / `<80%` safe.
- 업무관련성(`assessWorkRelatedness`): court 단일 3단계. `>courtLimit` 높음 / `courtHalf≤x≤courtLimit` 불충분(다른 요건 고려) / `<courtHalf` 낮음. 기여도 분모 = courtLimit.
- 종합소견 미리보기 / EMR 텍스트의 척추 섹션에서 `[적용 공식: …]` 라인 제거 — 외부로 나가는 산출물에는 비공개. SpineResultPanel 화면 배지는 임상가 확인용으로 유지.

**경추(cervical) 모듈:**
- "BK2109 위험 요인" / "업무관련성 위험 요인" 라벨 불일치를 **"확인된 목 부위 부담 지표"** 로 통일.
- 표시 항목 `riskFactorItems`(BK2109 한정 4개) → `flagItems`(확인된 모든 양성 flag)로 확장. 부담평가/종합소견 미리보기·EMR·통합 Excel 모두 동일.
- `generateJobNarrative` 첫 줄 `직업: {jobName}` 제거 → 카드 제목/`- 직력N:` 라인의 직업명 중복 해소.

**기타:**
- LandingScreen: 환자가 있는 intranet 모드에서 "환자 목록 보기"와 "작업 목록 돌아가기"가 동시 노출되던 중복 해소 — `patients.length === 0`일 때만 "환자 목록 보기" 노출(서버에 환자만 있는 케이스의 진입 경로 유지).
- AssessmentTab: "수직분포 정리" → "수직분포 원리" 오타 수정.

영향 범위: 환자 데이터 스키마 변경 없음. legacy 환자도 spine 작업을 편집하면 기존 `promoteSpineFormula`로 자동 v5.1.3 승격 + 새 임계치 적용(공식·임계치 묶음 일관). 397 tests pass.

### v5.1.4 (2026-05-28) — 척추 공식 버전 UI 노출

v5.1.3에서 환자별로 legacy / v5.1.3 공식이 분기되지만 UI에 표시되지 않아 임상가가 어느 공식 적용 중인지 알 수 없던 문제 해결.

- **SpineResultPanel**: "MDDM 결과" 제목 옆에 `MDDM v5.1.3` (초록) / `MDDM 레거시` (호박색) 배지 추가, 마우스 오버 시 의미 + 자동 승격 안내 tooltip
- **PDF (reportGenerator)·EMR (exportService)**: 척추 섹션 헤더에 `[적용 공식: ...]` 라인 추가 — 정적 산출물(소견서/내보내기 텍스트)에도 어느 공식으로 계산된 결과인지 기록되어 사후 추적·재발급 시점 비교 가능
- index.css에 `.spine-formula-badge` 스타일

배포 시 같은 v5.1.3 태그 덮어쓰기 회피를 위해 5.1.4로 patch 범프. 계산 로직 변경 없음, 기존 환자 데이터 영향 없음.

### v5.1.3 (2026-05-28) — 척추 일일선량 공식 정정 + 레거시 보존 + 여성 중증도 분리

**공식 정정**: `calculateDailyDose`를 원형 MDDM 공식 `D_r = √(Σ F²·t / 8h) · 8h`로 정정 (8h 정규화/재곱 누락, 시간을 초로 누적하던 단위 불일치 해결). 동일 입력에 대해 새 공식 결과가 이전 대비 약 ×2.83(=√8) 증가.

**레거시 결과 보존**: 모듈 데이터에 `formulaVersion` 필드 신설. 기존 환자(필드 부재)는 옛 공식 그대로 — 이전 PDF/EMR 출력과 100% 동일하게 일일선량·평생누적량·위험도·작업별 일일 기여 모두 보존. spine 작업을 실제로 추가/수정/삭제·드래그 reorder·프리셋 적용·BatchImport로 task 생성한 시점에 자동으로 `v5.1.3`으로 승격되어 새 공식 적용. sharedJobId 자동 정리(단순 열기) 경로에서는 승격 안 함. 서버 마이그레이션 불필요(JSONB payload에 자연 흡수).

**여성 중증도 경계값 분리**: 종합소견의 일일 노출 중증도(고도/중등도상/중등도하/경도) 기준이 기존 남녀 공통 → 남녀 분리. 남성은 기존 동일, 여성은 더 민감한 기준(0.5/2.0/3.0 kN·h, 3,000/4,000/5,000 N).

**작업별 일일 기여 표시**: v5.1.3 환자에서 작업별 기여는 총량을 `F²·t` 비중대로 배분 → 작업별 합 = 총 일일선량 보장(비가산성 해결). legacy 환자는 기존 단일 작업 공식 그대로 유지.

**코드 정리**: `reportGenerator.js`·`exportService.js`에 중복되던 spine 중증도 분류와 작업별 기여 계산을 `src/modules/spine/utils/calculations.js`의 `classifySpineSeverity`·`getSpineTaskDoses`로 추출. 상수는 `src/modules/spine/utils/formulaVersion.js`에 분리.

### v5.1.2 (2026-05-26) — 대시보드 통계 확장 + 최근활동 timestamp 계약 정리

서버 모드 전환 후 노출된 최근활동 회귀 (다음 날 옛 환자가 다시 상단에 올라오는 증상)를 데이터 계약 차원에서 수정. 대시보드 카드 의미 강화 + 인트라넷 테스트 버튼 가드.

**최근활동 timestamp 계약**
- 서버 `toResponse()`: `updatedAt`(DB `updated_at`으로 무조건 덮어쓰기, stale payload 차단) + `createdAt`(payload 값 우선, 없으면 DB `created_at`) 명시
- 클라이언트 `getRecentActivityTimestamp`: `updatedAt → _savedAt → createdAt` 폴백, `sync.lastSyncedAt`은 동기화 시각이라 의도적으로 제외, `Date.parse()` 숫자 비교
- `touchPatientRecord`가 모든 환자 변경 진입점에서 `updatedAt` 일관 set (이전엔 caller별로 비대칭)
- 회귀 테스트: 서버 4건, 클라이언트 4건

**대시보드 카드 확장**
- 헤더 3영역(좌 spacer / 중앙 로그인 배지 / 우 scope 토글)로 통합
- 내 환자 scope 마지막 카드: "내 미완료 평가" → **"내 환자 평가 완료율"** (진행중 카드와 중복 해소)
- 신규 카드 5종 (모두 전체/남/여 토글):
  1. 성별 비율 (SVG 도넛, 세그먼트 위 라벨 직접 표시)
  2. 평균 연령
  3. 연령대 분포 (30대↓ / 40대 / 50대 / 60대 / 70대↑)
  4. 대표 직종 Top 5 (`jobs[0].jobName` 기준)
  5. 상병 Top 5 (`diagnoses[].code` 기준, 한 환자 중복 카운트 없음)
- 신규 헬퍼: `normalizeGender`(`M/F`·`남/여`·`male/female` 정규화), `computeAge`(`formatBirthDate` 재사용으로 YYYYMMDD도 처리)
- 카드 그리드: `repeat(auto-fit, minmax(200px, 1fr))` + `grid-auto-rows: minmax(170px, 1fr)` — 카드 수 증가에 자동 적응, 모든 카드 동일 높이

**테스트 버튼 가드 (인트라넷)**
- 비admin: LandingScreen 버튼 자체 숨김 + 핸들러 early return (이중 방어, 콘솔 우회 차단)
- admin: `showConfirm`으로 "목록 교체 + 서버 동기화 가능성" 안내

### v5.1.1 (2026-05-20) — 진단별 모듈 수동 지정

자동 매핑이 실패한 진단을 모듈에 수동으로 지정할 수 있도록 정책과 UI 통합.

**진단 모델 + 매핑 정책**
- 진단에 `moduleId` 필드 추가 (`null`=자동, `'knee'/'spine'/...`=수동 지정, `'__none__'`=해당 없음)
- `resolveDiagnosisModule()` 우선순위 단일화: `__none__` → 수동 → 자동 키워드 hint → 단일 활성 모듈 fallback
- 모든 모듈 필터(`isCervicalDiagnosis`, `isElbowDiagnosis`, `isWristDiagnosis`, knee/spine/shoulder 인라인 필터)를 `resolveDiagnosisModule` 기반으로 통일 — 자동 매핑이 실패한 진단도 수동 지정만 하면 해당 모듈 화면에 즉시 노출
- `MODULE_LABELS` export + `isValidDiagnosisModuleId()` 헬퍼로 UI/resolve 유효성 기준 일원화
- 정책 회귀 보호용 단위 테스트 7건 추가

**UI**
- 진단 카드에 "평가 모듈" 드롭다운 추가 — "자동 (감지: 무릎)" / 등록 모듈 / "해당 없음"
- 수동 지정 시 진단 배지에 `· 수동` 표시
- 척추/경추 수동 지정 시 방향 라디오 자동 숨김
- 신규 환자 IntakeWizard 완료 시 진단의 명시 `moduleId`를 `selectedModules`에 자동 병합 → 모듈 선택 단계에서 빼먹어도 진단에 지정된 모듈은 자동 활성화
- 기존 환자 편집 시 `updateDiagnoses`가 수동 지정 모듈을 `activeModules`에 자동 추가 (기존 `modules[id]` 데이터는 보존)

**자동 매핑 키워드 보강**
- `족관절|발목` → knee 모듈로 임시 흡수 (전용 모듈 추가 시 분리 예정)
- `척골` → wrist 모듈

**인트라넷 Workspace Autosave 비활성화**
- 인트라넷 모드에서는 서버 patient sync가 단일 진실원이므로 로컬 autosave 복구 흐름 비활성화
- `workspaceAutosavePolicy` 헬퍼 신설, `useWorkspacePersistence` + `workspaceRepository` 인트라넷 가드 추가
- 로컬 모드 autosave UX는 변경 없음

### v5.1.0 (2026-05-20) — 다중 사용자 운영 UX 강화 + 권한 정책 + 척추 모듈 개선

v5.0.0 인트라넷 백엔드 도입 후 실제 운영에서 드러난 권한 미비점과 UX 결함을 정리.

**환자 권한 정책 (서버 + UI)**
- 환자 수정/삭제는 담당의(`assigned_doctor_user_id`) 또는 admin만 가능. 다른 의사 환자는 조회만 허용
- 신규 서버 미들웨어 `assignedDoctorOrAdmin` — `PATCH/DELETE /api/patients/:id`에 적용. 다른 org는 404(존재 누설 방지), 비담당은 403
- `POST /:id/assignment`(인계)는 현행 admin 전용 유지
- 신규 환자 생성 시 doctor 세션이면 클라이언트에서 `assignedDoctorUserId` 자동 mirroring → sync 전에도 본인 환자 정상 수정
- 클라이언트 헬퍼 `canEditPatient` / `canDeletePatient` — 로컬 모드는 단일 사용자라 항상 true, redacted는 항상 false
- PatientSidebar 삭제 버튼 게이팅 + 일괄 삭제는 patients 전체 기준 권한 검사
- StepContent 평가 영역을 HTML `inert` 속성으로 감싸 키보드 포커스/탭/스크린리더까지 차단
- `usePatientCrud.updatePatient` silent guard (EMR import / preset select / conflict resolve 등 우회 경로 차단)
- 동기화 시 403 받은 환자는 빨간 배너로 명시 표시, 정상 sync 시 자동 clear

**대시보드 scope 분리 (내 환자 / 전체)**
- 헤더 우상단 토글로 "내 환자 통계" ↔ "전체 통계" 전환 (인트라넷 + 로그인 시만 노출, 로컬 모드는 숨김)
- 별도 state로 분리 — 사이드바 환자 목록 sync는 건드리지 않음
- 'mine' 전용 카드: "내 미완료 평가 건수"
- 'all' 전용 카드: "의사별 환자 수 Top 5" (미배정 그룹 별도 표시)
- 빈 상태에서도 헤더+토글 보이고 "전체 보기로 전환" 버튼 제공

**다중 사용자 운영 UX**
- **인트라넷 차단 화면 탈출구**: 6개 차단 화면(서버 연결 중/연결 실패/세션 확인/로그인/비밀번호 변경/환자 목록 불러오는 중) 우상단에 "로컬 모드로 전환" 버튼 — 서버 장애/dev 환경에서 즉시 로컬 작업으로 전환 가능
- **랜딩에 "환자 목록 보기" 버튼**: 헤더 "대시보드" 클릭 후 랜딩에서 환자 목록으로 다시 빠져나가는 경로 마련 (인트라넷 + 환자 ≥ 1)
- **랜딩 로그인 사용자 배지**: 이름/역할 표시 (인트라넷만)
- **인트라넷에서 "초기화" 버튼 숨김**: 클라이언트 state만 비우는 동작이라 다중 사용자 환경에서는 삭제처럼 오해될 수 있어 인트라넷에서만 숨김. 로컬 모드는 유지

**척추 모듈 개선**
- 수직분포 / 동반 척추증을 **첫 spine 진단에만** 표시 (이전: 진단마다 반복). 기존 여러 진단에 흩어진 값은 첫 진단으로 자동 통합
- 첫 spine 진단 삭제 시 살아남은 진단으로 값 자동 이송 → 데이터 손실 방지
- **척추 작업 드래그앤드롭** — 같은 직업 탭 내에서 마우스로 작업 순서 변경. id 기반 재구성으로 다른 직업 순서 보존. 드래그 후 선택 유지. 위/아래 방향 인식 drop indicator
- 비목표: 터치/키보드 reorder (별도 작업)

**Caddy 호스트 포트 변경**
- 호스트 포트 80/443 → **8080/8443** (컨테이너 내부는 80/443 유지, Caddyfile 변경 없음)
- `CORS_ORIGINS` 환경변수에 `:8443` 포함 필요 (`.env.production`, `docker-compose.yml` 반영)
- 방화벽 인바운드 8080/8443 허용 필요

**개발 환경**
- 신규 `docker-compose.override.yml` — dev 스택만 `http://localhost:3000` (Vite) CORS 허용. prod compose는 영향 없음

**신규 문서**
- `docs/UPDATE_5.1.0.md` — v5.0.x → v5.1.0 현장 업데이트 절차 (예상 다운타임 ~10초, 검증 시나리오 8개, 롤백 무손실)

**검증**: 클라이언트 299 + 서버 369 = 668 tests pass. lint 0 errors. 빌드 성공.

### v5.0.0 (2026-05-16) — 인트라넷 백엔드 + 다중 사용자 모드 + 오프라인 배포

병원 인트라넷 환경에서 다중 사용자 운영을 위한 풀스택 백엔드를 도입했다.
기존 standalone(Electron/웹) 모드는 그대로 유지하며, **빌드 타깃**으로 인트라넷 모드를 분리.

**백엔드 인프라 (신규)**
- **API 서버**: Node.js 20 + TypeScript + Express, JWT 인증, bcrypt, must_change_password 정책
- **DB**: PostgreSQL 16, 15개 migration (사용자/조직/환자/직업력/상병/세션/감사로그/디바이스/프리셋/idempotency/retention/signup_request 등)
- **HTTPS 리버스 프록시**: Caddy 2 (내부 CA 자동 발급, leaf 인증서 자동 갱신)
- **감사 로그**: append-only 파티션 + 별도 read-only role(`wr_audit_reader`)
- **백업 + 모니터링**: 별도 컨테이너, GPG 암호화, stale 감지 + alert 파일 생성
- **컨테이너**: Docker Compose v2.17+ `!reset` 태그로 prod 오버레이 (포트 미노출, healthcheck)

**Electron 인트라넷 빌드 (신규)**
- **build-target**: `electron/build-target.json`으로 standalone/intranet 분기 (preload 분리)
- **Device 등록**: 앱 첫 실행 시 Ed25519 키페어 생성, 서버에 공개키 등록(pending → admin 승인 → active)
- **감사 로그 서명**: 모든 사용자 액션이 device 개인키로 서명되어 서버에 전송 + 큐 백업
- **EMR 접근 제어**: device active 상태일 때만 EMR helper 동작 허용
- **자가 치유**: `flushQueue` (5분 간격)에서 pending → active 자동 인식

**다중 사용자 시스템 (신규)**
- **역할**: admin / doctor / nurse / staff
- **AccountProfileModal**: 본인 정보/비밀번호 변경
- **AdminConsoleModal**: 사용자 관리, device 승인, 감사 로그 조회, 백업 상태, 가입 요청 처리
- **SignupRequestModal**: 비로그인 가입 요청 → admin 승인
- **ChangePasswordModal**: must_change_password 강제 흐름
- **LoginModal**: 인트라넷 모드 진입점

**데이터 동기화 (인트라넷)**
- **patientServerRepository**: 환자 데이터 서버 CRUD (assigned_doctor 자동 해결)
- **usePatientSync**: 실시간 환자 목록 동기화 + 충돌 감지
- **ConflictResolveModal**: 동일 환자 동시 편집 충돌 시 mine/theirs/merge 선택
- **localToServerMigrator**: 기존 standalone localStorage/파일 데이터 → 서버로 일회성 마이그레이션
- **MigrationReportModal**: 마이그레이션 결과 리포트

**오프라인 배포 패키징 (신규)**
- **scripts/export-offline-package.ps1**: Docker save → tar → zip 일괄 생성
  - app/backup-monitor/backup 이미지 + postgres:16-alpine + caddy:2-alpine + Electron 인스톨러 + 문서 + 스크립트
  - SHA256SUMS, release-manifest.json 자동 생성
  - 시크릿 누출 가드 (`.env`, `.asc` private key 등 패키지 제외 확인)
- **scripts/import-images.ps1 / .sh**: 오프라인 서버에서 `docker load` 일괄 처리
- **scripts/install-prod.ps1**: Windows 서버 자동 설치 (사전 검증 6단계 → up -d)
- **docker-compose.prod.yml**: prod 오버레이 (포트 미노출, healthcheck, image: 태그 고정)

**T46 프로덕션 릴리즈 리허설 (전 섹션 PASS)**
- volume 격리(`wr-prod_*`), migration 정합성, admin seed (비대화형 파이프 입력), 백업 + 복호화 검증, 롤백 dry-run, Go/No-Go 판정
- 발견된 개선 항목 모두 fix:
  - **alert resolve 권한**: `backup.sh`의 `write_json_atomic`에서 `_alerts/*.json` 생성 후 `chown 1000:1000` 적용 → admin 콘솔의 "해결" 버튼 500 에러 수정
  - **GPG passphrase**: `restore.sh`에 `GPG_PASSPHRASE` 환경변수 지원 추가 + 복구 전용 키페어(passphrase 없음) 별도 발급 가이드 추가

**문서 (신규/대폭 개정)**
- `docs/OFFLINE_DEPLOYMENT_PACKAGE.md` — 단계별 설치 절차 (Windows/Linux 분리, 12개 섹션, PowerShell 실행 정책 가이드 포함)
- `docs/PRODUCTION_RELEASE_PLAN.md` — 운영 절차서 (롤백 경로 6-2/6-3 분기)
- `docs/T46_GO_NO_GO.md` — 리허설 결과표
- `docs/T46_IMPLEMENTATION_PLAN.md` — 리허설 구현 계획
- `docs/OPERATIONS_RUNBOOK.md` — 운영 런북
- `docs/BACKUP_MONITORING_PLAN.md` — 백업 모니터링 설계
- `docs/INTRANET_DEPLOYMENT.md` — HTTPS / 내부 CA / 인증서 신뢰 등록 (3가지 방법)
- `docs/BACKUP_RESTORE.md` — 백업·복구 상세

### v4.2.1 (2026-04-27) — 대시보드 & 환자 관리 기능 강화

**대시보드 개선**
- **스택형 차트 추가**: 업무관련성 평가 결과별 세분화 (높음/낮음/미평가)
- **StackedBarChart 컴포넌트**: 범주별 색상 구분 + 인라인 범례 표시
- **차트 캡션**: 각 차트별 시간 범위 및 설명 추가
- **통계 함수 확대**: `dashboardStats.js`에 세분화된 계산 로직 추가

**환자 목록 & 검색 강화**
- **고급 정렬 기능**: 기본/이름/환자번호/생년월일/등록일/평가일 6가지 정렬 방식
- **인라인 정렬 토글**: 헤더 클릭으로 오름차순/내림차순 전환
- **고급 필터**: 모듈별/직업별/등록일 범위/평가일 범위 필터
- **직업 자동완성**: `JobFilterCombobox` 컴포넌트로 직업명 검색 제안
- **날짜 범위 선택**: 등록일/평가일 Start~End 범위 입력
- **필터 상태 기억**: 사용자가 설정한 정렬/필터 상태 유지
- **UX 개선**: 키보드 네비게이션 (↑↓ 화살표, Enter/Esc) 지원

**스타일 & CSS 변수**
- **차트 스타일**: `.dashboard-chart-area`, `.stacked-bar`, 범례 스타일 추가
- **필터 패널**: `.advanced-filter-section`, `.filter-group` 스타일 추가
- **자동완성 드롭다운**: `.jobfilter-combobox-list`, `.suggested-item` 스타일
- **다크모드 호환성**: 모든 신규 색상에 CSS 변수 적용

**코드 개선**
- **usePatientList**: 필터링 및 정렬 로직 모듈화
- **dashboardStats.js**: 세분화된 통계 함수 추가 (모듈별/평가결과별 집계)
- **컴포넌트 분리**: PatientSidebar에서 JobFilterCombobox 분리

### v4.2.0 (2026-04-25) — 아키텍처 리팩터링

**App.jsx 대규모 분리 리팩터링**
- **목표**: Monolithic App.jsx → 컴포넌트 + 훅으로 분리 (유지보수성·테스트 가능성 향상)
- **새로운 UI 컴포넌트** (`src/core/components/`)
  - `LandingScreen`: 홈 화면 및 환자 목록
  - `IntakeWizard`: 신규 환자 3단계 위자드 (기본정보 → 상병 → 모듈 선택)
  - `PatientSidebar`: 환자 목록 사이드바 (검색/필터/정렬)
  - `MainHeader`: 상단 헤더 (환자 정보, 설정, 도구)
  - `StepContent`: 활성 스텝 콘텐츠 렌더러
  - `StepIndicator`: 위자드 진행 표시기
  - `SaveLoadModals`: 저장/로드 모달
- **새로운 사용자 정의 훅** (`src/core/hooks/`)
  - `useEMRIntegration`: EMR 통합 상태 & 동기화
  - `useExportHandlers`: 내보내기 (Excel/PDF) 로직
  - `useIntakeWizard`: 신규 환자 위자드 상태
  - `usePatientCrud`: 환자 CRUD 작업
  - `usePresetManagement`: 프리셋 로드/저장/캐싱
  - `useStepNavigation`: 스텝 네비게이션
  - `useWorkspacePersistence`: 워크스페이스 자동 저장/복구
- **새로운 유틸** (`src/core/utils/`)
  - `steps.js`: `buildSteps()` — 활성 모듈에 따른 동적 스텝 생성
- **개선 사항**
  - App.jsx 파일 크기 1500줄 → 200줄 이하로 축소
  - 로직별 관심사 분리로 코드 이해도·유지보수성 향상
  - 번들 코드 스플릿 최적화 기반 마련

**경추 모듈 계산 로직 최적화**
- 완료 판정 완화: task가 있는 직업에만 필드 완성 체크
- RISK_FACTOR_FLAGS 정규화: warning tone 4개로 한정
- 파생 플래그 중복 제거 & 고아 task 자동 정리
- 프리셋 적용 안정성 개선

### v4.1.0 (2026-04-24)
- **경추 평가 완료 판정 완화**: 경추 task가 있는 직업에 대해서만 필드 완성 여부를 체크 — 경추와 무관한 직업이 있어도 "완료"로 표시
- **경추 위험요인 의미론 수정**: `RISK_FACTOR_FLAGS`를 `warning` tone 4개(하중/운반시간/강제목자세/누적하중)로 한정 — 진단 지지 플래그(positive/info)가 "업무관련성 위험 요인" 란에 혼입되던 문제 해결
- **파생 플래그 중복 집계 제거**: `mechanical_cervical_load_dominant`를 FLAG_ORDER에서 제외하고 종합 배지로만 표시 — 위험요인 카운트 중복 방지
- **isCervicalAssessmentComplete 중복 sync 제거**: 내부에서 `syncCervicalModuleData` 이중 호출 → `computeCervicalCalc` 단일 호출로 통합
- **고아 task 정리 (경추·척추)**: 삭제된 직업을 가리키는 task를 `syncCervicalModuleData` 및 `SpineEvaluation useEffect`에서 자동 제거; jobs 배열이 임시로 비는 경우 pruning 건너뜀(`shouldPrune` 가드)
- **프리셋 적용 시 기본 task 덮어쓰기 (경추·척추)**: `sharedJobId`가 비어 있는 초기 기본 task를 `applyToModule`에서 교체 대상으로 처리 — 프리셋 적용 후 "작업 1"이 잔존하던 문제 해결
- **경추 프리셋 id 이중 생성 제거**: `applyToModule`의 불필요한 `id: createCervicalTask(...).id` 재할당 삭제

### v4.0.0 (2026-04-23)
- **경추(목) 모듈 신설**: BK2109 기반 경추 질환 부담 노출 평가 — 어깨 하중 운반(≥40kg) + 비중립·정적 목 부하(≥1.5~2시간) Gate-and-Flag 판정
- 경추 전용 `tasks[]` (sharedJobId로 직업 연결 — 척추 패턴과 동일)
- 경추 프리셋 시스템 연동 (`presetConfig` — 공통 노출 7개 필드 추출/적용)
- 상병 자동 매핑에 경추 ICD 코드(M50, M48.02) 및 키워드(경추, 목디스크, 척수병) 추가
- 통합 미리보기/EMR 소견서/엑셀에 `<경추(목)>` 섹션 자동 포함
- 종합소견에서 경추 상병은 척추와 동일하게 좌우 구분 없는 축(Axial) 상병으로 처리
- **모듈 아이콘 호환성 개선**: 윈도우 7 기본 폰트에서 깨지지 않도록 Unicode 6.0 이하 기호로 일괄 교체
  - 경추: 👤 (Bust in Silhouette) / 어깨: 🙆 (Person Gesturing OK) / 팔꿈치: 💪 (Flexed Biceps) / 요추: ⚕️ (유지)
- **프리셋 모달 안정화**: `getPresetCategory`/`getPresetDescription` null 안전 처리 — 프리셋 저장 버튼 클릭 시 빈 화면 크래시 수정
- 프리셋 저장 정책 개선: 직종명+카테고리+설명 기반 identity 저장, 모듈별 비파괴 병합

### v3.4.0 (2026-04-21)
- **손목(수관절) 모듈 신설**: 수근관 증후군(BK2113), 건초염/방아쇠수지(BK2101) 등 평가 지원
- 팔꿈치 모듈과 동일한 Gate-and-Flag 아키텍처 적용
- 엑셀 일괄입력 서식 및 EMR 단일 보고서 통합 출력 강화(101열 지원)

### v3.3.0 (2026-04-20)
- **EMR 데이터 추출 (Electron)**: `EmrHelper.cs`에 진료기록분석지(`--extract-record`) / 다학제회신(`--extract-consultation`) 추출 모드 추가. IE COM 자동화로 환자명, 생년월일, 재해일자, 진료기록, 기저질환, 수진이력, 상병 목록, 과별 회신 자동 읽기
- **EMR 일괄 추출 UI**: 선택된 환자 또는 현재 환자의 환자등록번호 기반 순차 추출 + 프로그레스 바. patientNo 교차검증 포함
- **다학제 회신 추출/입력**: `다학제 추출` 버튼으로 과별 회신 읽기 → `다학제 보내기` 버튼으로 EMR 종합소견 2,3번 칸에 입력
- **환자등록번호 (`patientNo`)**: 기본정보 입력, 대시보드 테이블, 일괄 Import에 등록번호 컬럼 추가
- **EMR 연동 데이터 섹션**: 기본정보 사이드패널에 진료기록/기저질환(고혈압·당뇨)/수진이력 입력 섹션 추가 (섹션 3)
- **다학제 회신 섹션**: 정형외과/신경외과/재활의학과/기타 4과 회신 입력 (섹션 4). AutoResizeTextarea 적용
- **EMR 소견서 확장**: 개인적 요인에 고혈압/당뇨/수진이력 포함, 진료기록 필드(`txtMrecMedPovCont`) 직접입력 지원, 다학제 회신 요약을 종합소견 엑셀에 포함
- **팔꿈치 프리셋 지원**: 공통 노출 10개 필드 추출/적용, `_pendingPreset` 대기 메커니즘
- **모듈 jobExtras 자동 생성**: 무릎/어깨 직업 추가 시 자동 생성, 척추 미귀속 태스크 폴백
- **프리셋 내보내기/가져오기 개선**: 커스텀 프리셋만 정제 내보내기, category/description 보존
- **일괄 Import 필드 그룹 세분화**: 직업/무릎/어깨/척추/팔꿈치 공통/팔꿈치 BK별 6개 그룹으로 분리
- **EmrHelper 공통 래퍼**: `runHelper()` 함수로 EMR 헬퍼 실행 경로/타임아웃/에러 처리 통합

### v3.2.1 (2026-04-16)
- **커스텀 프리셋 생성/저장**: `PresetManageModal` — 현재 입력된 신체부담 데이터를 프리셋으로 저장. 모듈별 선택, 데이터 미리보기, 커스텀 프리셋 삭제 지원
- **프리셋 저장소 신설**: `presetRepository.js` — builtin(`job-presets.json`) + custom(localStorage/Electron FS) 이중 저장소, 병합 로드, JSON 내보내기/가져오기
- **전 모듈 presetConfig 지원**: 무릎(8개 필드), 어깨(6개 노출량), 척추(작업 배열 교체) — 각 모듈이 `extractFromModule`/`applyToModule` 계약으로 프리셋 시스템 연동
- **프리셋 검색 개선**: 모듈 배지 표시, 커스텀 프리셋 태그, 검색 결과 10개 확장
- **중복 저장 방지**: id + jobName 이중 매칭

### v3.2.0 (2026-04-16)
- **팔꿈치(주관절) 모듈 신설**: `src/modules/elbow/` — BK2101/2103/2105/2106 4유형 분기, Gate-and-Flag 판정, 공통 시간적 선후관계(모듈 전체 1회 입력), 직업 × 상병 2차원 `jobEvaluations[]` 구조
- **자동 BK 매핑**: ICD(M77.0, M77.1, T75.2) + 상병명 키워드(상과염/테니스·골프엘보/주관증후군/점액낭염/진동성 팔꿈치 관절병증). 수동 선택(`bkSelectionMode: auto | manual`) 지원
- **`work_pattern` 수식자**: `continuous` 시 daily_share 임계값 상향(1.5h/20% vs 3h/40%), rest_unfavorable이 `moderate` 휴식에서도 활성화
- **팔꿈치 결과**: ElbowResultPanel — 공통 시간적 선후관계 flag + 직업/상병별 Summary Card(BK 라벨, flag pill, narrative, 종합평가 문장)
- **팔꿈치 내보내기**: EMR 소견서 단일 시트 B5~B9 7행 구조(`excelSingle`) + html2pdf 기반 PDF
- **통합 미리보기**: `genElbowBurdenSection` 추가(`< 팔꿈치(주관절) >` 섹션). 척추 섹션은 helper 함수로 리팩터링되어 DWS2/법원/MDDM tiered 해석 문장 자동 생성
- **일괄입력용 서식 확장**: 팔꿈치 시간적 선후관계 4열 + BK 엔트리 27열(BK유형/선택방식/문제작업명/핵심동작/공통노출/세부지표 16열 + BK 분기 11열) 추가 → **총 75열**
- **복귀 고려사항 공유**: knee/shoulder/elbow 3개 모듈이 `returnConsiderations`를 공유하도록 fallback 확장
- **척추 압박력 기준 변경**: 남 2,700N / 여 2,000N → 남녀 공통 1,900N. 작업 압박력 ≥4,000N이면 일일 용량 임계치 미만이어도 평생 누적 포함
- **척추 일일 노출 중증도 표시**: 미리보기/엑셀에 일일 노출량 뒤 고도/중등도상/중등도하/경도 4단계 표시
- **척추 종합소견 드롭다운**: 수직분포원리(확인/미확인) + 동반성 척추증(확인/미확인)
- **어깨 누적 신체부담 판정**: 미리보기/엑셀/PDF에 BK2117 설명문 + 3단 해석(초과→충분, 복합노출→충분, 미달→불충분)
- **대시보드 개선**: 모듈 사용 카드 2×2 그리드(모듈별 개별 색상), 평균 처리일수 단위 인라인, 척추→허리 라벨 변경

### v3.1.0 (2026-04-04)
- **EMR 직접입력 개선**: C# EmrHelper를 reflection 기반 COM 접근으로 전면 재작성 — `dynamic` 키워드 제거, `[STAThread]` 추가, IHTMLDocument2 단일 시도로 lResult 소모 문제 해결, `--diagnose` 모드 추가
- **보안 하드닝**: Gemini API 키를 URL 쿼리에서 `x-goog-api-key` 헤더로 전환, CORS 오리진 허용 목록 적용(`*` 제거), IPC 경로 순회 방어(`sanitizeId`), `netRequest()` HTTP 상태코드 검사 추가
- **상태/UX 안정화**: Electron 메뉴 리스너 cleanup 추가, `handleStartIntake` stale closure 수정(useRef 패턴), 모듈 스텝 인덱스 동적 계산(하드코딩 `3` 제거), 단일 환자 삭제 시 확인 대화상자
- **저장 안정성**: 저장 snapshot ID를 `Date.now()` → `crypto.randomUUID()`로 변경, localStorage `QuotaExceededError` 처리(`safeSetItem` 래퍼)
- **빌드 정리**: EmrHelper 단일 빌드로 통합(x86/x64 이중 빌드 제거)

### v3.0.0 (2026-03-30)
- **어깨(견관절) 모듈 신설**: BK2117 독일 직업병 기준 누적 노출 평가 — 5개 노출 유형(오버헤드, 반복동작 중간/고도, 중량물, 진동) 직력 전체 누적 계산
- **중량물 입력 방식**: 횟수(회/일) + 시간(초/회) 분리 입력 → 내부 시간(시간/일) 자동 환산
- **어깨 종합소견**: Ellman Class(Grade 1/2/3/Full) 입력 + 상병별 좌/우 업무관련성 평가
- **종합소견 / 미리보기**: 어깨·척추 신체부담 섹션 추가 (기존에 무릎 섹션만 있던 문제 수정)
- **상병 자동 매핑**: 어깨 ICD 코드(M75 등) + 견관절/회전근개 등 키워드 추가
- **일괄입력용 서식**: 어깨 노출 6열 추가 → 44열
- **대시보드 개선**: 요약 카드 숫자 색상 구분 (총 환자/완료/진행 중/모듈), 모듈명 간소화

### v2.5.0 (2026-03-28)
- **대시보드 신설**: 현재 환자 목록 기반 통계(요약 카드, 월별 차트, 최근 활동 테이블) — 환자 이름 클릭 시 편집 화면으로 즉시 이동
- **등록일/평가일 분리**: `createdAt`(등록) / `updatedAt`(마지막 수정) / `evaluationDate`(평가 완료) 명확히 구분
- **목록 초기화**: 대시보드 및 메인 헤더에서 현재 환자 목록 전체 초기화
- **일괄 입력 등록일 컬럼 지원**: `등록일`/`접수일` 열 인식 (37열)
- **Electron 파일 기반 저장소**: 환자별 개별 JSON 파일(`{userData}/wr-eval-data/`) → localStorage 5-10MB 제한 극복, 수천 명 이상 관리 가능. 웹은 기존 localStorage 유지
- **앱 타이틀 변경**: "근골격계 질환 업무관련성 평가 및 소견서 작성 도우미"
- **홍길동 자동 입력 제거**: 첫 실행 시 예시 환자 자동 생성 삭제 (테스트 데이터 버튼은 유지)

### v2.4.1 (2026-03-26)
- **Electron IPC 복구**: preload.js의 `require('../package.json')` asar 경로 버그 수정 → 모든 IPC 기능 정상화
- **구버전 데이터 임포트**: LevelDB 파싱 + 마이그레이션 UI, 구버전 통합용 xlsx 내보내기 추가
- **다크모드 전면 개선**: 테두리 대비 강화, 시맨틱 색상 변수 도입, 하드코딩 색상 제거
- **KLG 등급 UI 컴팩트화**: 상병명 헤더 우측 인라인 드롭다운으로 축소
- **EMR 종합소견(b8) 개선**: 무릎 신체부담 데이터 + 참고문헌 삽입

상세 PRD는 [docs/PRD.md](docs/PRD.md)를 참고하세요.
