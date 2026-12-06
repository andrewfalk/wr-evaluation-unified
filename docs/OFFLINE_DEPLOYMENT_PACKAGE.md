# 오프라인 배포 패키지 명세 및 설치 가이드

인터넷이 차단된 병원 인트라넷 환경에서 `wr-evaluation-unified v5.0.1`을 설치하기 위한
자급 패키지 명세와 단계별 설치 절차입니다.

> **이 문서를 보고 있다면**: 패키지 압축 파일(`wr-evaluation-unified-5.0.1-intranet.zip`)을
> 이미 수령한 상태입니다. 이 문서 하나만 따라가면 서버 기동부터 클라이언트 PC 설정까지
> 완료할 수 있도록 작성되었습니다.

---

## 목차

1. [패키지 구조](#1-패키지-구조)
2. [포함 항목 / 제외 항목](#2-포함-항목--제외-항목)
3. [사전 준비 — 서버 PC](#3-사전-준비--서버-pc)
4. [설치 절차 — Windows 서버 (권장)](#4-설치-절차--windows-서버-권장)
5. [설치 절차 — Linux 서버](#5-설치-절차--linux-서버)
6. [서비스 초기화 (공통)](#6-서비스-초기화-공통)
7. [클라이언트 PC 설정 — Electron 앱 설치](#7-클라이언트-pc-설정--electron-앱-설치)
8. [클라이언트 PC 설정 — 인증서 신뢰 등록](#8-클라이언트-pc-설정--인증서-신뢰-등록)
9. [백업 설정](#9-백업-설정)
10. [패키지 무결성 검증 상세](#10-패키지-무결성-검증-상세)
11. [release-manifest.json 명세](#11-release-manifestjson-명세)
12. [Standalone 데이터 마이그레이션](#12-standalone-데이터-마이그레이션)
13. [트러블슈팅](#13-트러블슈팅)
14. [영상 분석 활성화 및 WSL2 메모리 (선택, 6.0-9)](#14-영상-분석-활성화-및-wsl2-메모리-선택-609)
15. [환자 단위 편집 락 활성화 (선택)](#15-환자-단위-편집-락-활성화-선택)
16. [통계분석 워크벤치 — Python 통계 엔진 (선택, v7.0.0)](#16-통계분석-워크벤치--python-통계-엔진-선택-v700)

---

## 1. 패키지 구조

```
wr-evaluation-unified-5.0.1-intranet/    ← 이 디렉터리가 compose 실행 루트
│
│  ── compose 파일 ──────────────────────────────────────────────────────────
├── docker-compose.yml                   # 기본 compose 정의
├── docker-compose.prod.yml              # 프로덕션 오버레이 (앱은 127.0.0.1 루프백에만 게시, HTTPS)
├── .env.production.example              # 환경변수 템플릿 (비밀값 없음)
│
│  ── compose가 참조하는 설정 파일 ───────────────────────────────────────────
├── caddy/
│   └── Caddyfile                        # HTTPS 리버스 프록시 설정
│
│  ── Windows 호스트 Caddy 서비스용 (Docker Caddy 대신 쓸 때 — 설치·전환·롤백 절차는 PRODUCTION_RELEASE_PLAN.md 9절) ──
├── caddy-host/
│   ├── caddy.exe                        # Caddy 공식 Windows 바이너리 (서명 없음, SHA-512는 release-manifest.json의 caddyHost.exeSha512)
│   ├── LICENSE                          # Caddy 라이선스 (Apache-2.0)
│   ├── install-caddy-host.ps1           # 서비스 시범 설치(-Install)·8443 전환(-Cutover)·되돌리기(-Rollback)·앱 포트 반영(-Reconfigure)·상태·제거 (관리자 PowerShell)
│   └── Caddyfile.host.template          # 설치 스크립트가 도메인·포트·경로를 채워 서비스 설정을 만든다
│
├── scripts/
│   ├── backup.sh                        # 백업 실행 스크립트
│   ├── restore.sh                       # DB 복구 스크립트
│   ├── audit-partition.sh               # 감사 로그 파티셔닝
│   ├── backup-crontab                   # 백업 cron 스케줄
│   ├── partition-crontab                # 파티션 cron 스케줄
│   ├── import-images.ps1                # Windows: Docker 이미지 로드
│   ├── import-images.sh                 # Linux: Docker 이미지 로드
│   ├── install-prod.ps1                 # Windows: 설치 자동화 스크립트
│   ├── backup-caddy-ca.ps1              # Windows: Caddy 내부 CA 키 백업 (PRODUCTION_RELEASE_PLAN.md 7-1). 호스트 Caddy 서비스의 사본은 -SourceDir (관리자)
│   ├── check-app-publish.ps1            # Windows: 앱 루프백 게시 사전 점검 (설치·업데이트 전, 읽기 전용)
│   ├── export-backup-snapshot.ps1       # Windows: 백업 반출 스냅샷 (BACKUP_EXPORT_OPS.md)
│   └── register-backup-export-task.ps1  # Windows: 반출 작업 스케줄러 등록 (고정 폴더 등록 권장, BACKUP_EXPORT_OPS.md 3-5)
│
│  ── Docker 이미지 ──────────────────────────────────────────────────────────
├── images/
│   └── wr-images.tar                    # app + backup-monitor + backup 이미지
│                                        # (postgres:16-alpine, caddy:2-alpine 포함 여부는
│                                        #  release-manifest.json의 baseImages 확인)
│
│  ── 문서 ───────────────────────────────────────────────────────────────────
├── docs/
│   ├── OFFLINE_DEPLOYMENT_PACKAGE.md    # 이 문서
│   ├── UPDATE_<버전>.md                 # 기존 서버 업데이트 절차 (예: UPDATE_7.0.0.md — 마이그레이션·WR_VERSION·롤백)
│   ├── INTRANET_DEPLOYMENT.md           # 인증서/HTTPS 상세
│   ├── BACKUP_RESTORE.md                # 백업·복구 상세
│   ├── OPERATIONS_RUNBOOK.md            # 운영 런북
│   ├── PRODUCTION_RELEASE_PLAN.md       # 릴리즈 절차서
│   ├── BACKUP_EXPORT_OPS.md             # 백업 반출(Windows 스크립트 2종) 운영
│   └── AUDIT_LOG_ACTIONS.md             # 감사 기록 동작·표시의 뜻
│
│  ── Electron 클라이언트 설치 파일 ─────────────────────────────────────────
├── electron/
│   ├── 직업성 질환 통합 평가 프로그램 Setup <버전>.exe   # 신규 PC 설치용
│   ├── ….exe.blockmap, latest.yml (또는 canary.yml), latest.yml.sig   # 자동 업데이트 4종(.sig = yml의 서명, 7.1.4~)
│   └── update-policy.example.json                         # 관리자 스위치 템플릿 (자동 배치 안 됨)
│
│  ── Electron 자동 업데이트 서빙 디렉터리 ──────────────────────────────────
├── updates/                             # compose의 ./updates → 컨테이너 /app/updates (읽기 전용)
│   └── 설치본 + .blockmap + latest.yml + latest.yml.sig  # electron/의 4종과 동일 파일. update-policy.json은 없음(업데이터 휴면)
│
├── SHA256SUMS                           # 전체 파일 SHA256 해시 (무결성 검증용)
└── release-manifest.json                # 버전, git commit, 이미지 목록, 빌드 시각
```

---

## 2. 포함 항목 / 제외 항목

### 포함

| 항목 | 이유 |
|---|---|
| `images/wr-images.tar` | air-gapped 환경에서 docker pull 불가 |
| `docker-compose.yml`, `docker-compose.prod.yml` | 서비스 정의 |
| `caddy/Caddyfile` | HTTPS 설정 |
| `caddy-host/caddy.exe`, `LICENSE` | Caddy를 Windows 호스트 서비스로 실행할 때 쓰는 바이너리(접속자 실제 IP 보존). 빌드 PC가 저장소의 고정 SHA-512로 검증해 넣는다(`scripts/fetch-caddy.ps1`) |
| `.env.production.example` | 운영자가 채울 비밀값 템플릿 |
| `scripts/*.sh`, `scripts/*.ps1` | 운영 자동화 |
| `docs/*.md` | 설치·운영 지침 |
| `electron/*.exe` | 클라이언트 앱 설치 파일 |
| `updates/` (설치본·`.blockmap`·`*.yml`·`*.yml.sig`) | Electron 자동 업데이트 서빙용 — `electron/`과 같은 4종, `update-policy.json`은 제외. yml만 따로 복사하면 `.sig`가 없어 셸이 업데이트를 거부 |
| `SHA256SUMS`, `release-manifest.json` | 무결성 검증 |

### 절대 포함 금지

| 항목 | 이유 |
|---|---|
| `.env.production` (실제 비밀값) | ACCESS_TOKEN_SECRET 등 민감 정보 |
| DB dump / volume 스냅샷 | 환자 개인건강정보(PHI) |
| GPG 개인키 (`*-private.asc`) | 복구 키 — USB 등 오프라인 매체 별도 보관 |
| `node_modules/`, `dist/` | 불필요한 크기 증가 |
| `.git/` | 내부 개발 정보 |

---

## 3. 사전 준비 — 서버 PC

### 3-1. 필수 소프트웨어

| 소프트웨어 | 최소 버전 | 확인 방법 |
|---|---|---|
| Docker Engine | 24.0 이상 | `docker --version` |
| Docker Compose | v2.17 이상 | `docker compose version` |
| PowerShell | 5.1 이상 (Windows) | `$PSVersionTable.PSVersion` |

> Docker Desktop(Windows)을 설치하면 Docker Engine + Compose가 함께 설치됩니다.

> **PowerShell 버전**: Windows 10 / 11 / Server 2019 이상에는 PowerShell 5.1이 기본 내장되어 있습니다. 별도 설치가 필요 없습니다.

### 3-2. PowerShell 스크립트 실행 정책 설정 (Windows 10/11 필수)

Windows는 기본적으로 `.ps1` 스크립트 실행을 차단합니다.
설치 스크립트(`install-prod.ps1`, `import-images.ps1`)를 실행하기 전에 **반드시** 아래 명령을 먼저 실행해야 합니다.

**PowerShell을 관리자 권한으로 열고:**

```powershell
# 현재 실행 정책 확인
Get-ExecutionPolicy

# Restricted (기본값) 이면 아래 명령으로 변경
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
# 확인 메시지가 나오면 Y 입력
```

변경 후 확인:

```powershell
Get-ExecutionPolicy -Scope CurrentUser
# RemoteSigned 가 출력되면 정상
```

> **실행 정책이란?** 악성 스크립트로부터 시스템을 보호하기 위한 Windows 보안 설정입니다.
> `RemoteSigned`는 로컬 스크립트는 허용하고 인터넷에서 내려받은 스크립트는 서명 요구합니다.
> 설치 완료 후 원래 값(`Restricted`)으로 되돌리려면:
> ```powershell
> Set-ExecutionPolicy -Scope CurrentUser Restricted
> ```

> **"이 시스템에서 스크립트를 실행할 수 없습니다"** 오류가 발생하면 위 절차를 먼저 수행한 것인지 확인하세요.

### 3-2. 네트워크 설정

병원 내 **모든 클라이언트 PC**에서 서버 도메인이 해석되어야 합니다.

**방법 A — 병원 DNS 서버에 A 레코드 추가 (권장)**

```
wr.hospital.local  →  서버 IP (예: 192.168.1.100)
```

**방법 B — 각 클라이언트 PC의 hosts 파일 편집 (소규모 환경)**

Windows: 메모장을 **관리자 권한**으로 열고 아래 파일 편집:
```
C:\Windows\System32\drivers\etc\hosts
```
맨 아래에 추가:
```
192.168.1.100   wr.hospital.local
```

### 3-3. 방화벽

서버에서 다음 포트 인바운드 허용 (클라이언트 망 → 서버):

| 포트 | 프로토콜 | 용도 |
|---|---|---|
| 80 | TCP | HTTP (HTTPS 리다이렉트용) |
| 443 | TCP | HTTPS (Electron 앱 + 브라우저) |

서버 PC에서 PowerShell을 관리자 권한으로 실행 (시작 메뉴 → PowerShell 우클릭 → "관리자 권한으로 실행")
아래 두 줄 실행:

netsh advfirewall firewall add rule name="WR-HTTP" dir=in action=allow protocol=TCP localport=80
netsh advfirewall firewall add rule name="WR-HTTPS" dir=in action=allow protocol=TCP localport=443
완료되면 확인 메시지가 뜹니다. 이후 클라이언트 PC에서 브라우저로 http://서버IP 접속해서 연결되는지 테스트해보면 됩니다.

서버 PC에서 ipconfig 실행하면 됩니다.

IPv4 주소: 192.168.x.x  ← 이게 서버 IP
단, 서버 IP가 DHCP로 자동 할당되면 재부팅 시 바뀔 수 있으니 고정 IP(Static IP)로 설정해두는 게 좋습니다. 안 그러면 클라이언트 PC들이 접속 못하게 됩니다.

고정 IP 설정은 네트워크 설정 → 어댑터 속성 → IPv4 → 수동 입력으로 하면 됩니다.

> 앱 서버 포트(3001)는 외부에 노출되지 않습니다. Caddy가 443→3001 프록시 역할을 합니다.

---

## 4. 설치 절차 — Windows 서버 (권장)

### 4-1. 패키지 압축 해제

```powershell
# 패키지를 C:\wr\ 아래에 설치하는 예시
Expand-Archive wr-evaluation-unified-5.0.1-intranet.zip -DestinationPath C:\wr\

# 패키지 루트로 이동 (이후 모든 명령은 이 디렉터리에서 실행)
Set-Location C:\wr\wr-evaluation-unified-5.0.1-intranet
```

### 4-2. 무결성 검증

이 단계는 **설치 전에 반드시 수행**합니다. 아래 빠른 검증을 통과해야 다음 단계로 진행할 수 있습니다.
자세한 판정 기준과 `release-manifest.json` 확인 방법은 [10절](#10-패키지-무결성-검증-상세)을 참고하세요.

```powershell
# SHA256SUMS의 각 파일을 실제 해시와 비교
# sha256sum 형식: "<해시(64자)><공백 2개><파일명>" — Substring 고정 위치로 파싱해야
# 파일명에 공백/한글/특수문자가 있어도 안전합니다.
$errors = 0
Get-Content SHA256SUMS -Encoding UTF8 | ForEach-Object {
    if ([string]::IsNullOrWhiteSpace($_)) { return }
    $expectedHash = $_.Substring(0, 64).ToLower()
    $filePath     = $_.Substring(66).Trim() -replace '/', '\'

    if (-not (Test-Path -LiteralPath $filePath)) {
        Write-Warning "MISSING: $filePath"
        $errors++
        return
    }
    $actual = (Get-FileHash -LiteralPath $filePath -Algorithm SHA256).Hash.ToLower()
    if ($actual -ne $expectedHash) {
        Write-Warning "MISMATCH: $filePath"
        $errors++
    }
}
if ($errors -eq 0) { Write-Host "모든 파일 검증 PASS" -ForegroundColor Green }
else               { Write-Host "$errors 개 파일 검증 실패 — 패키지를 재수령하세요." -ForegroundColor Red }
```

> **주의**: `Get-Content`만 사용해서 `-split '\s+'`로 파싱하면 Electron 인스톨러처럼 **공백/한글이 포함된 파일명**이 잘못 분리되어 검증이 실패합니다.
> 반드시 위 예시처럼 `Substring(0,64)` + `Substring(66)`로 **고정 위치 파싱**하고, `Test-Path` / `Get-FileHash`에 `-LiteralPath`를 사용해야 합니다.

### 4-3. 환경변수 파일 작성

```powershell
# 템플릿 복사
Copy-Item .env.production.example .env.production
```

메모장으로 `.env.production`을 열어 아래 값을 **반드시** 모두 채웁니다:

```
notepad .env.production
```

| 변수 | 설명 | 생성 방법 |
|---|---|---|
| `ACCESS_TOKEN_SECRET` | JWT 서명 키 (32바이트 hex) | 아래 명령 참조 |
| ~~`REFRESH_TOKEN_SECRET`~~ | 7.2.0부터 쓰지 않음(남아 있어도 무시됨) | – |
| `POSTGRES_PASSWORD` | DB 부트스트랩 슈퍼유저 비밀번호 (32바이트 hex 권장) | 아래 명령 참조 |
| `OWNER_DB_PASSWORD` | 7.3.0~ 테이블 소유 계정 `wr_owner` (영숫자·`_`·`-`만) | `openssl rand -hex 32` |
| `APP_DB_PASSWORD` | 7.3.0~ 앱 런타임 계정 `wr_app` (영숫자·`_`·`-`만) | `openssl rand -hex 32` |
| `AUDIT_DB_PASSWORD` | 감사 로그 읽기 전용 계정 비밀번호 | 직접 설정 |
| `WR_DOMAIN` | 서버 도메인 (예: `wr.hospital.local`) | 직접 설정 |
| `CORS_ORIGINS` | 허용 origin (예: `https://wr.hospital.local`) | 직접 설정 |
| `BACKUP_GPG_RECIPIENT` | GPG 공개키 fingerprint | 9절 참조 |
| `WR_VERSION` | 이미지 태그 | `5.0.1` 고정 |

**랜덤 시크릿 생성 (PowerShell):**

```powershell
# ACCESS_TOKEN_SECRET
-join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Max 256) })

# POSTGRES_PASSWORD
-join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Max 256) })
```

> 세 값을 **모두 다르게** 설정하세요. 같은 값을 사용하면 보안이 취약해집니다.

### 4-4. Docker 이미지 로드

```powershell
.\scripts\import-images.ps1
```

완료 후 이미지가 로드되었는지 확인:

```powershell
docker images | Select-String "wr-"
# wr-app-server        5.0.1   ...
# wr-backup-monitor    5.0.1   ...
# wr-backup            5.0.1   ...
```

### 4-5. 자동 설치 스크립트 실행

```powershell
.\scripts\install-prod.ps1
```

스크립트가 자동으로 다음을 수행합니다:
1. Docker 데몬 및 Compose 버전 확인
2. `.env.production` 유효성 검사 (빈 값, changeme 플레이스홀더 감지)
3. Compose config 검증
4. 기존 volume 상태 확인
5. `docker compose up -d` 실행

> **실행 전 확인**: PowerShell 실행 정책이 `RemoteSigned`이어야 합니다. 아직 설정하지 않았다면 3-2절을 먼저 수행하세요.

### 4-6. 서비스 상태 확인

```powershell
docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production -p wr-prod ps
```

모든 서비스가 `healthy` 또는 `running` 상태인지 확인합니다:

```
NAME                        STATUS
wr-prod-app-1               healthy
wr-prod-caddy-1             healthy
wr-prod-postgres-1          healthy
wr-prod-backup-monitor-1    running
```

> Caddy가 처음 기동될 때 내부 CA를 생성하고 인증서를 발급합니다. 약 10~30초 소요됩니다.
> 이 시간 동안 `https://wr.hospital.local` 접속이 안 될 수 있습니다 — 잠시 기다리세요.

---

## 5. 설치 절차 — Linux 서버

### 5-1. 패키지 전송 및 압축 해제

```bash
# 패키지를 서버로 전송 (USB에서 복사하거나 scp 사용)
scp wr-evaluation-unified-5.0.1-intranet.zip admin@192.168.1.100:/opt/wr/

# 서버 접속
ssh admin@192.168.1.100

# 압축 해제
cd /opt/wr
unzip wr-evaluation-unified-5.0.1-intranet.zip

# 패키지 루트로 이동 (이후 모든 명령은 이 디렉터리에서 실행)
cd wr-evaluation-unified-5.0.1-intranet
```

### 5-2. 무결성 검증

이 단계는 **설치 전에 반드시 수행**합니다. 자세한 판정 기준과 `release-manifest.json`
확인 방법은 [10절](#10-패키지-무결성-검증-상세)을 참고하세요.

```bash
sha256sum -c SHA256SUMS
# 모든 파일이 OK로 표시되어야 합니다.
# FAILED가 있으면 패키지를 재수령하세요.
```

### 5-3. 환경변수 파일 작성

```bash
cp .env.production.example .env.production
chmod 600 .env.production  # 소유자만 읽기/쓰기
nano .env.production        # 또는 vi .env.production
```

| 변수 | 설명 | 생성 방법 |
|---|---|---|
| `ACCESS_TOKEN_SECRET` | JWT 서명 키 | `openssl rand -hex 32` |
| ~~`REFRESH_TOKEN_SECRET`~~ | 7.2.0부터 쓰지 않음(남아 있어도 무시됨) | – |
| `POSTGRES_PASSWORD` | DB 부트스트랩 슈퍼유저 비밀번호 | `openssl rand -hex 32` |
| `OWNER_DB_PASSWORD` | 7.3.0~ 테이블 소유 계정 `wr_owner` | `openssl rand -hex 32` |
| `APP_DB_PASSWORD` | 7.3.0~ 앱 런타임 계정 `wr_app` | `openssl rand -hex 32` |
| `AUDIT_DB_PASSWORD` | 감사 로그 읽기 전용 계정 비밀번호 | 직접 설정 |
| `WR_DOMAIN` | 서버 도메인 (예: `wr.hospital.local`) | 직접 설정 |
| `CORS_ORIGINS` | 허용 origin (예: `https://wr.hospital.local`) | 직접 설정 |
| `BACKUP_GPG_RECIPIENT` | GPG 공개키 fingerprint | 9절 참조 |
| `WR_VERSION` | 이미지 태그 | `5.0.1` 고정 |

```bash
# 랜덤 시크릿 생성 예시
openssl rand -hex 32   # ACCESS_TOKEN_SECRET용
openssl rand -hex 32   # POSTGRES_PASSWORD용 (다시 실행)
```

### 5-4. Docker 이미지 로드

```bash
bash scripts/import-images.sh

# 확인
docker images | grep wr-
# wr-app-server        5.0.1   ...
# wr-backup-monitor    5.0.1   ...
# wr-backup            5.0.1   ...
```

### 5-5. 서비스 기동

```bash
docker compose \
  -f docker-compose.yml \
  -f docker-compose.prod.yml \
  --env-file .env.production \
  -p wr-prod \
  up -d
```

### 5-6. 서비스 상태 확인

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --env-file .env.production -p wr-prod ps
```

모든 서비스가 `healthy` 또는 `running` 상태인지 확인합니다.

---

## 6. 서비스 초기화 (공통)

서비스가 기동된 후 아래 초기화 작업을 **최초 1회** 수행합니다.
이후 업그레이드 시에는 불필요합니다.

> 이하 명령에서 `$compose`는 다음 문자열의 축약입니다:
> ```
> docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production -p wr-prod
> ```

### 6-1. DB 역할 준비 확인 (7.3.0~)

7.3.0부터는 **수동 단계가 없습니다**. `up` 때 1회성 `migrate` 서비스가 DB 계정 3종(`wr_owner`·`wr_app`·`wr_audit_reader`)을
만들거나 비밀번호를 `.env.production` 값으로 맞추고, 마이그레이션·권한 부여·검증을 마친 뒤 종료합니다. 확인만 합니다:

```powershell
$compose = 'docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production -p wr-prod'
Invoke-Expression "$compose ps -a"            # migrate: Exited (0)  (실행 중이 아닌 게 정상)
Invoke-Expression "$compose logs migrate"     # 마지막 줄: [db-setup] Done — … role separation verified.
```

migrate가 0이 아닌 코드로 끝나면 `up`이 실패하고 앱이 뜨지 않습니다 — `logs migrate`의 오류(비밀번호 형식, 다른 서버가
DB를 쓰는 중이라 잠금 시간 초과, 손으로 만든 스키마·함수 같은 검증 위반)를 고친 뒤 `up -d`를 다시 실행합니다.

> 7.2.0 이하 패키지(migrate 서비스 없음)는 예전처럼 `ALTER ROLE wr_audit_reader PASSWORD '<AUDIT_DB_PASSWORD 값>'`을
> `exec postgres psql -U wr_user -d wr_evaluation`으로 실행합니다.

### 6-2. 관리자 계정 초기 생성

```bash
# 비밀번호 정책: 최소 10자, 영문+숫자+특수문자 포함
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --env-file .env.production -p wr-prod \
  exec -it app node dist/cli/seedAdmin.js
```

7.2.0부터 관리자 계정이 이미 있는 DB에서는 이 명령이 묻기 전에 거부합니다(최초 1회용). 추가 계정은 관리자 콘솔에서 만들고, 꼭 필요할 때만 `--force`를 붙입니다.

화면의 안내에 따라 입력합니다:
- 병원/기관명
- 로그인 ID (예: `wradmin`)
- 비밀번호 (최초 로그인 후 변경 필요)
- 표시 이름 (예: `시스템 관리자`)

> **비밀번호 예시**: `Admin@2026!!` (10자 이상, 영문+숫자+특수문자)

생성 완료 후 즉시 `https://wr.hospital.local`에 접속하여 비밀번호를 변경합니다.

### 6-3. 관리자 계정 첫 로그인 확인

브라우저에서:
1. `https://wr.hospital.local` 접속
2. 생성한 ID/비밀번호로 로그인
3. 비밀번호 변경 화면이 표시되면 새 비밀번호 설정
4. 관리자 콘솔 → 사용자 관리에서 의료진 계정 생성

### 6-4. 일반 사용자(의료진) 계정 생성

관리자 콘솔 → 사용자 관리 → 사용자 추가:
- 역할: `doctor` / `nurse` / `staff` 중 선택
- 로그인 ID, 비밀번호, 이름 입력

---

## 7. 클라이언트 PC 설정 — Electron 앱 설치

Electron 앱을 사용하는 **모든 클라이언트 PC**에서 아래 절차를 수행합니다.

### 7-1. 설치 파일 복사

패키지의 `electron/` 디렉터리에서 설치 파일을 클라이언트 PC로 복사합니다:
```
직업성 질환 통합 평가 프로그램 Setup 5.0.1.exe
```

USB, 공유 폴더 등 사용 가능한 방법으로 복사하세요.

### 7-2. 설치

1. `직업성 질환 통합 평가 프로그램 Setup 5.0.1.exe` 더블클릭
2. "Windows가 PC를 보호했습니다" 창이 뜨면 → **추가 정보** 클릭 → **실행** 클릭
3. 설치 완료

### 7-3. 앱 최초 실행 및 서버 연결 설정

1. 앱 실행
2. 로그인 화면에서 **서버 주소 설정** 또는 **설정** 메뉴 진입
3. 서버 URL 입력: `https://wr.hospital.local`
4. 연결 확인

> 서버 인증서가 신뢰되지 않으면 연결이 거부됩니다. **반드시 8절 인증서 설치를 먼저 완료**하세요.

### 7-4. Device 등록

Electron 앱은 처음 로그인 시 자동으로 **device 등록 요청**을 서버에 전송합니다.
관리자가 콘솔에서 승인하기 전까지는 앱 사용은 가능하지만 EMR 연동 기능은 비활성화됩니다.

**관리자 승인 절차:**
1. `https://wr.hospital.local` → 관리자 콘솔 로그인
2. **기기 관리** 탭 → 대기 중인 기기 목록 확인
3. 해당 기기 **승인** 클릭

승인 후 약 5분 이내에 Electron 앱이 자동으로 활성 상태를 인식합니다.
(앱을 재시작하면 즉시 반영됩니다.)

### 7-5. 기존 standalone 데이터 마이그레이션 준비

기존 병원 PC에 `v4.2.1` standalone Electron 앱으로 누적한 환자 데이터와 custom preset이 있다면,
서버 연결과 로그인까지 완료한 뒤 [12절](#12-standalone-데이터-마이그레이션)의 절차로 서버에 이전합니다.

> 마이그레이션은 클라이언트 PC의 로컬 디스크에서 데이터를 읽어 서버로 업로드합니다.
> 따라서 **기존 standalone 데이터를 보유한 PC에서 직접 실행**해야 합니다.

---

## 8. 클라이언트 PC 설정 — 인증서 신뢰 등록

이 서버는 Caddy가 자동 생성한 **내부 CA 인증서**를 사용합니다.
브라우저와 Electron 앱이 이 인증서를 신뢰하도록 각 클라이언트 PC에 CA 인증서를 설치해야 합니다.

> **왜 필요한가?** Let's Encrypt 등 공인 CA는 인터넷 접속이 필요합니다. 인트라넷 환경에서는
> 서버가 직접 내부 CA 역할을 하므로, 클라이언트에게 "이 CA를 신뢰하라"고 한 번 알려줘야 합니다.

### 8-1. 서버에서 CA 인증서 추출

**서버에서 실행** (Windows):
```powershell
docker exec wr-prod-caddy-1 cat /data/caddy/pki/authorities/local/root.crt > caddy-root.crt
```

**서버에서 실행** (Linux):
```bash
docker exec wr-prod-caddy-1 cat /data/caddy/pki/authorities/local/root.crt > caddy-root.crt
```

생성된 `caddy-root.crt` 파일을 USB 등으로 모든 클라이언트 PC에 배포합니다.

> **CA 키 백업**: 이 CA의 비밀 키가 든 `caddy_data` 볼륨은 일일 백업 대상이 아닙니다. 최초 배포 직후 `.\scripts\backup-caddy-ca.ps1`로 반드시 백업하세요(PRODUCTION_RELEASE_PLAN.md 7-1). 잃으면 새 CA가 생겨 모든 클라이언트 PC에 루트 인증서를 다시 설치해야 합니다.

### 8-2. 클라이언트 PC에 CA 인증서 설치

클라이언트 PC(Windows)에서 다음 중 한 가지 방법으로 설치합니다.

**방법 A — GUI (비기술 사용자 권장)**

1. `caddy-root.crt` 파일을 더블클릭
2. **인증서 설치** 클릭
3. 저장소 위치: **로컬 컴퓨터** 선택 → **다음**
   - "로컬 컴퓨터"가 보이지 않으면 관리자 권한으로 다시 시도
4. **모든 인증서를 다음 저장소에 저장** 선택 → **찾아보기**
5. **신뢰할 수 있는 루트 인증 기관** 선택 → **확인** → **다음** → **마침**
6. 보안 경고 창 → **예** 클릭

**방법 B — PowerShell (관리자 권한 필요)**

```powershell
# PowerShell을 관리자 권한으로 실행 후:
Import-Certificate -FilePath ".\caddy-root.crt" -CertStoreLocation Cert:\LocalMachine\Root
```

**방법 C — certutil (비관리자 계정, 현재 사용자에만 적용)**

```cmd
certutil -addstore -user Root caddy-root.crt
```

### 8-3. 설치 확인

```powershell
Get-ChildItem Cert:\LocalMachine\Root | Where-Object { $_.Subject -like "*Caddy*" -or $_.Issuer -like "*local*" }
```

출력에 Caddy 관련 인증서가 표시되면 성공입니다.

이후 Chrome, Edge, Electron 앱에서 `https://wr.hospital.local` 접속 시 **인증서 경고 없이** 접속됩니다.

> **Firefox 사용 시**: Firefox는 Windows 신뢰 저장소를 사용하지 않습니다.
> Firefox 설정 → 개인 정보 및 보안 → 인증서 보기 → 가져오기에서 `caddy-root.crt`를 별도로 설치하세요.

---

## 9. 백업 설정

백업은 **GPG 공개키로 암호화**되어 저장됩니다. 사전에 복구 전용 GPG 키페어를 준비해야 합니다.

> **복구 전용 키**: passphrase 없이 생성된 전용 키페어를 사용합니다.
> 기존 개인키에 passphrase가 있으면 비대화형 자동 복구가 불가능합니다.

### 9-1. 복구 전용 GPG 키페어 생성 (개발 PC 또는 별도 PC에서 1회)

패키지를 생성한 PC에 GPG가 설치되어 있어야 합니다. (Gpg4win 설치 권장)

```powershell
# 키 생성 파라미터 파일 작성
$keyParams = "%echo Generating WR restore-only key`r`nKey-Type: RSA`r`nKey-Length: 4096`r`nSubkey-Type: RSA`r`nSubkey-Length: 4096`r`nName-Real: WR Restore Key`r`nName-Comment: restore-only no-passphrase`r`nName-Email: wr-restore@hospital.local`r`nExpire-Date: 2y`r`n%no-protection`r`n%commit`r`n%echo Done`r`n"
[System.IO.File]::WriteAllText("$env:TEMP\wr-keygen.txt", $keyParams, [System.Text.Encoding]::ASCII)

# 키 생성
gpg --batch --gen-key "$env:TEMP\wr-keygen.txt"

# fingerprint 확인 (BACKUP_GPG_RECIPIENT에 사용)
gpg --fingerprint wr-restore@hospital.local
```

```powershell
# 공개키 export (서버에 등록할 파일)
gpg --armor --export wr-restore@hospital.local > wr-backup-restore-public.asc

# 개인키 export (USB에 보관, 절대 서버에 저장 금지)
gpg --armor --export-secret-keys wr-restore@hospital.local > wr-backup-restore-private.asc
```

> **개인키(`wr-backup-restore-private.asc`) 보관 원칙**
> - 암호화된 USB 드라이브에 저장
> - 서버나 네트워크 공유 폴더에 절대 저장 금지
> - 분실 시 기존 백업 복구 불가 → 사본을 안전한 장소에 2개 이상 보관

### 9-2. .env.production에 fingerprint 설정

`gpg --fingerprint` 출력에서 fingerprint를 복사하여 `.env.production`에 입력합니다:

```
BACKUP_GPG_RECIPIENT=XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
```

fingerprint는 공백 없이 40자리 hex입니다. (예: `44173BF9F4620B7C8A52497557B64C0AE415FC28`)

### 9-3. 서버에 GPG 공개키 등록

**Windows:**
```powershell
Get-Content wr-backup-restore-public.asc | docker run --rm -i `
  -v wr-prod_backup_gnupg:/root/.gnupg alpine `
  sh -c "apk add --no-cache gnupg -q && gpg --batch --import"
```

**Linux:**
```bash
cat wr-backup-restore-public.asc | docker run --rm -i \
  -v wr-prod_backup_gnupg:/root/.gnupg alpine \
  sh -c "apk add --no-cache gnupg -q && gpg --batch --import"
```

### 9-4. 백업 서비스 활성화

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --env-file .env.production -p wr-prod \
  --profile backup up -d
```

### 9-5. 백업 수동 실행 (동작 확인)

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --env-file .env.production -p wr-prod \
  --profile backup run --rm backup sh /scripts/backup.sh
```

출력에 `Status: success`가 표시되면 백업이 정상 동작합니다.

자동 백업은 **매일 새벽 2시(한국 시간)** 에 실행됩니다 — 백업 컨테이너만 `TZ=KST-9`를 쓴다(7.3.2부터, 그 전에는 컨테이너 시계 UTC 기준이라 한국 시간 11:00). 백업 파일 이름과 월·연 보존 태그도 한국 시간 기준입니다. 호스트에서 백업을 내보내는 예약 작업(`register-backup-export-task.ps1`)은 02:00 뒤로 잡습니다.

---

## 10. 패키지 무결성 검증 상세

이 절은 **검증 기준 상세**입니다. 실제 설치 순서에서는 Windows는 [4-2절](#4-2-무결성-검증),
Linux는 [5-2절](#5-2-무결성-검증)에서 먼저 수행합니다. 즉, 10절이 뒤에 있어도
무결성 검증은 설치 전에 끝나야 합니다.

검증에 실패하면 설치를 계속하지 말고 패키지를 다시 생성하거나 재수령하세요. 손상된 Docker 이미지나
변조된 설치 파일로 서버를 기동하면 복구가 더 어려워집니다.

### 10-1. Windows PowerShell 검증

패키지 루트(`SHA256SUMS`가 있는 디렉터리)에서 실행합니다.

```powershell
# sha256sum 형식: "<해시(64자)><공백 2개><파일명>"
# -split '\s+' 로 자르면 파일명에 공백/한글이 있을 때 잘못 분리되므로
# Substring으로 고정 위치 파싱합니다.
$errors = 0
Get-Content SHA256SUMS -Encoding UTF8 | Where-Object { $_.Trim() -and -not $_.Trim().StartsWith('#') } | ForEach-Object {
    if ($_.Length -lt 66) {
        Write-Warning "INVALID LINE: $_"
        $errors++
        return
    }

    $expectedHash = $_.Substring(0, 64).ToLower()
    $filePath     = $_.Substring(66).Trim() -replace '/', '\'

    if (-not (Test-Path -LiteralPath $filePath)) {
        Write-Warning "MISSING: $filePath"
        $errors++
        return
    }

    $actualHash = (Get-FileHash -LiteralPath $filePath -Algorithm SHA256).Hash.ToLower()
    if ($actualHash -ne $expectedHash) {
        Write-Warning "MISMATCH: $filePath"
        Write-Warning "  expected: $expectedHash"
        Write-Warning "  actual:   $actualHash"
        $errors++
    }
}

if ($errors -eq 0) {
    Write-Host "모든 파일 검증 PASS" -ForegroundColor Green
} else {
    Write-Host "$errors 개 파일 검증 실패 — 패키지를 재수령하세요." -ForegroundColor Red
    exit 1
}
```

> **공백/한글 파일명 처리**: Electron 인스톨러(`직업성 질환 통합 평가 프로그램 Setup X.Y.Z.exe`)처럼
> 파일명에 공백·한글이 들어가면 `-split '\s+'`가 첫 공백에서 잘려 경로가 깨집니다.
> sha256sum의 출력 형식은 **해시 64자 + 공백 2개 + 파일명**으로 고정이므로 위 예시처럼
> `Substring(0,64)` / `Substring(66)`로 파싱하고, `Test-Path` · `Get-FileHash` 모두
> `-LiteralPath`를 사용해야 와일드카드 오인 없이 동작합니다.
> `Get-Content`에 `-Encoding UTF8`도 필수입니다 — 한글 경로를 정확히 읽으려면.

### 10-2. Linux 검증

패키지 루트에서 실행합니다.

```bash
sha256sum -c SHA256SUMS
```

모든 파일이 `OK`로 표시되어야 합니다. `FAILED`, `No such file`, `WARNING`이 하나라도 나오면
설치를 중단하고 패키지를 다시 받습니다.

### 10-3. manifest 확인

`SHA256SUMS` 검증은 파일 손상 여부를 확인하고, `release-manifest.json`은 패키지가
기대한 릴리즈인지 확인합니다.

**Windows:**
```powershell
$manifest = Get-Content release-manifest.json | ConvertFrom-Json
$manifest | Select-Object version, gitCommit, gitBranch, buildTime
$manifest.images | Select-Object name, tag, imageId
$manifest.electronInstaller
```

**Linux:**
```bash
cat release-manifest.json
```

확인 기준:

- `version`: `5.0.1`
- `images[].tag`: 모두 `5.0.1`
- `electronInstaller.included`: `true`
- `electronInstaller.fileName`: 실제 `electron/` 디렉터리의 설치 파일명과 일치
- `electronInstaller.updateFeedSigned`: `true`(서명된 패키지), `electronInstaller.signatureFile`: `latest.yml.sig`(또는 `canary.yml.sig`). `false`면 그 패키지의 셸은 업데이트를 모두 거부한다(INTRANET_DEPLOYMENT.md 7-6)
- `gitCommit`: 릴리즈 기록 또는 전달받은 commit SHA와 일치
- `buildTime`: 패키지 생성 시각과 크게 어긋나지 않음

### 10-4. 실패 시 조치

| 증상 | 의미 | 조치 |
|---|---|---|
| `MISSING` / `No such file` | 패키지 파일 누락 | 압축 해제 위치와 파일 복사 누락 여부 확인, 계속 실패하면 재수령 |
| `MISMATCH` / `FAILED` | 파일 손상 또는 다른 버전 파일 혼입 | 설치 중단, 패키지 재생성 또는 재수령 |
| `release-manifest.json`의 버전 불일치 | 의도한 릴리즈가 아님 | 설치 중단, 올바른 패키지 확인 |
| `electronInstaller.included`가 `false` | 클라이언트 설치 파일 누락 | Electron 설치 파일 포함 패키지로 재생성 |

---

## 11. release-manifest.json 명세

```json
{
  "version": "5.0.1",
  "gitCommit": "abc1234...",
  "gitBranch": "main",
  "buildTime": "2026-05-16T00:00:00Z",
  "builderHost": "build-server-01",
  "images": [
    { "name": "wr-app-server",     "tag": "5.0.1", "imageId": "sha256:..." },
    { "name": "wr-backup-monitor", "tag": "5.0.1", "imageId": "sha256:..." },
    { "name": "wr-backup",         "tag": "5.0.1", "imageId": "sha256:..." }
  ],
  "baseImages": ["postgres:16-alpine", "caddy:2-alpine"],
  "electronInstaller": {
    "included": true,
    "fileName": "직업성 질환 통합 평가 프로그램 Setup 5.0.1.exe"
  },
  "checksum": "SHA256SUMS"
}
```

| 필드 | 설명 |
|---|---|
| `version` | 패키지 버전 (semver) |
| `gitCommit` | 빌드 기준 commit SHA |
| `buildTime` | ISO 8601 빌드 시각 (UTC) |
| `images[].imageId` | `sha256:...` 전체 image ID |
| `electronInstaller.included` | Electron 설치 파일 포함 여부 |
| `caddyHost` | 호스트 Caddy 바이너리: `included`, `version`, `file`(`caddy-host/caddy.exe`), `exeSha512`(보안 솔루션 허용 목록에 쓰는 값), `zipSha512`·`zipName`(Caddy 공식 `checksums.txt`와 같은 값). `-ExcludeCaddyHost`로 만든 패키지는 `included: false` |

---

## 12. Standalone 데이터 마이그레이션

기존 `v4.2.1` standalone Electron 앱에 저장된 환자 데이터와 custom preset을
인트라넷 서버로 옮기는 절차입니다.

### 12-1. 실행 조건

- 서버 설치, 관리자 초기화, 의료진 계정 생성이 완료되어 있어야 합니다.
- 클라이언트 PC에 `5.0.1` intranet Electron 앱이 설치되어 있어야 합니다.
- 서버 인증서 신뢰 등록이 완료되어야 합니다.
- 기존 standalone 데이터를 가진 **같은 Windows 사용자 계정**으로 앱을 실행해야 합니다.

마이그레이션이 읽는 주요 로컬 파일(설치본의 데이터 폴더는 제품 이름이 아니라 `%APPDATA%\wr-evaluation-unified`다 — 7.1.4부터 같다):

```text
%APPDATA%\wr-evaluation-unified\wr-eval-data\patients\
%APPDATA%\wr-evaluation-unified\wr-eval-data\index.json
%APPDATA%\wr-evaluation-unified\wr-eval-data\autosave.json
%APPDATA%\wr-evaluation-unified\wr-eval-data\custom-presets.json
```

### 12-2. 실행 절차

1. 기존 standalone 데이터를 가진 병원 PC에서 `5.0.1` intranet Electron 앱 실행
2. 서버 URL 확인: `https://wr.hospital.local`
3. 마이그레이션 대상 의료진 계정으로 로그인
4. **설정** → **데이터 마이그레이션** 섹션으로 이동
5. **이 PC의 로컬 환자 데이터를 서버로 이전** 클릭
6. native 확인 창에서 계속 진행
7. 완료 화면에서 환자 결과와 프리셋 결과를 모두 확인

마이그레이션은 한 번의 실행으로 다음을 함께 처리합니다:

- 로컬 환자 데이터
- 로컬 custom preset (`custom-presets.json`)

### 12-3. 결과 확인

마이그레이션 결과 모달에서 다음 항목을 확인합니다.

| 항목 | 의미 |
|---|---|
| 환자 — 서버 등록 완료 | 서버에 신규 등록된 환자 수 |
| 환자 — 이미 등록됨 | 기존에 서버에 동기화된 환자 수 |
| 환자 — 실패 | 업로드 실패 환자 수 |
| 프리셋 — 서버 등록 완료 | 서버에 신규 등록된 custom preset 수 |
| 프리셋 — 이미 등록됨 | 같은 직업명/분류/설명으로 이미 존재하여 건너뛴 preset 수 |
| 프리셋 — 실패 | 업로드 실패 preset 수 |

환자 실패는 모달에서 재시도할 수 있습니다. 프리셋 실패는 설정의 프리셋 가져오기/내보내기 또는
마이그레이션 재실행으로 확인합니다.

### 12-4. 담당의 배정 확인

기존 standalone 데이터의 `doctorName`이 서버의 의사 계정 이름과 정확히 일치하지 않으면,
환자가 서버에는 등록되지만 현재 로그인 사용자의 **내 담당** 목록에는 보이지 않을 수 있습니다.

이 경우:

1. 환자 목록에서 **전체** 범위로 전환하여 환자가 보이는지 확인
2. 관리자 콘솔에서 미배정 환자 또는 다른 담당 환자를 올바른 의료진에게 배정
3. 클라이언트 앱에서 다시 동기화하거나 앱을 재시작

`5.0.1` 클라이언트는 서버 전체에 환자가 존재하면 `내 담당` 목록이 비어 있어도 빈 랜딩 화면으로
되돌아가지 않도록 처리되어 있습니다.

### 12-5. 재실행 정책

마이그레이션은 여러 번 실행해도 중복 생성을 최대한 피하도록 설계되어 있습니다.

- 환자: 로컬 ID 기반 `Idempotency-Key`로 중복 POST 방지
- 프리셋: 직업명/분류/설명 identity와 서버 멱등 처리로 중복 방지

그래도 운영 전 검증에서는 같은 PC에서 한 번 실행한 뒤 결과를 확인하고, 문제가 있을 때만 재실행하세요.

---

## 13. 트러블슈팅

### 서버 시작 후 `https://wr.hospital.local` 접속 불가

**증상**: 브라우저에서 "연결할 수 없음" 또는 timeout

1. 서비스 상태 확인:
   ```powershell
   docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production -p wr-prod ps
   ```
   모든 서비스가 `healthy`인지 확인. 아직 `starting`이면 30초 기다린 후 재확인.

2. Caddy 로그 확인:
   ```powershell
   docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production -p wr-prod logs caddy --tail=50
   ```

3. DNS/hosts 설정 확인:
   ```powershell
   nslookup wr.hospital.local
   # 또는
   ping wr.hospital.local
   ```
   서버 IP가 출력되어야 합니다.

---

### 브라우저에서 "인증서 오류" 또는 "연결이 비공개로 설정되어 있지 않음"

**원인**: Caddy 내부 CA 인증서가 클라이언트 PC에 설치되지 않음

**해결**: 8절 절차에 따라 `caddy-root.crt`를 설치합니다.

설치 후에도 오류가 지속되면:
- 브라우저를 **완전히 종료** 후 재실행
- Chrome: `chrome://restart` 주소로 이동하여 재시작

---

### Electron 앱에서 서버 연결 실패

1. 브라우저에서 `https://wr.hospital.local` 접속이 되는지 먼저 확인
2. 인증서가 설치되어 있는지 확인 (8절)
3. 앱 설정에서 서버 URL이 `https://wr.hospital.local`인지 확인 (`http://`가 아닌 `https://`)

---

### `docker compose up` 실패 — `.env.production` 관련 오류

```
invalid interpolation format
```

**원인**: 환경변수 값에 `$` 문자가 포함된 경우 Docker Compose가 변수 치환으로 해석

**해결**: 비밀번호에 `$` 문자를 사용하지 않거나, `$$`로 이스케이프합니다.

---

### `docker load` 실패 — 이미지 파일 손상

```
invalid argument "images/wr-images.tar": no such file or directory
```

1. `images/` 디렉터리에 `wr-images.tar`가 존재하는지 확인
2. SHA256SUMS로 파일 무결성 검증 (10절)
3. 파일이 손상된 경우 패키지를 재수령하여 처음부터 다시 설치

---

### 감사 로그 조회 오류 (관리자 콘솔)

**원인**: `wr_audit_reader` DB 계정 비밀번호가 `.env.production`의 `AUDIT_DB_PASSWORD`와 불일치

**해결**: 7.3.0~ — `docker compose … up -d`를 다시 실행합니다(migrate 서비스가 비밀번호를 맞춥니다). 7.2.0 이하 — 6-1절 끝의 `ALTER ROLE` 명령.

---

### 백업 상태 "FAILED (gpg_encrypt_failed)"

**원인**: GPG 공개키가 등록되지 않았거나 fingerprint가 불일치

1. fingerprint 확인:
   ```powershell
   docker run --rm -v wr-prod_backup_gnupg:/root/.gnupg alpine sh -c "apk add gnupg -q && gpg --list-keys"
   ```
2. `.env.production`의 `BACKUP_GPG_RECIPIENT` 값과 일치하는지 확인
3. 불일치 시 9-2, 9-3절 재수행

---

### "이 시스템에서 스크립트를 실행할 수 없습니다" (PowerShell)

**원인**: Windows 기본 실행 정책(`Restricted`)이 `.ps1` 실행을 차단

**해결**: 3-2절의 실행 정책 변경 명령을 먼저 수행합니다.

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

확인 메시지에서 **Y** 를 입력한 후 다시 스크립트를 실행하세요.

---

### 80/443 포트가 이미 점유 중이거나 네트워크에서 차단되는 경우

병원 환경에 따라 다음과 같은 상황이 발생할 수 있습니다.

| 증상 | 원인 |
|---|---|
| 80 포트가 IIS 등 다른 서비스에 의해 점유됨 | 기존 업무 시스템이 80을 사용 중 |
| 443 포트가 네트워크 ACL에 의해 차단됨 | 병원 GPO/방화벽 정책 |
| 비표준 포트(8443 등)는 통과 가능 | 위 두 제약의 조합 |

**대응**: Caddy를 8443으로 옮겨 운영합니다.

1. `docker-compose.yml`의 caddy ports를 변경:
   ```yaml
       ports:
         - "8443:443"
   ```
   (80도 점유 중이면 `8080:80` 매핑 추가)

2. `.env.production`의 CORS_ORIGINS에 포트 명시:
   ```
   CORS_ORIGINS=https://wr.hospital.local:8443
   ```

3. 방화벽 인바운드 8443 허용:
   ```powershell
   New-NetFirewallRule -DisplayName "WR Hospital HTTPS (8443)" `
     -Direction Inbound -Protocol TCP -LocalPort 8443 -Action Allow
   ```

4. 서버 PC 네트워크 프로파일이 **Public**이면 **Private**으로 전환 (외부에서 Docker 가상 어댑터를 통과한 패킷이 차단되는 사례 있음):
   ```powershell
   Set-NetConnectionProfile -InterfaceAlias "이더넷 2" -NetworkCategory Private
   ```

5. 클라이언트는 `https://wr.hospital.local:8443`로 접속.

6. Electron 인트라넷 빌드는 `DEFAULT_INTRANET_URL`이 `:8443` 포함된 빌드를 사용 (v5.0.1+).

---

### Chrome에서 `ERR_PROXY_CONNECTION_FAILED` (병원 PAC 프록시 강제)

**원인**: 병원 자동 프록시 구성(PAC)이 인트라넷 도메인까지 외부 프록시로 보냄. TCP 연결은 가능하지만 브라우저만 차단.

**해결**:

- **권장 (영구)**: 병원 IT 부서에 PAC 파일에 인트라넷 도메인을 DIRECT 처리하도록 추가 요청:
  ```javascript
  if (shExpMatch(host, "wr.hospital.local")) return "DIRECT";
  ```
- **우회 (검증/Electron)**: Electron 인트라넷 빌드는 `session.setProxy`로 인트라넷 호스트만 자체 우회하도록 구현됨(v5.0.1+). 따라서 PAC가 수정 불가한 환경에서도 Electron 클라이언트는 정상 동작.
- **임시 (단일 브라우저)**: Chrome 단일 인스턴스를 프록시 없이 실행:
  ```cmd
  "C:\Program Files\Google\Chrome\Application\chrome.exe" --no-proxy-server --user-data-dir=C:\temp\chrome-test
  ```

---

### 도움이 필요한 경우

이 문서로 해결되지 않는 문제는 아래 문서를 추가로 참고하세요:

- `docs/INTRANET_DEPLOYMENT.md` — HTTPS/인증서 상세
- `docs/BACKUP_RESTORE.md` — 백업·복구 상세
- `docs/OPERATIONS_RUNBOOK.md` — 운영 중 발생하는 일반적인 문제
- `docs/PRODUCTION_RELEASE_PLAN.md` — 릴리즈 및 업그레이드 절차
- `docs/BACKUP_EXPORT_OPS.md` — 백업 반출 스크립트(`export-backup-snapshot.ps1`·`register-backup-export-task.ps1`) 운영
- `docs/AUDIT_LOG_ACTIONS.md` — 감사 기록 동작과 표시의 뜻
- `docs/UPDATE_<버전>.md` — 이미 운영 중인 서버를 새 버전으로 올리는 절차(v7.0.0: `UPDATE_7.0.0.md`)

---

## 14. 영상 분석 활성화 및 WSL2 메모리 (선택, 6.0-9)

작업 영상 인간공학 분석은 **`app` 이미지에 Python 추론(onnxruntime CPU)과 포즈 모델이 동봉**되어
별도 컨테이너가 없습니다. GPU 없이 CPU로 동작하며 동시 1건씩 순차 처리합니다.

> **활성화 정책 (시범 운영)**: 이 배포는 영상 분석을 **참고용 시범 기능으로 활성화**합니다
> (`.env.production`에 `VIDEO_ANALYSIS_ENABLED=true`). 정확도 검증(6.0-B2)은 진행 중이며, 그 전까지:
> - 분석값은 **참고용** — UI 상단에 "시범 운영" 배너가 상시 표시되고, confidence 자동-차단 임계값은
>   비활성입니다. 값은 **절대 자동 반영되지 않고** 전문의가 직접 확인·확정합니다.
> - 의사가 적용 시 남긴 **수정 사유 메모**는 provenance(`appliedInputs[].editReason`)에 누적되어
>   6.0-B2 검증·개선의 신호로 쓰입니다.
> - 검증 통과 후 임계값을 배선하면(별도 PR) 시범 배너가 사라지고 적극 자동제안으로 전환됩니다.
>
> 기능을 완전히 끄려면 `VIDEO_ANALYSIS_ENABLED=false`(또는 미설정) — 그러면 전 라우트 404·워커
> 미기동·UI 스텝 숨김으로 **완전히 잠깁니다**.

### 14-1. 이미지 크기

추론 런타임(onnxruntime/opencv) + 포즈 가중치가 포함되어 `wr-app-server` 이미지가 수백 MB
커집니다(대략 +0.4~0.5GB). `images/wr-images.tar`와 패키지 zip 용량이 그만큼 늘어납니다.

### 14-1a. 손목·손 분석(wholebody) on-demand 모델 (6.0-10)

손목/손가락 분석을 쓰는 공정(분석 프로필 **"손목·손"**)만 wholebody 포즈(`rtmw-dw-l-m`, 133점→저장 59)를
추론에 씁니다. 나머지 공정은 기존 body17 그대로입니다.

- **이미지 +약 114MB**: `pose-wholebody` 가중치가 추가로 baking됩니다(`fetch-pose-weights.ps1`이
  detector·pose-body·pose-wholebody 셋 다 받아 manifest에 sha 확정). detector(yolox_tiny)는 body와 공용.
- **무거운 비용은 손목 클립에만**: hand-wrist 클립은 프레임당 CPU·총 처리시간이 posture-basic 대비 **~7×**,
  피크 RAM **약 2.2×**(추론은 클립당 별도 subprocess라 두 모델 동시 상주 없음). 일반 공정 부하는 변화 없음.
- **on-demand 트리거**: 사용자가 공정 프로필을 "손목·손"으로 골라야만 그 클립에 wholebody가 돕니다(기본은
  가벼운 프로필). UI는 손목 모듈 활성 시에만 이 옵션을 노출하고 "고부담" 힌트를 표시합니다.
- **WSL2 메모리 상한**: ~7×·RAM 2.2×를 감안해 14-3의 `.wslconfig` 여유를 확보하세요(동시 손목 분석 시 특히).

### 14-1b. body 상위 티어(RTMPose-l) — GPU 서버 전용 opt-in (6.0-14)

body 포즈에 상위 모델 `pose-body-l`(rtmpose-l)이 이미지에 함께 baking됩니다(**이미지 +약 105MB**,
`fetch-pose-weights.ps1`이 4모델 전부 sha 확정). **기본값은 기존 그대로 rtmpose-s** — env를 켜기 전까지
동작 변화가 없습니다.

- **활성화**: `.env.production`에 `VIDEO_POSE_TIER=auto` (compose `environment:`에
  `${VIDEO_POSE_TIER:-standard}` **나열되어 있음**(6.0-15 PR에서 추가 — 그 이전 compose로 배포한 서버는
  compose 갱신 필요, 14-0의 게이트 env 미전달 함정과 동일). 허용값은 `standard|auto`뿐이며 그 외 값은
  **서버 기동 실패**(설정 실수 조기 노출). `high`는 dev CLI 디버그 전용.
- **GPU 서버에서만 auto 권장**: auto는 "l 추정기 자체의 CUDA 세션 2단 검증"을 통과한 경우에만 l을 쓰고,
  실패하면 s로 자동 강등합니다(CPU-l 경로 없음 — CPU에서 l은 s 대비 ~40% 느림). CPU 서버에서 auto를 켜도
  항상 s로 동작하므로 무해하지만 의미가 없습니다.
- **추적성**: 사용 모델은 keypoints/recipe의 `modelVersion`(`rtmlib-…/body-l`)·`poseSha256`으로 기록되어
  `analysisBundleVersion`에 반영됩니다. 같은 분석의 클립들이 s/l로 섞이면(배치 중 GPU 장애 등) apply 시
  recipe 일관성 검사가 **의도적으로 차단**합니다 — 해당 클립 재분석으로 해소.
- **B2 주의**: gold 검증(6.0-B2)은 운영에서 실제 쓰는 티어 기준으로 수행하세요(모델이 다르면 산출값이 다름).

### 14-1c. det 빈도 감소 — CPU 서버 성능 opt-in (6.0-15)

det(사람 탐지)를 초당 1회만 실행하고 사이 샘플 프레임은 pose 키포인트 역산 박스를 재사용합니다
(trackId 상속·score/sanity gate 위반 시 즉시 det 복귀). det는 GPU에서도 CPU 고정 병목이라 **GPU 없는
서버가 최대 수혜**: 손목(wholebody) 75s급 클립 실측 CPU 201→91s(2.22×). **기본값 0(off) — env를 켜기
전까지 동작 변화·recipe 변화가 전혀 없습니다**(상세: `VIDEO_DET_INTERVAL_6015.md`).

- **활성화**: `.env.production`에 `VIDEO_DET_INTERVAL_SEC=1` (compose `environment:`에
  `${VIDEO_DET_INTERVAL_SEC:-0}` 나열되어 있음). 허용 범위 **[0, 1.0]** — 1초 초과는 대상자 선택(target)
  매핑의 ±500ms 창을 벗어날 수 있어 **서버 기동 실패**로 차단.
- **활성 전제(권장 게이트)**: ①촬영 프로토콜(작업자 1–2명) 정착 — 다인 출입 영상에선 이득이 급감하고
  대상 미선택(dominant) 추적이 흔들림 ②B2에서 실작업 손목 영상 재확인(6.0-15 실측은 대체 클립).
- **켠 뒤 주의**: 활성 상태로 분석한 클립은 `preprocessConfigHash`가 달라져 **기존 분석과 같은 분석에
  섞이면 apply 시 recipe 일관성 검사가 의도적으로 차단**(해당 분석 클립 전체 재분석으로 해소 — 14-1b의
  s/l 혼합과 동일 정책). 반복수 계열 candidate 값도 이전 분석 대비 달라질 수 있음(과대계수 완화 방향).
- **끄기/롤백**: `VIDEO_DET_INTERVAL_SEC=0`(또는 제거) 후 재기동 — 즉시 현행 동작·기존 해시로 복귀.

### 14-2. 가중치 baked 확인

`release-manifest.json`의 `videoInference.weightsComplete`가 `true`인지 확인하세요.
`false`면 추론 결과 recipe가 `unverified`가 되어 **운영 적용(apply)이 차단**됩니다.
(빌드 PC에서 `scripts/fetch-pose-weights.ps1`을 먼저 실행해야 가중치가 이미지에 구워집니다.)

### 14-3. WSL2 메모리 상한 (.wslconfig) — Windows 서버

이 서버 스택은 Docker가 WSL2(또는 Hyper-V) 백엔드의 Linux VM에서 돕니다. 추론이 더해지면 같은
VM 메모리를 공유하므로, **`.wslconfig`로 WSL2 메모리 상한을 명시**해 추론 중 다른 서비스(PostgreSQL·
Caddy)가 메모리 부족으로 흔들리지 않게 합니다. compose의 app `mem_limit`/`cpus`(기본 6g/4)와 함께 운용합니다.

사용자 홈(`%USERPROFILE%\.wslconfig`)에 작성 후 `wsl --shutdown`으로 적용:

```ini
# %USERPROFILE%\.wslconfig  — 16GB 서버 예시(서비스 + 추론이 호스트를 고갈시키지 않게)
[wsl2]
memory=12GB     # WSL2 VM 상한(호스트 16GB 중 OS/기타에 4GB 남김)
processors=6
swap=4GB
```

- 적용: PowerShell에서 `wsl --shutdown` 후 Docker Desktop 재시작.
- compose 한도 조정: `.env.production`에 `APP_MEM_LIMIT=6g`, `APP_CPUS=4`(기본값) 가감.

> **`%USERPROFILE%\.wslconfig`가 무슨 뜻?** — `%USERPROFILE%`는 현재 로그인한 윈도우 사용자의 홈
> 폴더(보통 `C:\Users\사용자이름`)입니다. 즉 `C:\Users\사용자이름\.wslconfig`라는 설정 파일을 새로
> 만들라는 뜻입니다. 도커가 내부적으로 쓰는 리눅스 VM(WSL2)이 **부팅할 때 이 파일을 읽어** 메모리
> 상한을 정합니다. `wsl --shutdown`은 그 VM을 완전히 껐다 켜서 **바뀐 설정을 다시 읽게** 하는 적용
> 명령입니다(파일만 만들면 적용 안 됨).

#### 14-3-1. 초보자용 step-by-step (실제 서버에서)

1. **서버 RAM 확인** — `Win + R` → `taskmgr` → **성능** 탭 → **메모리**에서 전체 용량(예: 16.0GB) 확인.
2. **메모장으로 설정 파일 작성** — 메모장(Notepad)을 열고 아래 내용을 붙여넣기(16GB 서버 예시):
   ```ini
   [wsl2]
   memory=12GB
   processors=6
   swap=4GB
   ```
   > RAM이 다르면 `memory`는 "전체 RAM − 4GB 정도"로 조정. 예) 32GB 서버 → `memory=26GB`, `processors=8`.
3. **올바른 위치·이름으로 저장(실수 잦은 부분)** — `Ctrl + S` 후:
   - 파일 이름 칸에 따옴표까지 포함해 `"%USERPROFILE%\.wslconfig"` 입력(따옴표가 있어야 `.txt`가 안 붙음)
   - 파일 형식을 `모든 파일 (*.*)`로 변경 → 저장
   - 확인: PowerShell에서 `Get-Content "$env:USERPROFILE\.wslconfig"` 실행해 내용이 보이면 성공.
4. **적용(껐다 켜기)** — PowerShell에서 `wsl --shutdown` 실행 후, **Docker Desktop을 종료했다가 다시 실행**
   (작업표시줄 고래 아이콘 우클릭 → Quit → 재실행). ⚠️ 실행 중인 모든 컨테이너가 멈추므로 **점검 시간에** 수행.
5. **적용 확인** — `wsl -d docker-desktop free -h` 실행 → total 메모리가 설정값(예: 12GB) 근처면 적용 완료.

### 14-4. WSL2 컨테이너 vs 네이티브 프로세스 (운영 표준 결정 — 실측)

PRD §8.14에 따라 **추론을 WSL2 Linux 컨테이너로 둘지, 호스트 네이티브 Python 프로세스로 둘지**는
실측(동시 사용·메모리 피크·1분 클립 처리시간)으로 결정합니다. 1차 산출물은 **컨테이너 동봉**(운영
일관성)이며, 리허설에서 다음을 측정해 기록합니다:

| 측정 항목 | 방법 |
|---|---|
| 1분 클립 처리시간 | `docker stats` + 분석 job 로그(처리 시작~review_pending) |
| 메모리 피크 | `docker stats wr-prod-app-1` 추론 중 peak |
| 동시 운용 안정성 | 분석 진행 중 일반 평가 저장/조회 응답성 |

네이티브 프로세스가 WSL2 메모리 중복 점유를 없애 16GB를 더 효율적으로 쓸 수 있으나, 빌드·반입·버전
고정의 운영 일관성은 컨테이너가 유리합니다. 실측 결과가 컨테이너로 충분하면 그대로 유지합니다.

> **주의 — 14-4는 "설치 절차"가 아니라 "측정·기록" 항목입니다.** 운영 방식은 이미 **컨테이너(현재 패키지
> 그대로)**로 정해져 있어 운영자가 따로 설치·전환할 작업은 없습니다. 리허설 때 아래 숫자 3개를 재서
> 기록만 하면 됩니다. 네이티브 Python 전환은 컨테이너가 부족할 때만 검토하는 예비안입니다.

#### 14-4-1. 초보자용 step-by-step (리허설 중 측정)

1. **자원 모니터 켜기** — PowerShell 한 창에서 계속 띄워 둠:
   ```powershell
   docker stats wr-prod-app-1
   ```
   (이름이 다르면 `docker ps`로 실제 컨테이너 이름 확인 후 교체)
2. **1분 클립 분석 1회 실행** — 실제 화면에서 1분 영상 분석 작업을 돌리며 아래 3개를 기록:
   - **처리시간**: 분석 시작 시각 ~ 상태가 `review_pending`으로 바뀐 시각(job 로그)
   - **메모리 피크**: `docker stats` 창에서 분석 도중 MEM USAGE 최고값
   - **동시 안정성**: 분석 도는 동안 다른 PC에서 일반 평가 저장·조회가 버벅이는지
   - **(6.0-10) "손목·손" 프로필 클립도 1회 별도 측정**: wholebody는 ~7×·RAM 2.2×라 처리시간이
     `jobDeadlineMs`(6.0-12에서 `PROCESSING_TIMEOUT_MS` 5분을 대체 — env
     `VIDEO_ANALYSIS_JOB_DEADLINE_MS`, 기본 600초) 안에 드는지, 피크 메모리가 `.wslconfig` 상한에 여유
     있는지, 동시 1건 순차 처리에서 큐 적체가 없는지 확인(초과 시 14-4-2(c)로 조정).
3. **기록 남기기** — 세 숫자를 인수인계 노트에 적음. 컨테이너로 충분하면(메모리 안 터지고 처리시간 납득)
   **아무것도 바꾸지 않고 그대로 유지**.

#### 14-4-2. 6.0-12 운영 잔여 런북 — 첫 6.1.x+ 배포 세션에서 a→b→c 순서로 (30분~1시간)

6.0-12(타임아웃 일관화+GPU 토글)·6.0-13/14(GPU 실측·l 티어)는 코드로는 머지됐지만 운영 확인이
남아 있습니다. **다음 이미지 교체 배포 때 아래를 순서대로** 처리하고 결과를 인수인계 노트에 남기세요.

**전제(빌드 PC)**: v6.1.4 이전에 만든 패키지에는 6.0-12~14가 없습니다. `git pull` 후
`export-offline-package.ps1` 재실행(가중치는 fetch 완료 상태면 재실행 불필요 — l 포함 4모델 baked,
이미지 +105MB) → 반입 → `import-images.ps1` → 기존 절차대로 교체·재기동.

**(a) 마이그레이션 0022 적용 확인 — 재기동 직후.** 부팅 시 자동 적용되므로 확인만:
```powershell
docker logs wr-prod-app-1 2>&1 | Select-String "migrat|0022"
docker exec -it wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -c "\d organizations" | Select-String "inference_device"
docker exec -it wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -c "\d video_analysis_jobs" | Select-String "inference_device"
```
통과: 두 테이블에 `inference_device*` 컬럼 존재 + 관리자 콘솔 "추론 디바이스" 탭에서 저장 동작.
(컨테이너 이름은 `docker ps`로 확인.)

**(b) 손목 클립 "분석 실패" 해소 확인.** v6.0.0에서 실패했던 조건 재현: "손목·손" 프로필로 1~2분
실 클립 업로드 → 분석. 예전 증상은 ~2분에 클라가 "분석 실패(processing)" 표시(폴링 120초 상한이
wholebody CPU 추론보다 먼저 포기). 통과: **"분석 실패" 없이 review_pending(제안 검토)까지 완주** +
실행 배지(CPU) 표시. 실패 시 `docker logs`에서 error_code 확인 후 (c)에서 deadline 조정.

**(c) jobDeadlineMs 최종값 확정 — 운영 실측 기반.** 기본 600초는 dev 추정치이므로 compose CPU 제한이
걸린 실제 조건에서 잽니다:
```powershell
docker cp C:\temp\clip.mp4 wr-prod-app-1:/tmp/clip.mp4      # (b)의 클립 재사용 가능
docker exec -e POSE_MODELS_DIR=/app/services/pose-inference/models wr-prod-app-1 `
  python /app/pose-inference/bench_pose.py --model wholebody --input /tmp/clip.mp4 --max-frames 200
```
`totalMsPerFrame.mean`으로 계산: **예상 처리시간 ≈ ms/frame × (클립 분수×300) ÷ 1000 × 1.5**
(5fps 샘플링, ×1.5는 디코드·JSON·feature 오버헤드 — dev 실측 프레임당 +15~25ms 근거).
예: 60ms/frame·2분 클립 → 60×600÷1000×1.5 ≈ 54초 → 기본 600초 충분.
- 계산×2 여유가 600초를 넘으면 `.env.production`의 `VIDEO_ANALYSIS_JOB_DEADLINE_MS` 상향
  (compose `environment:`에 `${VIDEO_ANALYSIS_JOB_DEADLINE_MS:-600000}` 나열 필수 — 14-0 env 미전달 함정).
- **일괄 업로드 패턴(분석당 6~8클립) 점검**: 직렬 큐라 마지막 클립 대기 ≈ (클립 수−1)×클립당 시간.
  이것이 `VIDEO_ANALYSIS_QUEUE_WAIT_MS`(기본 10분) 안에 드는지 같이 계산·기록.
- GPU를 나중에 설치하면 같은 명령에 `--device cuda`만 붙여 GPU 기준으로 재산정(14-1b 참고).

### 14-5. 에어갭 추론 동작 검증

서버에서 인터넷 없이 추론이 도는지(가중치 baked) 확인합니다. 샘플 영상은 이미지에 포함되지 않으므로
**운영자가 짧은 테스트 영상(mp4)을 마운트**해서 검증합니다(`C:\temp\verify-clip.mp4`는 예시 경로):

```powershell
docker run --rm --network none `
  -v C:\temp\verify-clip.mp4:/tmp/clip.mp4:ro `
  wr-app-server:5.0.1 `
  /opt/pose-venv/bin/python /app/pose-inference/infer_clip.py --input /tmp/clip.mp4 --output /tmp/k.json --fps 5
```

`load /app/pose-inference/models/*.onnx with onnxruntime backend` 로그와 `wrote /tmp/k.json`이 보이면
**인터넷 없이(`--network none`) baked 가중치로 추론이 동작**하는 것입니다. (이미지 태그는
`release-manifest.json`의 `version`에 맞추세요.)

---

## 15. 환자 단위 편집 락 활성화 (선택)

동일 계정으로 여러 클라이언트(예: 진료실 PC + 원무과 PC)가 같은 환자를 동시에 열어 편집할 때,
나중에 저장한 쪽이 앞서 저장된 내용을 덮어쓰는 것을 막기 위한 TTL lease lock 기능입니다.
서버 코드·API는 이미지에 항상 포함되어 있고, 실제 활성화 단계는 `LOCK_ENFORCEMENT_MODE`
환경변수로 3단계 롤아웃합니다(compose `environment:`에 `${LOCK_ENFORCEMENT_MODE:-off}`로
이미 배선되어 있어 별도 compose 수정은 필요 없습니다).

| 값 | 동작 |
|---|---|
| `off` (기본값, **`.env.production`에 미설정 시 이 값**) | 락 획득/갱신/"OO님이 편집 중" 표시 같은 클라이언트 UI는 정상 동작하지만, 서버 쓰기 엔드포인트(환자 수정/삭제/담당의 배정)는 락 보유 여부를 **검사하지 않고 그대로 저장을 받아줍니다**. 즉 동시 편집을 실질적으로 막지 못합니다. |
| `observe` | 락 위반을 감사 로그(`patient_lock_observed_block`)에만 남기고 저장은 계속 허용합니다. 실 운영 전 관찰 단계용. |
| `enforce` | 락을 보유하지 않은 클라이언트의 쓰기 요청을 `423 LOCK_HELD`로 실제 차단합니다. |

> ⚠️ **`.env.production`에 아무것도 넣지 않으면 `off`로 조용히 동작합니다.** 동시 편집 방지를
> 실제로 쓰려면 `LOCK_ENFORCEMENT_MODE=observe`(며칠간 감사 로그로 확인) →
> `LOCK_ENFORCEMENT_MODE=enforce` 순서로 **반드시 명시적으로 올려야 합니다.** 구버전 클라이언트와의
> 호환을 위해 단계를 건너뛰지 말 것을 권장합니다.

### 15-1. 활성화 절차

1. `.env.production`에 추가(또는 기존 주석 해제):
   ```
   LOCK_ENFORCEMENT_MODE=observe
   ```
2. 서비스 재기동:
   ```powershell
   docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production -p wr-prod up -d
   ```
3. 며칠간 관찰합니다. 관리자 콘솔 감사 로그 조회 또는 아래 쿼리로 `patient_lock_observed_block`
   이벤트가 남는지 확인:
   ```powershell
   docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production -p wr-prod `
     exec postgres psql -U wr_user -d wr_evaluation `
     -c "SELECT created_at, actor_user_id, target_id FROM audit_logs WHERE action = 'patient_lock_observed_block' ORDER BY created_at DESC LIMIT 20;"
   ```
4. 문제가 없으면 `.env.production`의 값을 `enforce`로 바꾸고 3단계와 동일하게 재기동합니다.

### 15-2. 되돌리기

`.env.production`의 값을 `off`로 바꾸고 재기동하면 즉시 검사가 비활성화됩니다(기존 락 row는
DB에 남아있지만 이후 쓰기 요청에서 더 이상 참조되지 않습니다).

---

## 16. 통계분석 워크벤치 — Python 통계 엔진 (선택, v7.0.0)

v7.0.0부터 `wr-app-server` 이미지에 통계 계산용 Python subprocess 엔진(`/opt/stats-venv`,
`services/stats-engine/`)과 `@wr/analytics-core` 공유 계산 패키지가 함께 baking되고, 통계분석 워크벤치
화면·API(`/api/stats/*`)가 포함됩니다. `STATS_WORKBENCH_ENABLED`가 꺼져 있으면(기본값) 관련 라우트가 전부
404로 잠기고 화면 버튼도 나타나지 않습니다 — 영상 분석의 `VIDEO_ANALYSIS_ENABLED`와 같은 게이팅 원칙입니다.
이 플래그와 무관하게 이미지 변경·DB 마이그레이션(0028~0033)은 v7.0.0 업데이트에 항상 포함됩니다
([UPDATE_7.0.0.md](UPDATE_7.0.0.md)). 기능 상세는 [PRD.md](PRD.md) §12.C 참고.

### 16-1. 이미지 크기

실측(2026-10-05, 사전 검증용 `wr-app-server:7.0.0-pre` 이미지, 서버 `Dockerfile` 빌드 결과):

| 항목 | 크기 | 비고 |
|---|---|---|
| `/opt/stats-venv` | **391MB** | numpy 1.26.4 · scipy 1.13.0 · statsmodels 0.14.2 · pandas 2.2.3 · jsonschema 4.22.0 (`requirements.txt` 고정) |
| `/opt/pose-venv` | 574MB | 영상 분석 추론(별개 venv, 비교용) |
| `wr-app-server` 이미지 | **약 2.75GB** | v6.5.4 이미지는 2.22GB — 증가분에는 stats venv 외에 `analytics-core`·엔진 스크립트 등이 포함됨 |

> 위 값은 venv 용량과 이미지 용량을 **구분해** 측정한 것이며 서로 합산·치환하지 않습니다. 이전 판에 있던
> "+246MB(numpy+scipy)", "+136MB(statsmodels)" 추정치는 서로 다른 환경에서 잰 값이라 대체했습니다.
> 최종 오프라인 패키지(ZIP) 크기는 릴리즈마다 `release-manifest.json`·릴리즈 검증 보고에 기록하며 이 문서에는 적지 않습니다.
> 로컬 개발용 `services/stats-engine/.venv`(약 366MB)는 `.dockerignore`로 이미지에서 제외됩니다.

### 16-2. 에어갭 동작 검증

에어갭 배포 전, 빌드한 이미지에서 `--network none`으로 실제 Python subprocess가 도는지 확인합니다:

```powershell
docker run --rm --network none `
  wr-app-server:<version> `
  /opt/stats-venv/bin/python /app/stats-engine/analyze.py --selfcheck
```

`stats-engine selfcheck OK`가 stderr에 찍히고 exit code 0이면 통과입니다. 실제 stdin/stdout
계산(한글 값 포함)까지 확인하려면:

```powershell
'{"protocolVersion":6,"variables":[{"key":"v1","kind":"continuous","values":[10,20,30]},{"key":"g","kind":"discrete","values":["\uacbd\ub3c4","\uace0\ub3c4"]}]}' | `
  docker run --rm -i --network none wr-app-server:<version> `
  /opt/stats-venv/bin/python /app/stats-engine/analyze.py
```

> ⚠️ **한글(경도/고도)을 원문 그대로 붙여넣지 말고 위처럼 JSON `\uXXXX` 이스케이프
> (`경도`=경도, `고도`=고도)를 쓸 것.** Windows PowerShell(5.1)은
> `$OutputEncoding` 기본값이 UTF-8이 아니라, 파이프로 넘어가는 멀티바이트 문자가 `??`로
> 깨져 "경도"와 "고도"가 구분 안 되는 하나의 범주로 뭉개지는 것을 실측으로 확인했습니다
> (`$OutputEncoding = [Text.Encoding]::ASCII`로 재현). `\uXXXX` 이스케이프는 순수 ASCII
> 문자만 파이프를 지나가므로 `$OutputEncoding` 설정과 무관하게 항상 안전합니다 — JSON
> 표준 문법이라 `analyze.py`가 그대로 정상 디코딩합니다(실측 확인: 위 이스케이프가
> 정확히 "경도"/"고도"로 디코딩됨, `d['g'][0]=='경도'` 등). 대안으로
> `$OutputEncoding = New-Object System.Text.UTF8Encoding $false`를 명령 앞에 추가해도
> 되지만, **BOM이 포함되는 `[Text.Encoding]::UTF8`을 그대로 쓰면 안 된다** — 그 BOM이
> JSON 맨 앞에 섞여 들어가 `json.loads`가 `Unexpected UTF-8 BOM` 오류로 실패하는 것도
> 실측으로 확인했습니다. 이스케이프 방식은 이런 함정 자체가 없어 더 안전합니다.

정상 JSON 결과(예: `"mean": 20.0`, `discrete[0].levels`에 두 level 각 1건)가 stdout에 그대로
출력되면 **인터넷 없이 baked venv로 계산이 동작**하는 것입니다. 단 `--selfcheck`는 의존성 import와 기술통계
1건만 확인하는 **필요조건**입니다 — 회귀·예측·비동기 큐·마이그레이션은 §16-4의 HTTP 종단 확인으로 검증합니다. (PR1 구현 중 이 두 명령을 실제로
`wr-app-server-pr1-test` 이미지에 대해 실행해 통과를 확인함 — Git Bash에서 실행할 경우
절대경로 인자가 MSYS 경로변환으로 깨질 수 있어 `MSYS_NO_PATHCONV=1`을 앞에 붙여야 함,
PowerShell에서는 해당 없음.)

### 16-3. 활성화

```
STATS_WORKBENCH_ENABLED=true
```

`.env.production`에 추가하고 재기동(`up -d`)합니다. `STATS_ENGINE_TIMEOUT_MS`·`STATS_ENGINE_MAX_CONCURRENCY` 등
나머지 `STATS_*` 노브는 `.env.production.example`의 주석과 기본값을 참고하세요(compose가 전달하는 항목:
`STATS_ENGINE_TIMEOUT_MS`·`STATS_ENGINE_KILL_GRACE_MS`·`STATS_ENGINE_MAX_CONCURRENCY`·
`STATS_MAX_CONCURRENT_ANALYZE_REQUESTS`·`STATS_RUNS_RESULT_TTL_HOURS`). 비동기 큐 노브(`STATS_ASYNC_*`)와 엔진
입출력 상한(`STATS_ENGINE_*_MAX_BYTES`)은 compose가 컨테이너에 전달하지 않아 **코드 기본값으로 고정**됩니다 —
튜닝이 필요하면 `docker-compose.yml`의 app `environment`에 항목을 추가해야 합니다.

활성화되면 `/api/config/public`의 `statsWorkbenchAvailable`이 `true`가 되고 로그인 후 헤더·랜딩 화면에
**"통계분석"** 버튼(Electron 7.0.0 설치본은 메뉴 "통계분석 워크벤치"도)이 나타납니다. 활성 조건은
`STATS_WORKBENCH_ENABLED=true` **그리고** `DEPLOYMENT_MODE=intranet` **그리고** 통계 엔진 런타임 정상입니다.

**권한**: 활성화만으로 조직 소속 인증 사용자는 **별도 grant 없이** 열람(`stats.view`)·분석 실행(`stats.regression`)·집계 결과
CSV 내보내기(`stats.export_results`)를 쓸 수 있습니다(기본 허용 권한). 별도 grant가 필요한 것은 분석 응답에 제한 행데이터
필드(이상치 원값·산점도 원시 점·회귀 관측치 진단값)를 포함하는 `stats.export_limited_rows`뿐이며, 관리자 콘솔
"통계 권한" 탭에서 부여·회수합니다. 행 단위·PHI 내보내기(`stats.export_phi` 등)는 후속 기능이라 현재 노출 경로가 없습니다.

### 16-4. 활성화 후 확인

```powershell
# 1. 엔진 selfcheck (§16-2) — 컨테이너 안에서
docker exec wr-prod-app-1 /opt/stats-venv/bin/python /app/stats-engine/analyze.py --selfcheck

# 2. 마이그레이션 적용(0033까지)과 큐 워커 기동
docker exec wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -tAc "select count(*), max(filename) from schema_migrations"
docker logs wr-prod-app-1 2>&1 | Select-String "stats-runs-queue"

# 3. 노출 여부
curl.exe -k https://localhost:8443/api/config/public    # "statsWorkbenchAvailable": true
```

이후 로그인해 "통계분석" 화면에서 기술통계 1건을 실행해 결과가 나오는지 확인합니다. CSV는 기술통계·회귀·예측만
지원하며 이변량·상관행렬은 "아직 지원하지 않습니다" 응답이 정상입니다. 같은 사용자의 분석 요청은 분당 20회로 제한되고,
짧은 시간에 같은 코호트를 반복 질의하면 차분 방지 예산(15분 창)에 의해 결과가 억제될 수 있습니다(정상 보호 동작).

### 16-5. 되돌리기

`.env.production`의 `STATS_WORKBENCH_ENABLED`를 `false`(또는 줄 삭제)로 바꾸고 재기동하면 화면·API가 다시 잠깁니다
(저장된 `stats_runs` 이력과 grant는 DB에 남습니다). 이미지·마이그레이션 자체의 롤백은 [UPDATE_7.0.0.md](UPDATE_7.0.0.md)
"롤백 절차"를 따릅니다.
