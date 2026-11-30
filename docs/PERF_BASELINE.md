# 성능 기준선 (P0-13)

트랙 P(압축·캐시 헤더·지연 로딩 등, `docs/REFACTORING_ROADMAP.md` "트랙 P")의 효과를 비교하는 기준 수치다.
**트랙 P 항목은 이 문서의 같은 도구·같은 조건으로 전/후를 다시 재서 그 차이를 PR에 적는다** — 기준선 없이 효과를 주장하지 않는다.

- 측정일: 2026-11-07
- 측정 커밋: `c48cb42` (main `4ca369f` + 측정 도구·계측 커밋). 앱 동작은 main과 같다(계측은 환경변수로만 켜짐).
- 측정 스택: 이 커밋으로 만든 시험용 오프라인 패키지(`export-offline-package.ps1 -Version 7.1.6-perf`)를
  `scripts/verify-stack.ps1 up -StatsEngineTiming`으로 띄운 8443 스택(Docker Caddy). 기동 시 패키지 매니페스트의
  이미지 ID 대조 통과, 앱 이미지 `Config.Env`의 `WR_GIT_COMMIT`이 측정 커밋과 같음을 확인, 컨테이너 안
  `STATS_ENGINE_TIMING=1` 확인.
- 측정 PC: 개발용 노트북 1대(모바일 8코어 16스레드 CPU, 메모리 16 GB, Windows 11, Docker Desktop/WSL2).
  브라우저는 Playwright 1.61 번들 Chromium(헤드리스). 서버와 브라우저가 **같은 PC**라 네트워크 지연은 거의 0이다 —
  병원 LAN에서는 전송량 차이가 더 크게 체감된다.
- 반복: 각 항목 3~5회(표에 적음) 중앙값. 괄호 안은 반복 간 최소~최대.

## 1. 전송량·첫 화면 로딩

### 1-a. 웹 빌드 청크 크기 (`node scripts/perf/bundle-size.mjs`)

`npm run build:web` 결과(`dist/web`). "초기"는 `index.html`이 직접 참조하는 파일(첫 화면에 반드시 받음), "나중"은 동적 import.

| 파일 | 구분 | 원본 KiB | gzip KiB | brotli KiB |
| --- | --- | --- | --- | --- |
| `assets/index-*.js` (앱 본체) | 초기 | 1152.9 | 310.9 | 203.7 |
| `assets/xlsx-*.js` | 초기 | 480.7 | 156.6 | 130.4 |
| `assets/vendor-*.js` (react·react-dom) | 초기 | 137.7 | 44.2 | 38.7 |
| `assets/index-*.css` | 초기 | 121.8 | 20.7 | 17.5 |
| `index.html` | 초기 | 3.4 | 1.7 | 1.3 |
| `assets/exportService-*.js` | 나중 | 106.9 | 33.8 | 29.6 |
| `assets/createTestPatients-*.js` | 나중 | 24.7 | 6.7 | 5.6 |

| 구분 | 파일 수 | 원본 KiB | gzip KiB | brotli KiB |
| --- | --- | --- | --- | --- |
| 초기 로드 | 5 | **1896.4** | 534.1 | 391.5 |
| 나중 로드 | 2 | 131.6 | 40.5 | 35.3 |
| 그 밖의 정적 파일(자세 이미지·xlsx 양식 등) | 22 | 1962.9 | — | — |

관찰: 초기 JS가 1.77 MB(원본)이고, 그중 `xlsx`(481 KiB)는 엑셀 내보내기·일괄 입력에서만 쓰는데 첫 화면에 함께 실린다(manualChunks로 분리만 돼 있고 지연 로딩은 아님).

### 1-b. 실제 배포 경로 첫 화면 (`node scripts/perf/page-load.mjs --runs 5`)

`https://wr.hospital.local:8443/` (인트라넷 모드 첫 화면 = 로그인 전 화면). CDP `encodedDataLength`(헤더 포함, 실제 전송 바이트).

| 방문 | 요청 수 | 전송 KiB | 304 | 캐시에서 | DOMContentLoaded ms | load ms |
| --- | --- | --- | --- | --- | --- | --- |
| cold(새 브라우저 컨텍스트, 첫 방문) | 10 | **1904** | 0 | 0 | 103 | 103 (95~149) |
| warm(같은 컨텍스트 재방문) | 10 | 0.9 | **6** | 0 | 24 | 24 (23~27) |

304는 실제 네트워크 상태(CDP `responseReceivedExtraInfo.statusCode`)로 센다 — 재검증된 응답은 `responseReceived`에 캐시와 병합한 200으로 나오기 때문이다.

관찰:
- **압축이 전혀 없다**: cold 전송량(1904 KiB)이 초기 로드 원본 합(1896 KiB)과 같다 — Express·Caddy 어느 쪽도 gzip/brotli를 하지 않는다. gzip이면 약 534 KiB, brotli면 약 392 KiB(1-a).
- **해시 파일도 매번 재검증한다**: 정적 자산 응답이 `Cache-Control: public, max-age=0`이라 재방문 때 `index.html`·해시가 붙은 JS·CSS 4개·`job-presets.json`이 모두 조건부 요청(304)으로 다시 확인된다(나머지 4건은 `no-store`인 `/api` 호출). 내용이 바뀌지 않는 `assets/*-<hash>.*`는 장기 캐시(immutable)로 왕복 자체를 없앨 수 있다.
- cold 첫 회가 수 초로 튀는 경우는 Chromium 첫 기동·TLS 첫 연결이 섞인 값이다(중앙값에는 영향 없음).
- Lighthouse 점수는 도구 세션에서 GUI DevTools를 쓸 수 없어 이 수치로 대신한다.

