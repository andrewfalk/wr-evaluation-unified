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

⟨R1 직전 dry-run 결과로 채운다 — 올리기 · 되돌리기 범위, 리허설 시간은 참고값⟩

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

⟨리허설 표⟩

### 3) 설치본으로 리허설 서버 점검 (사람이 직접)

⟨사용자 점검 목록⟩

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
⟨요청 한 건 — R1에서 돌려 본 명령과 응답⟩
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

**업데이트 뒤 열려 있던 모든 화면은 새로고침(F5)하고, 설치본은 한 번 종료했다가 다시 실행한다.** 설치본 교체는 필요 없다. ⟨R5에서 본 것⟩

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
- 7.3.6 동안 바꾼 비밀번호는 되돌린 뒤에도 그대로 쓴다. ⟨R2 결과⟩
- 피드 · 스위치는 손대지 않는다(7.3.6 폴더의 `updates\`가 그대로 나간다).
- 다시 7.3.6으로 올릴 때는 `WR_VERSION=7.3.6`으로 고치고 `up -d`만 하면 된다.
- 최후 수단(DB를 업데이트 직전으로)은 [BACKUP_RESTORE.md](BACKUP_RESTORE.md) — 사전 준비 2에서 만든 백업.

## 알려진 함정·한계

- **업데이트 순간 분석 중이던 영상 작업**: ⟨R1에서 본 대로⟩
- **통계는 같은 조건이면 저장된 결과가 나온다**: 업데이트 뒤에도 7일 동안 같은 조건의 결과는 다시 계산하지 않는다(숫자는 7.3.5와 같다 — 리허설에서 확인). 새 엔진을 확인하려면 C처럼 조건을 바꾼다.
- **통계 엔진을 손으로 부를 때**: 요청의 `protocolVersion`은 6이다(이미지 안 `/app/stats-engine/schema/version.json`). 예전 문서의 `1`로 보내면 거부된다.
- **열려 있던 화면**: ⟨R5⟩
- **`SHA256SUMS` 대조가 어긋남(정상)**: A-1에서 이전 폴더의 파일을 복사한 뒤에는 새 폴더의 `updates\` 목록이 `SHA256SUMS`와 다르다 — 더한 파일이므로 정상이다.

---

## 사전 검증한 것 / 확인하지 못한 것

⟨리허설 뒤⟩
