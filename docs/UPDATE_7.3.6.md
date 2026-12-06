# v7.3.5 → v7.3.6 업데이트 절차 (서버 전용)

이미 서버 7.3.5가 운영 중인 환경을 7.3.6으로 올리는 절차. 서버만 바꾸는 릴리스다 — 형식은 [UPDATE_7.3.3.md](UPDATE_7.3.3.md)(지난 서버 전용 릴리스)를 따른다. 이 문서의 명령만으로 따라 할 수 있게 썼다(다른 버전의 안내서는 이 패키지에 들어 있지 않다).

> **설치본 교체 없음.** 인트라넷 설치본은 7.3.5 그대로 7.3.6 서버에 접속한다. 독립형 설치본도 7.3.5 그대로다. 이 패키지에는 설치 파일이 없다(`electron\`에는 안내 파일 두 개뿐, `updates\`는 비어 있다).
>
> **전제: 운영 서버가 7.3.5다.** 아직 7.3.3이면 7.3.5 패키지의 `docs\UPDATE_7.3.5.md`를 먼저 끝낸다(7.3.3에서 7.3.6으로 바로 올리는 경로는 리허설하지 않았다).
>
> **새 DB 마이그레이션은 없다**(마지막은 0042). 7.3.5 이미지로 DB 복원 없이 되돌릴 수 있다. 공개 웹에는 이미 반영돼 있고, **화면에서 달라 보이는 것은 없다.**

### 7.3.5 설치본 배포가 아직 진행 중일 때

가장 단순한 것은 7.3.5 안내서를 끝까지(자동 업데이트 스위치를 다시 끄는 데까지) 마친 뒤 7.3.6을 올리는 것이다. 진행 중에 올려도 되지만, 그 뒤로 7.3.5 안내서의 "경로 다시 구하기"는 **7.3.6 폴더**를 가리킨다 — 스위치 파일과 피드 파일은 아래 A-1에서 통째로 복사돼 7.3.6 폴더의 `updates\`에 있으므로, 스위치를 끄거나 피드를 바꿀 때는 그 폴더에서 한다. 7.3.4 피드 사본(`feed-backup-7.3.4`)은 7.3.3 폴더에 있다. **이전 폴더(7.3.3 · 7.3.5)는 지우지 않는다.**

## 무엇이 바뀌나

정상 사용에서 달라지는 것은 없다. 서버 안에서 입력을 검사하는 곳이 늘었고, 같은 동작을 하는 코드가 정리됐다.

| 변화 | 내용 |
|---|---|
| 영상 분석 요청 · 추론 결과 검사 | 영상 분석 작업을 만들 때 분석 프로필은 화면이 보내는 세 값(`posture-basic` · `repetition-upper-limb` · `hand-wrist`)만 받고, 목록 밖 값은 요청 단계에서 거부한다(값이 없으면 지금처럼 받는다 — 화면은 목록 밖 값을 보내지 않는다). DB에 이미 있는 목록 밖 값은 기본 설정으로 돈다. 추론 결과의 모양이 맞지 않으면 그 작업은 추론 오류로 끝나고, GPU 감지 결과의 모양이 맞지 않으면 관리자 콘솔에 "감지 불가"로 보인다. |
| 범위 밖 값 · 한도를 넘는 입력 | 영상 추론 프로그램은 범위 밖 실행 값(0 이하 fps 등)을 시작 단계에서 거부하고, 통계 엔진은 서버가 정한 입력 크기 한도를 넘는 입력을 거부한다. 둘 다 서버가 이미 막던 값이다. |
| 동작이 같은 것 | 비밀번호 해시 라이브러리 교체(bcrypt 5 → 6 — **기존 비밀번호 그대로**, 다시 설정할 필요 없음) · 통계 엔진이 요청 형식을 이미지 안의 스키마 파일(`/app/stats-engine/schema/`)로 읽음(결과 같음) · 화면 묶음 구성(처음 받는 크기가 조금 작아짐) · 팔꿈치 · 손목 계산 코드 정리(결과 같음). |

## 예상 다운타임

- **서버**: 1분 안팎(정지 → `migrate`(변경 0) → 앱 기동). 패키지 폴더가 바뀌므로 폴더를 쓰는 컨테이너(app · migrate · caddy · partition · 백업 · 백업 모니터)는 다시 만들어지고, **postgres는 다시 만들어지지 않는다**(리허설에서 업데이트 직전에 `up -d --dry-run`으로 확인). 데이터는 볼륨에 그대로다. 이미지 로드(A-2)는 정지 전에 하므로 중단 시간에 들어가지 않는다.
- **되돌리기**(아래 "롤백 절차"): 폴더가 그대로라 app · migrate · 백업 계열만 다시 만들어지고 postgres · caddy는 그대로다.
- 리허설(검증 스택)에서 잰 시간은 참고값이다: 정지 4초 · 정지 뒤 7.3.6 기동 1분(이미지 로드 포함) · 되돌리기 11초. 검증 스택은 정지할 때 컨테이너를 지우고 다시 만들어서 운영과 다시 만드는 범위가 조금 다르다.
- **사용자**: 업데이트 뒤 **열려 있던 모든 화면은 새로고침하고, 설치본은 다시 실행한다**(로그인은 유지된다 — D).

---

## 배포 전 점검 (개발 PC)

### 1) 패키지 만들기 — 서명 키 필요 없음

```powershell
# main 에서, 작업 트리가 깨끗한 상태로
.\scripts\export-offline-package.ps1 -AllowMissingElectronInstaller
# → release\wr-evaluation-unified-7.3.6-intranet(.zip)
```

설치본을 넣지 않는 서버 전용 패키지다. `release\`에 남은 7.3.5 피드 때문에 "버전이 달라 설치본 없이 만든다"는 경고가 나오는 것은 정상이다.

### 2) 리허설 결과

이 문서 초안이 든 커밋에서 만든 패키지로 개발 PC의 검증 스택(사용자 점검용 데이터가 든 7.3.5 볼륨)에서 한 리허설의 결과다. 자세한 내용은 아래 "사전 검증한 것"에 있다.

| 단계 | 확인 | 결과 |
|---|---|---|
| 기준(7.3.5) | 시험 조직 · 계정을 만들고, 통계 6종(기술통계 · 이변량 3종 · 상관행렬 · 회귀 · 회귀 진단 · 예측)과 영상 분석(자세 · 손목 두 프로필)을 각각 두 번 돌려 결과를 저장 | 같은 버전에서 두 번 돌린 결과가 서로 같다(영상도 숫자 차이 0) — 이것이 비교 기준 |
| 업데이트 직전 | 7.3.6 폴더의 compose로 `up -d --dry-run` | 다시 만들어지는 것 = app · backup-monitor · migrate · caddy · partition, postgres는 그대로 |
| A-1 | `updates\` 복사(서버가 떠 있는 동안, 컨테이너 라벨로 이전 폴더를 찾음) | 8개 복사 · 목록 비교 빈 출력 |
| 정지 | 영상 분석(손목) 하나가 **분석 중일 때** compose `stop` | 4초에 정상 종료(작업 정리 뒤 종료 코드 0) · 그 작업은 대기로 돌아감 |
| 7.3.6 기동 | 이미지 로드 → 기동 | 1분 · `migrate` 변경 0 · 42행 · 이미지 안 스키마 파일 3개 · 자가 점검 OK · B-5의 요청 한 건 성공 · 피드 7.3.5 그대로 · 스위치 없음(404) |
| 분석 중이던 영상 | 7.3.6이 다시 집어 분석 | 약 3분 뒤 검수 대기 · 결과가 7.3.5 기준과 같다 |
| 로그인 | 7.3.5가 만든 비밀번호로 로그인 → 비밀번호 변경 → 새 비밀번호로 로그인 | 모두 성공 |
| 통계 6종 | 저장된 결과를 지운 뒤 다시 실행(엔진이 실제로 돌았는지 로그로 확인) | 모두 성공 · **응답 숫자가 7.3.5와 같다** |
| 영상 분석 | 같은 영상 · 같은 대상자 · 같은 프로필 | 검수 대기 · **결과가 7.3.5와 같다** · 목록 밖 프로필 값은 400 · GPU 감지 표시 같음 |
| 실서버 시나리오 | 계정 전환 · 환자 동기화 · EMR 감사 기록(옛 설치본과 지금 설치본 코드) | 19/19 · 통과 13 · 실패 0 · 기록 2 · 31/31 |
| 열려 있던 7.3.5 화면 | 새로고침 없이 통계 화면을 처음 연다 | 한국어 새로고침 안내 → 새로고침 뒤 로그인 유지 · 정상(D) |
| 되돌리기 | 아래 "롤백 절차"대로 7.3.5 이미지로 | 11초 · postgres · caddy 그대로 · 7.3.6에서 바꾼 비밀번호로 로그인 · 7.3.6에서 만든 영상 작업 그대로 · 통계 · 영상 · 계정 전환 통과 |
| 다시 7.3.6 | `WR_VERSION=7.3.6` → `up -d` | 통계 6종이 7.3.5와 같다 · 계정 전환 19/19 |
| `updates\` 복사 명령 | 스위치 파일 · canary 피드 · 한글 이름 설치 파일이 있는 이전 폴더 모형 | Windows PowerShell 5.1 · PowerShell 7(한국어 콘솔) 모두 전부 복사 · 덮어쓰지 않음 · 이전 폴더 그대로 |

다시 할 때(개발 PC): 7.3.5 패키지 폴더와 그 볼륨으로 떠 있는 검증 스택에서 A-1의 복사 → `scripts/verify-stack.ps1 down -PackageDir <7.3.5 폴더>` → `up -PackageDir <7.3.6 폴더> -LoadImages`. 되돌리기는 7.3.6 폴더에서 검증 스택 환경 파일(`release\.verify-stack\wr-verify.env`)의 `WR_VERSION`만 바꾸고 `docker compose --project-directory . -f docker-compose.yml -f docker-compose.prod.yml -f ..\.verify-stack\wr-verify.override.yml --env-file ..\.verify-stack\wr-verify.env -p wr-verify up -d`(검증 스택은 `--profile backup` 없이). 환경 파일은 줄끝(LF)을 바꾸지 않는 편집기로 고친다.

### 3) 설치본으로 리허설 서버 점검 (사람이 직접)

리허설이 끝난 검증 스택(7.3.5 볼륨에서 올린 7.3.6, 영상 분석 켬)에 **현장과 같은 7.3.5 인트라넷 설치본**으로 접속해 본다.

- 평소 쓰던 계정으로 로그인(업데이트 전 비밀번호 그대로)
- 환자 열기 · 저장 · 환자 전환
- 팔꿈치 · 손목 평가 한 건(계산 코드를 정리했다 — 결과가 전과 같은지)
- 통계 분석 한 건
- **영상 분석 한 건 — 검수 화면이 뜰 때까지**
- 관리자 콘솔의 GPU 감지 표시
- EMR 버튼 — 이 PC에는 EMR이 없어 실패한다. 전과 같은 실패 안내인지

---

## 사전 준비 (운영 서버)

### 0) 현재 상태 — 적어 둔다 (읽기 전용)

```powershell
docker ps --filter "name=wr-prod-app-1" --format "{{.Image}} {{.Status}}"   # → wr-app-server:7.3.5 … (healthy) — 7.3.5가 아니면 멈춘다
$installDir = (docker inspect wr-prod-app-1 --format '{{json .Config.Labels}}' | ConvertFrom-Json).'com.docker.compose.project.working_dir'
$installDir                                                              # → 지금 쓰는 7.3.5 패키지 폴더(지우지 않는다)
$upd = Join-Path $installDir 'updates'
Select-String -Path "$upd\latest.yml" -Pattern '^version'               # → 적어 둔다(보통 version: 7.3.5)
Test-Path "$upd\update-policy.json"                                     # → 적어 둔다(보통 False — 7.3.5 안내서 H에서 껐다)
Get-ChildItem $upd -File | Select-Object Name, Length                    # → 적어 둔다
docker exec wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -tAc "select count(*), max(filename) from schema_migrations"   # → 42|0042_queue_namespace.sql
docker images wr-app-server --format "{{.Tag}}"                          # → 7.3.5 가 있다(되돌리기에 쓴다)
docker exec wr-prod-app-1 printenv VIDEO_ANALYSIS_ENABLED                # → true (영상 분석을 쓰는 서버)
$url = 'https://<설치본이 접속하는 주소>:8443'          # 서버에서 그 이름이 풀리지 않으면 curl 에 --resolve <이름>:8443:127.0.0.1 을 붙인다
curl.exe -sk "$url/api/config/public"                                    # → "videoAnalysisEnabled":true
```

- 관리자 콘솔의 **GPU 감지 표시**(영상 분석 관련 칸)를 적어 둔다 — 업데이트 뒤 같은지 본다.
- 영상 분석 작업이 대기 · 분석 중인지(`(0 rows)`면 둘 다 0건):

```powershell
docker exec wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -c "SELECT status, count(*) FROM video_analysis_jobs WHERE status IN ('queued', 'processing') GROUP BY status ORDER BY status;"
```

### 1) 패키지 이송·무결성 검증

- `wr-evaluation-unified-7.3.6-intranet.zip`을 서버로 복사해 압축을 푼다(예: `C:\wr\wr-evaluation-unified-7.3.6-intranet`). **7.3.5 폴더는 지우지 않는다**(되돌리기와 `updates\` 원본).
- zip을 옮긴 뒤 개발 PC에서 받은 SHA256 값과 같은지 본다: `Get-FileHash <zip 경로> -Algorithm SHA256`.
- 압축을 푼 폴더에서 무결성을 검증한다:

```powershell
$pkg = 'C:\wr\wr-evaluation-unified-7.3.6-intranet'      # 압축을 푼 폴더
$utf8 = New-Object System.Text.UTF8Encoding $false
$lines = [System.IO.File]::ReadAllLines("$pkg\SHA256SUMS", $utf8)
foreach ($line in $lines) {
  if (-not $line) { continue }
  $h, $f = ($line -split '  ', 2)
  $actual = (Get-FileHash -LiteralPath (Join-Path $pkg $f) -Algorithm SHA256).Hash.ToLower()
  if ($actual -ne $h.ToLower()) { Write-Warning "MISMATCH: $f" }
}
Write-Host "Verified $($lines.Count) files"     # MISMATCH 경고가 없어야 한다
(Get-ChildItem "$pkg\updates" -File).Count                                # → 0 (이 패키지의 updates\ 는 비어 있다)
```

- `release-manifest.json`의 `version`이 7.3.6, 이미지 3종이 7.3.6 태그인지 본다.

### 2) 업데이트 직전 DB 백업(권장)

백업 시간대(한국 시간 02:00)를 피해 진행한다.

```powershell
docker exec wr-prod-backup-1 sh /scripts/backup.sh
docker exec wr-prod-backup-1 sh -c 'ls -lt /backups/daily | head -3'          # 방금 만든 파일 이름을 적어 둔다
```

### 3) .env.production

```
# 수정 전:   WR_VERSION=7.3.5
# 수정 후:   WR_VERSION=7.3.6
```

다른 값은 바꾸지 않는다. 특히 `VIDEO_ANALYSIS_ENABLED=true`가 그대로인지 본다.

---

## 업데이트 절차

서버에서 PowerShell 관리자 권한으로, **위 "사전 준비"를 실행한 같은 창에서** 이어서 한다(`$installDir`·`$upd`·`$pkg`·`$url`을 그대로 쓴다). 명령에 한글 파일 이름을 직접 적지 않는다.

### A. 서버 업데이트 — **영상 분석 작업과 EMR 사용이 없는 시간에**

사전 준비 0의 영상 작업 수가 0일 때가 좋다(분석 중에 올려도 잃지 않는다 — 아래 "알려진 함정·한계").

```powershell
cd $pkg
$envFile = '<운영 .env.production 절대경로>'      # 이후 모든 명령에 이 변수를 쓴다

# 1. updates\ 복사 — 서버를 멈추기 전에. 이번 패키지의 updates\ 는 비어 있으므로 이전 폴더의 파일을 **전부** 복사한다
#    (서명된 피드 latest.yml·.sig, 설치 파일·blockmap, 있으면 스위치 파일과 canary 피드). 새 폴더에 이미 있는 이름은
#    덮어쓰지 않고, 이전 폴더는 건드리지 않는다(복사이지 이동이 아니다).
Get-ChildItem $upd -File | Where-Object { -not (Test-Path (Join-Path .\updates $_.Name)) } | Copy-Item -Destination .\updates\ -ErrorAction Stop
Compare-Object (Get-ChildItem $upd -File | ForEach-Object { "$($_.Name) $($_.Length)" }) (Get-ChildItem .\updates -File | ForEach-Object { "$($_.Name) $($_.Length)" })   # → 아무것도 나오지 않아야 한다

# 2. 이미지 로드(wr-app-server / wr-backup-monitor / wr-backup 7.3.6)
.\scripts\import-images.ps1
docker images | Select-String "wr-app-server|wr-backup"                    # → 7.3.6 과 7.3.5 가 함께 보인다

# 3. 설정 확인 → 정지 → 기동
Select-String -Path $envFile -Pattern '^(WR_VERSION|VIDEO_ANALYSIS_ENABLED)='   # → WR_VERSION=7.3.6 · VIDEO_ANALYSIS_ENABLED=true
docker compose -p wr-prod --env-file $envFile -f docker-compose.yml -f docker-compose.prod.yml --profile backup config --quiet
.\scripts\check-app-publish.ps1 -EnvFile $envFile -ProjectName wr-prod     # → "App port pre-check passed."
docker compose -p wr-prod --env-file $envFile -f docker-compose.yml -f docker-compose.prod.yml --profile backup stop
docker compose -p wr-prod --env-file $envFile -f docker-compose.yml -f docker-compose.prod.yml --profile backup up -d
```

### B. 서버 헬스 체크

```powershell
$compose = "docker compose -p wr-prod --env-file `"$envFile`" -f docker-compose.yml -f docker-compose.prod.yml"

# 1. 서비스 상태 — migrate 는 Exited (0), 나머지는 Up(app healthy)
Invoke-Expression "$compose --profile backup ps -a"
# 2. migrate 로그 마지막 줄 — roles: 0 change(s), grants: 0 change(s); role separation verified.
Invoke-Expression "$compose logs migrate" | Select-Object -Last 2
# 3. 마이그레이션 수는 그대로
docker exec wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -tAc "select count(*), max(filename) from schema_migrations"   # → 42|0042_queue_namespace.sql
# 4. app health / 루프백 / 8443(설치본이 접속하는 주소)
docker exec wr-prod-app-1 wget -qO- http://localhost:3001/health
curl.exe -s -o NUL -w "loopback 3001: %{http_code}`n" http://127.0.0.1:3001/health
curl.exe -sk -o NUL -w "8443: %{http_code}`n" "$url/health"
# 5. 통계 엔진 — 스키마 파일 3개, 자가 점검, 요청 한 건(STATS_WORKBENCH_ENABLED=true인 경우)
docker exec wr-prod-app-1 ls /app/stats-engine/schema                     # → limits.json · request.schema.json · version.json
docker exec wr-prod-app-1 /opt/stats-venv/bin/python /app/stats-engine/analyze.py --selfcheck   # → stats-engine selfcheck OK
'{"protocolVersion":6,"variables":[{"key":"v1","kind":"continuous","values":[10,20,30]},{"key":"g","kind":"discrete","values":["\uacbd\ub3c4","\uace0\ub3c4"]}]}' | docker exec -i wr-prod-app-1 /opt/stats-venv/bin/python /app/stats-engine/analyze.py
#   → {"protocolVersion": 6, "continuous": [{"variableKey": "v1", "n": 3, "mean": 20.0, … 로 시작하는 한 줄. 끝의 "discrete"에 범주가 둘("count": 1 이 두 번)
#     한글 값은 위처럼 \uXXXX 이스케이프로 적는다(PowerShell 파이프에서 깨지지 않는다). 응답의 한글 범주 이름은 콘솔에서 깨져 보일 수 있다 — 표시만의 문제다
# 6. 영상 분석이 켜져 있는지
curl.exe -sk "$url/api/config/public"                                    # → "videoAnalysisEnabled":true
# 7. 운영 설정 그대로 — 로그 크기 제한, 백업 컨테이너 시계
docker inspect wr-prod-app-1 --format '{{json .HostConfig.LogConfig}}'      # → {"Type":"json-file","Config":{"max-file":"5","max-size":"50m"}}
docker exec wr-prod-backup-1 date                                       # → … KST …
docker exec wr-prod-backup-1 crontab -l                                 # → 0 2 * * * sh /scripts/backup.sh
# 8. 설치본 피드 · 스위치 — 사전 준비 0에서 적어 둔 것과 같다
curl.exe -sk "$url/updates/latest.yml"                                  # → 적어 둔 version
curl.exe -sk -o NUL -w "%{http_code} %{size_download}`n" "$url/updates/latest.yml.sig"   # → 200 89 안팎(base64 한 줄)
curl.exe -sk -o NUL -w "%{http_code}`n" "$url/updates/update-policy.json"   # → 적어 둔 대로(스위치가 없었으면 404)
# 9. 호스트 Caddy 상태
.\caddy-host\install-caddy-host.ps1 -Status -EnvFile $envFile
```

문제(FAIL)가 나오면 진행을 멈추고 알린다.

### C. 기능 확인 — 필수

| 확인 | 기대 결과 |
|---|---|
| 기존 계정으로 로그인 | 업데이트 전 비밀번호 그대로 로그인된다 |
| 통계 분석 한 건 — **전에 돌린 적 없는 조건으로**(변수나 필터를 하나 바꿔서) | 결과가 나온다. 같은 조건은 7일 동안 저장된 결과가 바로 나오므로 새 서버의 통계 엔진이 도는지 보려면 조건을 바꾼다 |
| **영상 분석 한 건 — 검수 화면이 뜰 때까지**(짧은 영상) | 업로드 → 대상자 선택 → 분석 → 검수 화면. 평가에 적용까지 할지는 운영자 판단 |
| 관리자 콘솔의 GPU 감지 표시 | 사전 준비 0에서 적어 둔 것과 같다 |
| 확인용 계정으로 비밀번호 변경 한 번 → 새 비밀번호로 로그인 | 둘 다 성공 |

### D. 클라이언트

**업데이트 뒤 열려 있던 모든 화면은 새로고침(F5)하고, 설치본은 한 번 종료했다가 다시 실행한다.** 설치본 교체는 필요 없다. 새로고침하기 전에 통계 화면처럼 그때 처음 여는 화면을 누르면 "앱이 업데이트되었거나 연결이 끊겨 화면 일부를 불러오지 못했습니다. 새로고침한 뒤 다시 시도하세요." 안내 창이 뜬다 — [새로고침]을 누르면 로그인이 유지된 채 정상으로 열린다(리허설에서 확인, 데이터 손실 없음).

### E. EMR 한 번 (확인용)

EMR 프로그램이 있는 PC 한 대에서 **7.3.5 설치본**으로 로그인해 EMR 동작(추출 등)을 **한 번** 한다. 동작 직전 시각과 그 PC의 아이디를 적어 둔다. 서버의 EMR 코드는 7.3.5와 같다.

```powershell
docker exec wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -c "select now() - a.created_at as ago, a.action, a.outcome, u.login_id from audit_logs a left join users u on u.id = a.actor_user_id where a.action like 'emr_%' order by a.created_at desc limit 5"
```

→ 적어 둔 시각 이후의 행이 **한 건** 생기고 아이디가 같으면 정상이다.

## 검증 시나리오

| 시나리오 | 기대 결과 |
|---|---|
| 7.3.5 설치본으로 로그인 · 환자 열기 · 저장 | 7.3.5 때와 같다 |
| 통계 분석(새 조건) · 영상 분석 한 건 | 결과가 나온다 · 검수 화면 |
| 업데이트 전 비밀번호 · 업데이트 뒤 바꾼 비밀번호 | 둘 다 로그인된다 |
| EMR 한 번 | 감사 로그 한 건 |

## 롤백 절차 — 서버 → 7.3.5 (DB 복원 없음)

7.3.6과 7.3.5는 DB · compose가 같다. **7.3.6 폴더를 그대로 두고** 이미지만 7.3.5로 돌린다.

```powershell
cd $pkg                                                                    # 7.3.6 폴더
docker images --format "{{.Repository}}:{{.Tag}}" | Select-String "^(wr-app-server|wr-backup|wr-backup-monitor):7\.3\.5$"   # → 세 줄
#   세 줄이 아니면 7.3.5 폴더의 이미지를 로드한다: .\scripts\import-images.ps1 -ImagesPath <7.3.5 폴더>\images\wr-images.tar
# .env.production: WR_VERSION=7.3.6 → 7.3.5
docker compose -p wr-prod --env-file $envFile -f docker-compose.yml -f docker-compose.prod.yml --profile backup up -d
docker ps --filter "name=wr-prod-app-1" --format "{{.Image}} {{.Status}}"    # → wr-app-server:7.3.5 … (healthy)
docker exec wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -tAc "select count(*) from schema_migrations"   # → 42
```

- 되돌린 뒤 열려 있던 모든 화면을 새로고침하고 설치본을 다시 실행한다.
- 7.3.6 동안 바꾼 비밀번호는 되돌린 뒤에도 그대로 쓴다(리허설: 7.3.6에서 바꾼 비밀번호로 7.3.5에 로그인됨). 7.3.6에서 분석한 영상 작업도 상태 · 결과가 그대로다.
- 피드 · 스위치는 손대지 않는다(7.3.6 폴더의 `updates\`가 그대로 나간다).
- 다시 7.3.6으로 올릴 때는 `WR_VERSION=7.3.6`으로 고치고 `up -d`만 하면 된다.
- 최후 수단(DB를 업데이트 직전으로)은 [BACKUP_RESTORE.md](BACKUP_RESTORE.md) — 사전 준비 2에서 만든 백업.

## 알려진 함정·한계

- **업데이트 순간 분석 중이던 영상 작업**: 서버를 멈추면 분석 중이던 작업은 대기로 돌아가고, 새 서버가 뜨면 처음부터 다시 분석해 검수 대기까지 간다 — 오류가 아니고 할 일은 없다(리허설: 손목 분석 중에 멈춤 → 7.3.6 기동 약 3분 뒤 검수 대기, 결과는 7.3.5에서 분석한 것과 같다). 대기로 1시간 넘게 남은 작업은 만료되므로 업데이트를 길게 끌지 않는다.
- **통계는 같은 조건이면 저장된 결과가 나온다**: 업데이트 뒤에도 7일 동안 같은 조건의 결과는 다시 계산하지 않는다(숫자는 7.3.5와 같다 — 리허설에서 확인). 새 엔진을 확인하려면 C처럼 조건을 바꾼다.
- **통계 엔진을 손으로 부를 때**: 요청의 `protocolVersion`은 6이다(이미지 안 `/app/stats-engine/schema/version.json`). 예전 문서의 `1`로 보내면 거부된다.
- **열려 있던 화면**: 업데이트 뒤 새로고침하지 않은 화면에서 처음 여는 화면(통계 등)은 한국어 새로고침 안내가 뜬다 — 위 D.
- **`SHA256SUMS` 대조가 어긋남(정상)**: A-1에서 이전 폴더의 파일을 복사한 뒤에는 새 폴더의 `updates\` 목록이 `SHA256SUMS`와 다르다 — 더한 파일이므로 정상이다.

---

## 사전 검증한 것 / 확인하지 못한 것

> 2026-12-06, 개발 PC — 검증 스택 `wr-verify`, Docker Caddy 모드, 영상 분석 켬(이미지 그대로 CPU 추론). 리허설 패키지 `7.3.6` = 이 문서 초안이 든 가지 커밋 `d1bdd7f`. 배포 패키지는 이 문서가 들어간 `main` 커밋에서 다시 만들고, 리허설 이미지와 `node -v` · 두 Python venv의 `pip freeze` · `dpkg -l` · 서버 · 통계 엔진 · 영상 추론 파일 해시 · 비밀번호 해시 라이브러리 · 기본 이미지가 같은지 대조하고 약식 재확인(health · 통계 6종 · 영상 1건 · 로그인 · 계정 전환)을 거친다 — 배포 패키지의 커밋은 `release-manifest.json`의 `gitCommit`.

### 사전 검증한 것

- **코드 수준**: `npm run check:full` 22단계 전부 통과(루트 6,123건, 서버 1,965건, 실DB 통합 테스트 428건, 운영 버전 pytest 665건, 영상 추론 가벼운 시험 71건, audit, gitleaks). 7.3.5 대비 DB 마이그레이션 · compose · Caddy 설정 · 백업 스크립트는 같다.
- **7.3.5 → 7.3.6**(위 "배포 전 점검" 2)의 표): 사용자 점검용 데이터가 든 7.3.5 볼륨에서 업데이트했다. 업데이트 전에 볼륨을 통째로 복사해 두었다(되돌릴 안전망 — 쓰지 않았다).
  - 업데이트 직전 `up -d --dry-run`: 폴더를 쓰는 컨테이너만 다시 만들어지고 postgres는 그대로(위 "예상 다운타임").
  - A-1의 `updates\` 복사: 7.3.5 피드 · 서명 · 설치 파일 3개 · blockmap 3개 = 8개, 목록 비교 빈 출력. 서버가 뜬 뒤 `/updates/latest.yml`은 7.3.5 피드 그대로, 스위치는 없음(404).
  - 7.3.6 기동: `migrate` "No pending migrations" · `roles: 0 · grants: 0`, 42행, 이미지 ID가 매니페스트와 같다, 로그 옵션 json-file 50m × 5, 이미지 안 `/app/stats-engine/schema/`에 파일 3개(`version.json`의 `protocolVersion` 6), `--selfcheck` OK.
  - B-5의 요청 한 건: `docker exec -i`로 넣는 이 문서의 명령과, 패키지 운영 문서(`OFFLINE_DEPLOYMENT_PACKAGE.md`)의 `docker run --network none` 예시(이번에 `protocolVersion`을 1 → 6으로 고쳤다) 둘 다 Windows PowerShell 5.1 · PowerShell 7(한국어 콘솔)에서 성공 — 두 한글 범주가 따로 셈해졌다. 예전 값 1은 입력 오류로 거부된다.
  - **비밀번호**: 7.3.5 서버가 만든 비밀번호로 7.3.6에 로그인, 7.3.6에서 바꾼 비밀번호로 다시 로그인, 되돌린 7.3.5에서도 그 비밀번호로 로그인 — 모두 성공.
  - **통계**: 기술통계 · 이변량(집단 비교 · 상관 · 교차표) · 상관행렬 · 회귀 · 회귀 진단 · 예측을 7.3.5에서 두 번, 7.3.6에서 두 번(업데이트 뒤 · 다시 올린 뒤) 돌렸다. 매번 저장된 결과를 지우고 돌렸고, 통계 엔진이 실제로 돈 횟수를 로그로 셌다(저장분 적중 0). **응답의 숫자가 7.3.5와 7.3.6에서 같다**(실행 번호 · 시각 · 남은 질의 횟수만 다름).
  - **영상 분석**: 자세(posture-basic) · 손목(hand-wrist) 프로필, 같은 영상 · 같은 대상자. 7.3.5에서 두 번 돌린 결과가 서로 같고, 7.3.6의 결과도 그것과 같다(특징값 · 분석 프레임 · 추적 · 품질 — 숫자 차이 0). 7.3.6에서 목록 밖 프로필 값으로 작업을 만들면 400. 관리자 GPU 감지 응답은 두 버전에서 같은 모양 · 같은 값.
  - **분석 중에 서버를 멈춘 영상 작업**: 대기로 돌아갔고, 7.3.6이 뜬 뒤 다시 분석해 약 3분 뒤 검수 대기 — 결과는 7.3.5에서 분석한 것과 같다(아래 "알려진 함정·한계").
  - **열려 있던 7.3.5 화면**: 위 D.
  - **실서버 시나리오**: 계정 전환 19/19, 환자 동기화 통과 13 · 실패 0 · 기록 2, EMR 감사 기록(7.1.4 설치본 사본 + 현재 설치본 코드) 31/31. 다시 올린 7.3.6에서 계정 전환 첫 실행은 시험 도구가 새 탭을 여는 사이의 시간 경합으로 한 시나리오가 시간 초과(로그인 제한 · 서버 오류 없음)였고, 1분 뒤 다시 돌려 19/19.
  - **되돌리기**(아래 "롤백 절차" 그대로): 11초, app · 백업 모니터 · migrate만 다시 만들어지고 postgres · caddy · partition 그대로, 42행 · 데이터 그대로, 7.3.6에서 만든 영상 작업을 7.3.5에서 조회하면 상태 · 결과 그대로, 통계 1종 · 영상 1건 · 계정 전환 19/19.
  - **`updates\` 복사 명령**: 스위치 파일 · canary 피드 · 한글 이름 설치 파일이 있는 이전 폴더 모형에서 전부 복사, 새 폴더에 같은 이름이 있으면 덮어쓰지 않음, 이전 폴더 그대로.
  - 시험 데이터(조직 · 계정 · 환자 · 통계 실행 · 영상 작업)는 시험 조직에만 만들었고 배포 패키지의 약식 재확인까지 쓴 뒤 지운다. 사용자의 기관 · 계정 · 환자는 건드리지 않았다. 실서버 시나리오가 만든 조직은 매번 0으로 정리됐다. 7.3.5 패키지 폴더는 읽기만 했다(`SHA256SUMS` 전부 일치, zip 해시 그대로).

### 확인하지 못한 것

- **7.3.5 설치본으로 7.3.6 화면 점검**(위 "배포 전 점검" 3) — 사람이 직접.
- host 모드(호스트 Caddy) 경로 — 검증 스택이 Docker Caddy 모드다.
- 백업 컨테이너 — 검증 스택은 `--profile backup` 없이 뜬다(백업 스크립트는 7.3.5와 같다).
- GPU 추론 — 이미지는 CPU 추론만 싣는다. `repetition-upper-limb` 프로필은 돌리지 않았다(자세 · 손목 두 프로필만).
- 7.3.3에서 7.3.6으로 바로 올리는 경로 — 하지 않았다(머리말의 전제).
- EMR 실기기.