## 2. API 응답 시간 (`node scripts/perf/api-latency.mjs --iterations 30`)

시험 조직에 환자 300명(`seed:stats-test-patients --count 300`)을 넣고 Caddy 경유(HTTPS)로 30회 반복. 클라이언트 측 시간(요청 전송 → 본문 수신 완료).

| 단계 | 요청 | 건수 | p50 ms | p95 ms | 최대 ms |
| --- | --- | --- | --- | --- | --- |
| patients.list | `GET /api/patients?limit=50` | 30 | 11.1 | 12.6 | 28.2 |
| patients.get | `GET /api/patients/:id` | 30 | 5.3 | 6.6 | 9.2 |
| patients.patch | `PATCH /api/patients/:id` (같은 data, If-Match) | 30 | 8.8 | 13.1 | 18.5 |
| workspaces.list | `GET /api/workspaces` | 30 | 6.8 | 8.2 | 8.8 |
| workspaces.create | `POST /api/workspaces` (환자 20명) | 1 | 42.0 | — | — |
| workspaces.save | `PUT /api/workspaces/:id` (환자 20명 덮어쓰기) | 29 | 23.5 | 26.4 | 81.1 |
| stats.catalog | `GET /api/stats/catalog` | 30 | 6.3 | 9.2 | 9.5 |
| stats.preview | `POST /api/stats/preview` (기술통계, 변수 1개) | 30 | 49.4 | 53.7 | 63.4 |
| stats.analyze(cached) | `POST /api/stats/analyze` (같은 recipe, DB 캐시 적중) | 29 | 55.1 | 59.7 | 78.2 |
| stats.analyze(첫 실행) | 같은 recipe, 캐시 없음 — Python 엔진 실행 | 1 | **679** | — | — |

관찰:
- 오류 0건. 읽기 API는 모두 p95 15 ms 이하.
- 통계 `preview`·`analyze`(캐시 적중)도 약 50 ms가 든다 — 엔진을 부르지 않는 경로인데도 스냅샷·데이터셋 구성 비용이 있다(환자 300명 기준).
- 캐시 없는 첫 분석은 679 ms(1회 관측: 같은 스택의 앞선 실행). 그중 엔진 프로세스는 371 ms(아래 3절 서버 로그) — 나머지는 데이터셋 구성·결과 저장.
- 운영 수치가 필요하면 운영 서버의 호스트 Caddy access log에서 `node scripts/perf/access-log-latency.mjs --log <access.log>`로 라우트별 p50/p95를 낸다(집계만 출력, IP·쿼리 없음 — 이번 기준선에는 포함하지 않음).

## 3. 통계 엔진 기동 vs 계산 (`node scripts/perf/engine-timing.mjs --container wr-verify-app-1 --runs 5`)

G6 골든 요청 본문(`server/src/__tests__/__goldens__/stats-engine-requests.json`)을 서버와 같은 봉투로 감싸 **앱 컨테이너 안**(운영과 같은 Python·패키지 버전)에서 `analyze.py`에 넣었다. Python이 `STATS_ENGINE_TIMING=1`일 때 직접 잰 구간 + 드라이버의 spawn→종료. 단위 ms, 5회 중앙값.

| 요청(G6) | 인터프리터 기동 | import | parse | 계산 | 직렬화 | spawn→종료 |
| --- | --- | --- | --- | --- | --- | --- |
| descriptive | 16.8 | 256.2 | 17.9 | 1.8 | 0.1 | 347 (340~462) |
| descriptiveStratified | 17.1 | 251.8 | 17.9 | 4.1 | 0.1 | 341 (332~363) |
| bivariatePearson | 17.2 | 252.1 | 16.9 | 0.9 | 0.0 | 334 (327~340) |
| bivariateWelch | 17.2 | 250.5 | 17.0 | 0.6 | 0.0 | 335 (325~354) |
| regressionOls | 16.9 | 246.5 | 17.8 | 1.1 | 0.0 | 331 (328~335) |
| prediction | 17.1 | 249.6 | 20.8 | **9366.9** | 0.2 | 9710 (9683~9730) |

관찰:
- 예측을 뺀 모든 분석에서 **프로세스 시간의 약 75%가 모듈 import(numpy·scipy 등, ≈250 ms)**이고 실제 계산은 1~4 ms다. spawn→종료와 Python 구간 합의 차이(≈55 ms)는 인터프리터 종료·파이프 정리.
- 예측(교차검증)만 계산이 지배적(≈9.4초).
- 실제 API 경로에서도 같은 계측이 동작함을 확인했다 — `docker compose logs app`의 `[stats-engine] timing {...}`(첫 분석 1건: 인터프리터 20 ms·import 279 ms·계산 1 ms·총 371 ms).

## 4. 화면 렌더링 (`node scripts/perf/render-timing.mjs --counts 100,500 --runs 3`)

로컬 모드 웹 빌드(같은 커밋)를 측정 전용 정적 서버로 열고, 결정적 N명(`src/core/fixtures/generatePatients.js` — 골든 환자 29명 복제)을 자동저장으로 복원했다. 브라우저 `performance.now` 기준 ms, 3회 중앙값.

- 기동: 탐색 시작 → 앱이 자동저장 복원 확인을 묻는 순간
- 복원 렌더: 확인 → 환자 목록에 N개 카드가 모두 그려짐
- 환자 전환: 마지막 환자 카드 클릭 → 기본정보 폼에 그 환자 번호가 보임
- 대시보드: '대시보드' 클릭 → 최근 목록 표가 그려짐

| 빌드 | 환자 수 | 기동 | 복원 렌더 | 환자 전환 | 대시보드 |
| --- | --- | --- | --- | --- | --- |
| 운영 빌드 | 100 | 348 (337~528) | 108 (106~112) | 19 (17~23) | 37 (36~47) |
| 운영 빌드 | 500 | 358 (355~362) | **191** (185~200) | 38 (37~46) | 80 (77~80) |

React commit 시간 — React 프로파일링 빌드(`scripts/perf/vite.profiling.config.mjs`, react-dom → react-dom/profiling, 앱 코드 수정 없이 DevTools 훅으로 루트 `actualDuration` 수집):

| 환자 수 | 복원 commit | 환자 전환 commit | 대시보드 commit |
| --- | --- | --- | --- |
| 100 | 1회 / 21.1 ms | 2회 / 합 7.7 ms(최대 7.6) | 1회 / 11.1 ms |
| 500 | 1회 / 51.4 ms | 2회 / 합 24.9 ms(최대 24.9) | 1회 / 39.6 ms |

(프로파일링 빌드의 벽시계 시간은 운영 빌드와 거의 같았다: 500명 복원 190 ms·전환 47 ms·대시보드 78 ms.)

관찰: 환자 수에 비례해 늘어나는 구간은 복원 렌더(100→500명: 108→191 ms)와 대시보드(37→80 ms)·환자 전환(19→38 ms). 환자 전환이 환자 수에 따라 느려지는 것은 선택한 환자만 바뀌는데도 목록 전체가 다시 그려지기 때문으로 보인다(C4 대상 — 확인은 C4에서).

### P-8 전후(REFACTORING_ROADMAP Phase 2 P2-20, 2026-11-14)

로드 시 형식 마이그레이션(`migratePatient`)이 `storage.js` → `workspaceRepository` → `useWorkspacePersistence` 세 층에서 3번 돌던 것을 1번(가장 아래 `storage.js`)으로 줄였다. 같은 PC·같은 방법(`render-timing.mjs --counts 500`, 운영 빌드, 중앙값):

| 측정 | 기동 | 복원 렌더 | 환자 전환 | 대시보드 |
| --- | --- | --- | --- | --- |
| 전(main `e101a2c`, 3회) | 376.5 | 202.1 | 49.1 | 88.6 |
| 후(3회) | 375.6 | 225.8 | 52.2 | 89.1 |
| 후(5회) | 370.7 | 214.6 | 50.7 | 92.7 |

결론: **이 측정으로는 차이가 구분되지 않는다(잡음 범위)** — 같은 코드도 회차마다 복원 렌더가 185~228 ms로 흔들리고, 줄인 일(500명 × 순수 함수 2회)은 렌더·확인창 흐름에 비해 작다. 복원 commit(프로파일링 빌드)도 58.8 → 60.3·60.9 ms로 같은 범위. P-8의 효과는 시간보다 "마이그레이션 경계가 한 곳"이라는 구조에 있다(업로드 경로 회귀 방지 테스트는 `localToServerMigrator.legacyPush.test.js`). (전 측정의 프로파일링 빌드는 다시 빌드하지 않은 옛 산출물이라 표에서 뺐다.)

### P-1 압축·정적 캐시(REFACTORING_ROADMAP Phase 2 P2-21, 2026-11-14)

Caddy `encode zstd gzip`(`/api/auth/*` 제외) + 서버 정적 캐시 헤더(`/assets/*` = `public, max-age=31536000, immutable`, 그 밖과 `index.html`·SPA fallback = `no-cache`, `/api` = `no-store` 그대로). 측정: 저장소에 고정된 Caddy 2.11.7(`caddy/windows-amd64/caddy.exe`, `Caddyfile.host.template`을 localhost용으로 채움) → `createApp`(DB 없이 fakePool)로 `dist/web` 서빙, 첫 화면 문서와 그 문서가 바로 부르는 자산 5개(`index.html`·CSS·`index`·`vendor`·`xlsx` JS)의 실제 전송 바이트(`curl --write-out %{size_download}`):

| Accept-Encoding | 첫 화면 전송 | 비고 |
| --- | --- | --- |
| identity(압축 전, 이전 배포와 같음) | 1,888,695 B(1,844 KiB) | §1 기준선 1,896 KiB와 같은 수준 |
| gzip | 560,856 B(547 KiB, **−70%**) | Win7 Chrome 109·설치본 Electron 22가 받는 쪽 |
| zstd | 539,398 B(526 KiB, −71%) | 최신 브라우저 |

재방문은 해시 자산이 캐시에서 바로 쓰이고(`immutable` — 요청 없음) `index.html`만 ETag로 재검증한다. `page-load.mjs`(시험 스택 8443)는 이 PC에 패키지 스택이 없어 돌리지 않았다(내부 CA가 신뢰되지 않은 `--ignore-https-errors`로는 모듈 스크립트를 받지 못해 요청 4개만 잡혔다) — R2a 릴리스 리허설의 `verify-stack.ps1`에서 cold/warm을 다시 잰다.

### P-3 기준선 — 입력 1글자(REFACTORING_ROADMAP Phase 2 P2-31b, 2026-11-14, main `0b41937`)

C4(환자 상태 컨테이너, P2-32~39)와 P2-42(셀렉터 구독) 전후를 비교하려고 `render-timing.mjs`에 **입력 1글자**(`typeChar`) 구간을 더했다: 환자 전환 뒤 기본정보 폼의 이름 칸 끝에 1글자를 친 순간(`input` 이벤트) → 사이드바 카드 이름이 바뀐 순간. 같은 PC, 3회 중앙값(ms):

| 빌드 | 환자 수 | 기동 | 복원 렌더 | 환자 전환 | **입력 1글자** | 대시보드 |
| --- | --- | --- | --- | --- | --- | --- |
| 운영 빌드 | 100 | 414.4 | 129.8 | 31.1 | **12.6** (11.7~15.7) | 45.9 |
| 운영 빌드 | 500 | 378.2 | 217.5 | 45.2 | **38.1** (33.8~38.7) | 82.8 |
| 프로파일링 빌드 | 100 | 375.8 | 130.6 | 21.3 | 14.7 | 39.5 |
| 프로파일링 빌드 | 500 | 408.5 | 217.0 | 57.1 | 36.2 | 97.0 |

React commit(프로파일링 빌드, 횟수 / 합 ms / 최대 ms):

| 환자 수 | 복원 | 환자 전환 | **입력 1글자** | 대시보드 |
| --- | --- | --- | --- | --- |
| 100 | 1 / 26.2 / 26.2 | 2 / 8.3 / 8.3 | **1 / 7.2 / 7.2** | 1 / 13.0 / 13.0 |
| 500 | 1 / 60.0 / 60.0 | 2 / 33.9 / 33.9 | **2 / 25.3 / 25.3** | 1 / 50.9 / 50.9 |

관찰: 1글자 입력이 환자 수에 비례해 느려진다(100 → 500명: 12.6 → 38.1 ms, commit 7.2 → 25.3 ms) — 한 환자의 이름만 바뀌는데 목록 전체가 다시 그려지기 때문으로 보인다(P2-42 셀렉터의 대상). 500명에서 commit이 2회로 잡힌 것은 입력 commit 뒤 같은 구간에 다른 갱신(편집 직후 effect의 후속 갱신으로 추정, 미확인)이 한 번 더 들어온 것 — 합은 대부분 첫 commit이다(최대 = 합). **P2-32·P2-37 완료 기준: 복원·환자 전환·입력 1글자의 commit 수가 이 표보다 늘지 않을 것**(계획 A6 — 늘면 머지하지 않고 원인을 본다).

### P2-32 전후 — 환자 상태 컨테이너(REFACTORING_ROADMAP Phase 2 P2-32, 2026-11-14)

App의 `useState([])`를 `usePatientsContainer()`(useState 함수형 갱신 위의 리듀서 + 꼬리표 전이)로 바꾼 뒤 같은 방법으로 쟀다. **commit 수는 모든 구간에서 기준선과 같다**(100명: 복원 1·전환 2·입력 1·대시보드 1 / 500명: 1·2·2·1).

| 측정(500명) | 입력 1글자 운영 ms | 입력 1글자 프로파일링 ms | 입력 commit(횟수 / 합) |
| --- | --- | --- | --- |
| 기준선(P2-31b, 3회) | 38.1 (33.8~38.7) | 36.2 (34.5~40.3) | 2 / 25.3 (23.3~28.8) |
| P2-32 뒤(3회) | 35.7 (32.3~54.4) | 46.9 (34.6~56.3) | 2 / 30.6 (24.3~32.5) |
| P2-32 뒤(5회) | 38.5 (33.6~44.7) | 44.3 (39.2~46.2) | 2 / 27.9 (24.4~32.7) |
| **A/B: 같은 시각·같은 빌드에서 그 한 줄만 옛 `useState`로(5회)** | 47.6 (31.7~49.7) | 42.3 (34.1~44.5) | 2 / 28.8 (22.8~32.0) |

결론: 프로파일링 빌드의 500명 입력이 첫 측정에서 기준선보다 높게 보였지만, 같은 시각에 한 줄만 되돌린 A/B가 같은 범위라 **잡음**이다(이 PC의 회차 간 흔들림이 ±10 ms). 100명은 운영 12.6 → 8.7 ms·commit 7.2 → 7.1 ms. 컨테이너가 `useReducer`가 아니라 `useState` 함수형 갱신을 쓰는 이유(같은 eager bailout 경로)는 `usePatientsContainer.ts` 머리 주석.

### P2-37 전후 — activeId·selectedIds도 컨테이너로(REFACTORING_ROADMAP Phase 2 P2-37, 2026-11-14)

App의 `activeId`·`selectedIds` `useState`를 컨테이너 상태 한 객체로 옮기고 App의 쓰기 3곳을 전이로 바꾼 뒤(5회 중앙값). **commit 수는 모든 구간에서 기준선과 같다**(100명: 복원 1·전환 2·입력 1·대시보드 1 / 500명: 1·2·2·1).

| 빌드 | 환자 수 | 기동 | 복원 렌더 | 환자 전환 | 입력 1글자 | 대시보드 |
| --- | --- | --- | --- | --- | --- | --- |
| 운영 빌드 | 100 | 360.2 | 110.6 | 20.4 | 9.0 (8.2~13.6) | 38.4 |
| 운영 빌드 | 500 | 345.6 | 186.8 | 38.0 | 30.3 (29.7~33.6) | 75.6 |
| 프로파일링 빌드 | 100 | 345.0 | 113.4 | 19.1 | 12.8 | 36.5 |
| 프로파일링 빌드 | 500 | 344.3 | 197.9 | 47.6 | 34.6 (34.0~66.4) | 76.0 |

commit(프로파일링, 횟수 / 합): 100명 복원 1 / 21.4 · 전환 2 / 8.0 · 입력 1 / 7.5 · 대시보드 1 / 11.3 — 500명 1 / 50.9 · 2 / 26.9 · 2 / 23.9 · 1 / 39.6. 모두 기준선(P2-31b) 범위 이하. 컨테이너의 setter가 옮기기 전 개별 `useState`와 같은 렌더 횟수를 내는 것은 `usePatientsContainer.selection.test.jsx`의 대조군 테스트로 고정.

### P2-40a 전후 — 앞서 실행하는 스토어 + 함수형 갱신 큐(REFACTORING_ROADMAP Phase 2 P2-40a, 2026-11-15, main `310e6a2`)

컨테이너 안쪽을 스토어(`store.ts` — 전이를 dispatch 때 한 번 실행, React에는 `{ base, next, replay }` 항목을 함수형 갱신으로)로 바꾼 뒤(3회 중앙값). commit(프로파일링, 횟수 / 합 ms):

| 측정 | 환자 수 | 복원 | 환자 전환 | 입력 1글자 | 대시보드 |
| --- | --- | --- | --- | --- | --- |
| P2-40a 뒤 | 100 | 2 / 34.6 | 2 / 8.2 | 1 / 6.7 | 1 / 13.2 |
| P2-40a 뒤 | 500 | 2 / 94.2 | 2 / 33.2 | 2 / 35.4 | 1 / 43.9 |
| **A/B: 같은 시각·같은 main에서 컨테이너 파일만 옛 것으로** | 100 | 2 / 31.0 | 2 / 12.5 | 1 / 7.1 | 1 / 15.2 |
| **A/B: 같은 시각·같은 main에서 컨테이너 파일만 옛 것으로** | 500 | 2 / 87.1 | 2 / 29.4 | 2 / 32.8 | 1 / 39.7 |

**commit 수는 A/B와 모든 구간에서 같다.** 복원 commit이 P-3 기준선(1회)보다 1회 많은 것은 이 PR이 아니라 그 사이 main에 들어온 계정 전환 수정(#326~#335 — 자동저장 복원 경로를 바꾼 AS-4 #329로 추정, 미확인) 때문이다: 옛 컨테이너로 되돌린 A/B에서도 2회다. 이 구간(게이트 B)의 비교 기준은 이 표의 A/B 줄이다. 운영 빌드 입력 1글자(500명)는 39.6 ms(P-3 38.1)로 회차 흔들림(±10 ms) 안.

### P2-41c 전후 — usePatientSync가 스토어를 직접 읽음(REFACTORING_ROADMAP Phase 2 P2-41c, 2026-11-15)

commit(프로파일링, 3회 중앙값, 횟수 / 합 ms):

| 측정 | 환자 수 | 복원 | 환자 전환 | 입력 1글자 | 대시보드 |
| --- | --- | --- | --- | --- | --- |
| 첫 구현(재개 dispatch를 늘 마이크로태스크로) | 100 | 2 / 31.0 | **3** / 7.6 | 1 / 6.0 | 1 / 10.5 |
| 첫 구현 | 500 | 2 / 93.4 | **3** / 24.9 | 2 / 25.1 | 1 / 36.9 |
| **최종(재개할 것이 없으면 dispatch 생략)** | 100 | 2 / 28.3 | 2 / 7.3 | 1 / 5.9 | 1 / 11.2 |
| **최종** | 500 | 2 / 83.4 | 2 / 24.9 | 2 / 25.1 | 1 / 36.7 |

첫 구현에서 **환자 전환 commit이 2 → 3회**로 늘었다. 원인: 계획 B7대로 `sync/patientResumed` dispatch를 effect 밖(마이크로태스크)으로 미루자, 재개할 것이 없는(일시정지가 아닌) 평범한 전환에서도 같은 값 갱신이 effect 안의 다른 갱신과 한 배치가 되지 못하고 따로 한 번 더 렌더·커밋됐다(직전 갱신 뒤 첫 같은 값 setState는 eager bailout이 안 된다). 마이크로태스크 안에서 "활성 환자가 일시정지 상태일 때만 dispatch"로 바꾸자 commit 수가 P2-40a A/B 기준과 같아졌다. 운영 빌드 입력 1글자(500명) 33.0 ms(첫 구현 측정, 회차 흔들림 안).

### P2-42 — 입력 1글자 commit 분해와 사이드바 카드 memo(REFACTORING_ROADMAP Phase 2 P2-42, 트랙 P P-3, 2026-11-15)

**분해**(`scripts/perf/render-breakdown.mjs` — 이름이 남는 프로파일링 빌드 `vite.profiling-names.config.mjs`로, 입력 구간 commit의 fiber마다 자기 시간을 컴포넌트별로 합침, 500명 3회 중앙값): commit 합 34.1 ms 중 **`PatientSidebar`가 32.6 ms**(카드 500장이 목록 안 인라인 JSX라 이름 1글자에 전부 다시 그려짐). 나머지 컴포넌트는 각 1 ms 미만. (이 도구의 자기 시간은 DOM 노드를 건너 부모에도 겹쳐 잡혀 `WorkspaceScreen` 값이 부풀어 보인다 — 순위 판단용.)

**변경**: 카드를 `React.memo` 컴포넌트(`PatientCard`)로 빼고(출력 DOM 동일), 카드 콜백은 최신 값을 가리키는 고정 참조로, 카드마다 하던 `patients.indexOf`(목록 전체 O(n²))는 렌더당 한 번 만든 순번 Map으로. 수정 뒤 같은 분해: commit 합 2.5 ms(`PatientSidebar` 1.3 ms).

같은 시각·같은 main에서 `PatientSidebar.jsx`만 옛 것으로 되돌린 A/B(`render-timing.mjs --runs 5`, 중앙값):

| 측정 | 환자 수 | 환자 전환 ms(운영) | **입력 1글자 ms(운영)** | 환자 전환 commit | **입력 1글자 commit** |
| --- | --- | --- | --- | --- | --- |
| A/B(옛 사이드바) | 100 | 19.7 | 11.2 | 2 / 8.4 | 1 / 6.2 |
| A/B(옛 사이드바) | 500 | 42.5 | 34.9 | 2 / 27.1 | 2 / 27.9 |
| **P2-42** | 100 | 17.0 | **4.6** | 2 / 2.7 | 2 / 1.5 |
| **P2-42** | 500 | 17.8 | **8.1** | 2 / 2.2 | 1 / **2.0** |

500명 입력 commit 합 27.9 → 2.0 ms(회차 흔들림 ±10 ms를 넘어 줄어 머지 기준 충족). 복원·대시보드는 같은 범위(복원 commit 합은 카드 첫 렌더라 그대로). **commit 수**: 위 표의 입력 1글자 횟수(100명 1 → 2, 500명 2 → 1)는 render-timing의 구간이 "사이드바 반영 시각"에서 끊기기 때문에, 빨라진 쪽에서 입력 직후의 후속 commit이 구간 안·밖으로 갈린 것이다 — **입력 후 500 ms로 고정한 구간에서는 두 버전 모두 100·500명 5회 모두 정확히 2회**(`render-breakdown.mjs --window 500`, commit 합 100명 6.9 → 1.5 ms, 500명 30.2 → 2.1 ms). 복원·환자 전환·대시보드 commit 수는 기준과 같다.

### C3-C — App 분해 뒤(작업 공간 Context 1개, REFACTORING_ROADMAP Phase 2 P2-46a, 2026-11-17)

`src/App.jsx`를 컨트롤러 훅 7개 + 작업 공간 Context 1개(`WorkspaceProvider` → `ScreenRouter`·`WorkspaceScreen`·`ModalHost`)로 나눈 뒤 같은 도구로 다시 쟀다(P2-46a 브랜치 `55f3b57`, 같은 PC). 비교 기준은 위 P2-42 표, 머지 조건은 계획(`phase2-c3c-plan.md`)의 "commit 수 같음, 500명 입력 1글자 commit 합 +1.0 ms 이내(≤3.0), 환자 전환 +1.0 ms 이내".

`render-timing.mjs --counts 100,500 --runs 5`(중앙값):

| 측정 | 환자 수 | 환자 전환 ms(운영) | 입력 1글자 ms(운영) | 환자 전환 commit | 입력 1글자 commit | 복원 commit | 대시보드 commit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **C3-C** | 100 | 15.8 | 5.4 | 2 / 3.1 | 1 / 1.8 | 2 / 28.1 | 1 / 12.7 |
| **C3-C** | 500 | 18.3 | 11.9 | 2 / 2.7 | 1 / **2.8** | 2 / 69.2 | 1 / 41.1 |

`render-breakdown.mjs --window 500 --runs 3`(입력 후 500 ms 고정 구간): 500명 commit 2회 / 합 2.8 ms(P2-42 2.1), 100명 2회 / 2.1 ms(P2-42 1.5) — commit 수는 P2-42와 같다. 분해에 새로 보이는 `WorkspaceProvider` 자기 시간(500명 2.2 ms)은 Provider 값이 바뀔 때 그 아래 fiber를 훑는 몫이다(React 18.3.1 `enableLazyContextPropagation = false`; 이 도구의 자기 시간은 DOM을 건너 부모에도 겹쳐 잡혀 순위용).

판정: commit 수는 모두 기준과 같고, 500명 입력 1글자 commit 합 2.0 → 2.8 ms(+0.8), 환자 전환 2.2 → 2.7 ms(500명 +0.5)·2.7 → 3.1 ms(100명 +0.4)로 한도 안. 운영 빌드의 ms 값은 회차 흔들림(±10 ms) 범위다.

### 7.3.1 패키지 — 실제 배포 경로 첫 화면(REFACTORING_ROADMAP Phase 2 P2-47, 릴리스 리허설, 2026-11-18)

P2-21이 미뤄 둔 패키지 기반 측정. 리허설 패키지 `7.3.1`(가지 커밋 `3ea0199` — 배포 패키지와 코드가 같다)을 `verify-stack.ps1`로 띄운 검증 스택에서 쟀다. **Caddy 모드 docker**(Docker Caddy 2.11.2, 패키지의 `caddy/Caddyfile` — `encode zstd gzip`), 내부 CA는 Windows에 신뢰 등록(인증서 오류를 무시하지 않는 측정이라 warm 수치가 유효). 앱 루프백 게시는 `127.0.0.1:13001`.

`node scripts/perf/page-load.mjs --url https://wr.hospital.local:8443/ --runs 5`(중앙값, 인트라넷 모드 첫 화면 = 로그인 전 화면):

| 방문 | 요청 수 | 전송 KiB | 304 | 캐시에서 | DOMContentLoaded ms | load ms |
| --- | --- | --- | --- | --- | --- | --- |
| cold(첫 방문) | 9 | **368.2** | 0 | 0 | 110.4 | 110.4 |
| warm(재방문) | 9 | 1.3 | 2 | **3** | 23.1 | 23.4 |

- §1-b 기준선(cold 1,904 KiB·warm 304 6건) 대비: 압축으로 첫 방문 전송량이 약 1/5, 재방문 때 해시가 붙은 화면 파일 3개(`index`·`vendor` JS, CSS)는 요청 없이 캐시에서 쓰이고 재검증(304)은 2건(`index.html`과 해시 없는 정적 파일)만 남는다(나머지 4건은 `no-store`인 `/api`).
- **압축 없는 host 모드에 해당하는 값**(운영 호스트 Caddy에는 이번에 압축을 켜지 않는다 — `UPDATE_7.3.1.md` 머리말): 앱 루프백 `http://127.0.0.1:13001/`는 브라우저로 잴 수 없었다 — 앱의 CSP `upgrade-insecure-requests` 때문에 브라우저가 하위 자원을 `https://127.0.0.1:13001`로 올려 요청하다 실패한다(요청 3건만 잡힘. 운영 host 모드는 호스트 Caddy가 https로 앞에 서므로 해당 없음). 그래서 첫 화면 문서와 그 문서가 바로 부르는 자산 3개를 `curl`로 받아 전송 바이트를 쟀다:

| 경로 | `index.html` | `index` JS | `vendor` JS | CSS | 합 |
| --- | --- | --- | --- | --- | --- |
| 루프백 13001(압축 없음 = host 모드 첫 방문) | 3,360 B | 1,143,945 B | 140,985 B | 124,866 B | **1,413,156 B(1,380 KiB)** |
| 8443 gzip(Docker Caddy) | 1,704 B | 325,094 B | 47,331 B | 23,613 B | 397,742 B(388 KiB) |

  캐시 헤더는 루프백에서도 같다(`index.html` `no-cache`, `/assets/*` `public, max-age=31536000, immutable`) — host 모드도 두 번째 접속부터는 해시 화면 파일을 다시 받지 않는다. 첫 방문 원본(1,380 KiB)이 §1-b의 1,904 KiB보다 작은 것은 xlsx 지연 로딩(P2-22) 몫이다.
- 같은 날 운영 웹 빌드의 자동저장 복원(`render-timing.mjs --counts 100,500 --runs 1`): 100·500명 모두 복원·환자 전환·입력·대시보드 시나리오 정상(프로파일링 빌드 commit 수는 C3-C 표와 같다 — 복원 2·환자 전환 2·입력 1·대시보드 1).

### 7.3.3 패키지 — 글꼴이 실린 뒤의 첫 화면(REFACTORING_ROADMAP Phase 2 P2-101, 릴리스 리허설, 2026-11-30)

리허설 패키지 `7.3.3`(가지 커밋 `1cef4ce` — 배포 패키지와 코드가 같다), 7.3.1과 같은 조건(검증 스택, **Caddy 모드 docker** — Docker Caddy 2.11.2 `encode zstd gzip`, 내부 CA 신뢰 등록, 앱 루프백 `127.0.0.1:13001`). 7.3.1 대비 화면 쪽 변화: 글꼴 Pretendard·IBM Plex Mono를 번들에 실음(P2-96b — 7.3.1·7.3.2 화면은 외부 글꼴 주소를 불렀으나 CSP에 막혀 실제로는 받지 않았다), 통계·영상·관리자 콘솔·프리셋 창 지연 로딩(P2-95a·b).

`node scripts/perf/page-load.mjs --url https://wr.hospital.local:8443/ --runs 3`(중앙값, 첫 화면 = 로그인 화면):

| 방문 | 요청 수 | 전송 KiB | 304 | 캐시에서 | DOMContentLoaded ms | load ms |
| --- | --- | --- | --- | --- | --- | --- |
| cold(첫 방문) | 16 | **493.7** | 0 | 0 | 104 | 104.1 |
| warm(재방문) | 16 | 1.1 | 2 | **10** | 19.6 | 19.6 |

- 요청이 9 → 16건으로 는 것은 글꼴 파일 7개(그 화면의 글자에 필요한 Pretendard 서브셋만 받는다)다. 재방문 때 해시 화면 파일 10개(JS 2·CSS 1·글꼴 7)는 요청 없이 캐시에서, 재검증(304)은 2건뿐이다.
- **압축 없는 host 모드에 해당하는 값**(7.3.1과 같은 방법 — 첫 화면이 실제로 부른 URL 12건을 앱 루프백에서 `curl`로 받아 합산):

| 경로 | `index.html` | `index` JS | `vendor` JS | CSS | `job-presets.json` | 글꼴 7개 | 합 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 루프백 13001(압축 없음 = host 모드 첫 방문) | 569 B | 873,041 B | 140,985 B | 157,450 B | 4,539 B | 181,836 B | **1,358,420 B(1,327 KiB)** |
| 8443 gzip(Docker Caddy) | 417 B | 248,658 B | 47,331 B | 35,998 B | 953 B | (woff2 — 이미 압축) | 약 503 KiB |

  첫 화면의 `index` JS가 1,143,945 → 873,041 B로 줄어(지연 로딩) 글꼴 182 KB가 더해졌는데도 host 모드 첫 방문은 7.3.1(1,380 KiB)과 비슷하다.
- 로그인 → 작업 화면 → 통계 → 관리자 콘솔 → 프리셋 조회·저장 창까지 새 브라우저로 한 바퀴 돈 동안의 화면 파일 29건: 8443 전송 896 KiB, 루프백 원본 1,895 KiB(글꼴 420 KiB · JS 1,210 KiB · CSS 166 KiB). 다른 출처로 나가는 요청 0, 콘솔의 CSP 위반 0.

## 다시 재는 방법

```bash
npm run build:web
npx vite build --config scripts/perf/vite.profiling.config.mjs
node scripts/perf/bundle-size.mjs
node scripts/perf/render-timing.mjs --counts 100,500 --runs 3   # 기동·복원·환자 전환·입력 1글자·대시보드
npx vite build --config scripts/perf/vite.profiling-names.config.mjs
node scripts/perf/render-breakdown.mjs --count 500 --runs 3      # 입력 1글자 commit의 컴포넌트별 분해(--window 500: 고정 구간 commit 수)
```

배포 경로(1-b·2·3절)는 측정할 커밋으로 시험 패키지를 새로 만들어 띄운다(기존 버전 폴더·이미지 태그를 덮어쓰지 않게 버전 꼬리표를 붙인다):

```powershell
.\scripts\export-offline-package.ps1 -Version 7.1.6-perf -AllowMissingElectronInstaller -AllowUnsignedUpdateFeed -NoZip -ExcludeBaseImages
pwsh -File scripts/verify-stack.ps1 up -PackageDir release\wr-evaluation-unified-7.1.6-perf-intranet -LoadImages -StatsEngineTiming
docker image inspect wr-app-server:7.1.6-perf --format '{{range .Config.Env}}{{println .}}{{end}}'   # WR_GIT_COMMIT = 측정 커밋인지
```

- 1-b: `node scripts/perf/page-load.mjs --runs 5`
- 2: 시험 계정(`docker exec -i wr-verify-app-1 node dist/cli/seedAdmin.js` — stdin으로 조직·ID·비밀번호·이름, 첫 로그인 뒤 비밀번호 변경 필요)과 환자(`node dist/cli/seedStatsTestPatients.js --org <id> --count 300`)를 넣고
  `WR_PERF_LOGIN_ID`·`WR_PERF_PASSWORD` 환경변수 + `NODE_EXTRA_CA_CERTS=<시험 스택 Caddy 루트 인증서>`로 `node scripts/perf/api-latency.mjs --iterations 30`.
  **운영 서버에 돌리지 않는다**(환자 수정·워크스페이스 저장·분석 기록을 만든다).
- 3: `node scripts/perf/engine-timing.mjs --container wr-verify-app-1 --runs 5`

## 한계

- 한 PC에서 서버·브라우저를 함께 돌린 값이라 네트워크 지연이 없다. 병원 PC(Win7·Chrome 109 등)와 LAN에서는 1-b의 전송량 차이가 더 크게 나타난다.
- Lighthouse 점수·실제 페인트 시점은 재지 않았다(헤드리스 Playwright 수치로 대신). 렌더 시간은 "DOM에 그려짐"을 `requestAnimationFrame` 간격으로 확인한 값이다.
- API 응답 시간은 시험 DB(환자 300명) 기준이다. 운영 규모는 `access-log-latency.mjs`로 따로 집계한다.
- 캐시 없는 통계 분석 첫 실행은 1회만 관측했다.
