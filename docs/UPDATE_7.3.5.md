# v7.3.5 업데이트 절차 (서버 7.3.3 → 7.3.5 · 설치본 7.3.4 → 7.3.5)

이미 서버 7.3.3과 인트라넷 설치본 7.3.4(일부 PC는 7.3.2)가 운영 중인 환경을 7.3.5로 올리는 절차. 형식은 [UPDATE_7.3.2.md](UPDATE_7.3.2.md)(서버와 설치본을 함께 낸 마지막 릴리스)를 따르고, 서버 명령은 [UPDATE_7.3.3.md](UPDATE_7.3.3.md), 피드·스위치 명령은 [UPDATE_7.3.4.md](UPDATE_7.3.4.md)를 이었다.

> **서버와 인트라넷 설치본을 함께 바꾼다. 순서가 조건이다: 스위치 끄기 → 서버 → 시범 PC → 스위치 켜기 → 끄기.**
>
> **전제**: 서버 7.3.3 · 인트라넷 설치본 7.3.4(일부 7.3.2) · 자동 업데이트 스위치(`updates\update-policy.json`)는 **켜져 있을 수 있다** — 켜진 채 서버를 올리면 모든 PC가 시범 확인 전에 7.3.5를 받으므로 절차의 첫 단계(0)가 스위치 끄기다.
>
> **새 DB 마이그레이션은 없다**(마지막은 0042). 서버 코드·DB는 7.3.3과 같고 서버 이미지에서는 화면 묶음만 달라진다 — 서버는 7.3.3 이미지로 DB 복원 없이 되돌릴 수 있다.
>
> **독립형 설치본**은 따로 전달한다 — 사용자에게 건네는 안내문은 [STANDALONE_UPDATE_7.3.5.md](STANDALONE_UPDATE_7.3.5.md). **서버를 올리고 확인(A ~ D)을 마친 뒤에만 건넨다**(아래 I).

## 무엇이 바뀌나

### 인트라넷 — 이관 화면과 설치본의 이관 읽기만

설정 › "이 PC의 로컬 환자 데이터를 서버로 이전"(로컬 데이터 서버 마이그레이션)만 달라진다. 그 밖의 화면·EMR 연동·자동 업데이트·감사 기록은 7.3.4와 같다(설치본의 EMR 쪽 코드는 7.3.4와 같다).

| 변화 | 내용 |
|---|---|
| 옛 설치본에서는 이관을 시작하지 않음 | 서버 화면은 설치본이 새 이관 읽기를 갖췄는지 보고, 7.3.4 이하 설치본이면 "이 PC의 설치본이 오래되어 로컬 데이터를 안전하게 읽을 수 없습니다. 설치본을 업데이트한 뒤 다시 시도해 주세요."를 보인다 — 셸의 확인 창·로컬 데이터 읽기·서버 전송이 모두 일어나지 않는다. **서버를 올린 뒤 그 PC의 설치본이 7.3.5가 되기 전까지 그 PC에서는 이관만 막힌다**(다른 기능은 그대로). |
| 암호화된 독립형 데이터도 읽음 | 7.3.5 설치본은 독립형 7.3.5가 암호화해 둔 데이터도 읽어 서버로 보낸다(같은 PC · 같은 Windows 사용자에서). |
| 하나라도 읽지 못하면 전체를 멈춤 | 올릴 파일 가운데 하나라도 읽지 못하면 일부만 보내지 않고 전체를 멈추며, 어떤 파일 때문인지(종류 · 이름 · 사유) 화면에 보인다. |
| 올릴 것이 없으면 | "이관할 데이터가 없습니다"(서버를 부르지 않는다 — "완료"와 구분). |

### 독립형 설치본

독립형의 저장본(환자 데이터·설정·사용자 프리셋)과 AI API 키를 Windows 사용자 계정에 묶인 암호화로 저장한다. 첫 실행 때 옛 데이터를 옮기고(원본은 14일 보관), 비밀번호 백업 파일의 내보내기·가져오기·되돌리기와 설정 화면의 저장 보안·백업이 생겼다. **되돌려 설치하면 데이터가 보이지 않는다** — 자세한 것은 안내문과 [STANDALONE_DATA_GUIDE.md](STANDALONE_DATA_GUIDE.md), 유지보수 설명은 [STANDALONE_STORAGE.md](STANDALONE_STORAGE.md).

## 예상 시간

- **서버**: 1분 안팎(정지 → `migrate`(변경 0) → 앱 기동). 폴더가 바뀌므로 postgres를 뺀 컨테이너(app·migrate·backup·backup-monitor·partition·caddy)가 다시 만들어진다 — postgres는 그대로(리허설의 `up -d --dry-run`). 리허설에서 컨테이너 생성부터 app healthy까지 약 16초였다(검증 스택은 내렸다 올리는 방식이라 이미지 로드를 포함해 62초).
- **PC마다**: 자동 업데이트는 PC마다 설치 파일 전체(약 135 MB)를 받는다(차등 내려받기는 전체 내려받기로 바뀐다 — 7.3.4 안내서 "예상 시간"). 리허설 PC(서버와 같은 PC)에서는 확인부터 내려받기 끝까지 약 2.5초, 7.3.5로 다시 떠서 확인하기까지 약 30초(설치 확인 창에서 "지금 설치"를 누르기까지 포함)였다 — 실제 PC는 망 속도에 따라 길어진다.
- **스위치를 켜면 여러 PC가 한꺼번에 받으므로 사용이 적은 시간에 켠다.**

---

## 배포 전 점검 (개발 PC)

### 1) 빌드·서명·패키지 — 서명 키가 있는 PC에서 사용자가 직접

설치본 두 종류는 **버전 범프 커밋(#602 머지 커밋)에서 한 번만** 빌드했다. 그 뒤 `main`에는 문서만 들어갔고, 최종 패키지는 리허설한 그 설치 파일을 그대로 담는다(파일 해시로 확인). 처음부터 다시 만들 때의 명령:

```powershell
git fetch origin
git switch main
git pull --ff-only
npm ci
npm run check:full                       # 전 단계 PASS
npm run verify:asar                      # 두 타깃의 설치본 내용·크기 상한
npm run verify:electron-smoke            # 두 타깃 기동 스모크
npm run build:electron
node scripts/dev/store-e2e.mjs           # 독립형 저장소 끝에서 끝까지(개발 실행, 임시 데이터 폴더)
npm run electron:build:standalone        # 독립형 — release\…Standalone Setup 7.3.5.exe (latest.yml을 만들지 않는다)
npm run electron:build:intranet          # 인트라넷 — release\…Setup 7.3.5.exe + .blockmap + latest.yml
.\scripts\export-offline-package.ps1 -UpdateSigningKey "<서명 키 파일 경로>"   # 키에 암호가 있으면 먼저 $env:WR_UPDATE_SIGNING_PASSPHRASE
# → release\wr-evaluation-unified-7.3.5-intranet(.zip)
```

- **독립형을 먼저, 인트라넷을 나중에** 빌드한다 — 두 빌드가 `release\win-unpacked`를 같이 쓰고, `release\latest.yml`은 인트라넷 빌드가 만든다.
- 키 경로와 암호는 자기 터미널에서만 다룬다(문서·대화에 남기지 않는다). export는 설치 파일을 다시 빌드하지 않는다 — 서버 이미지는 export 때마다 빌드된다.
- `release-manifest.json`: `version` 7.3.5, `gitCommit`이 패키지를 만든 커밋, 이미지 3종 7.3.5 태그, `electronInstaller.included`·`sha512Verified`·`updateFeedSigned`가 `true`. 서명은 `node scripts/sign-update-feed.mjs --verify --dir <패키지>\updates --channel latest`로 다시 확인한다(소스가 있는 PC에서).
- **이번 패키지는 서버 이미지와 `updates\` 4종을 모두 운영에 쓴다.** 독립형 설치 파일은 패키지에 들어가지 않는다 — `release\`의 `… Standalone Setup 7.3.5.exe`를 따로 전달한다.

### 2) 리허설 결과

검증 스택(서버 7.3.3 + 7.3.4 피드 + 스위치 켜짐 — 운영과 같은 상태)과 이 PC의 인트라넷 7.3.4 설치본으로 아래 절차를 그대로 돌렸다. 결과는 맨 아래 "사전 검증한 것".

| # | 무엇을 | 결과 |
|---|---|---|
| R0 | 출발 상태 | 서버 7.3.3 + 7.3.4 피드 + 스위치 켜짐(BOM 없이) |
| R1 | 사전 준비 2 · 절차 0 · A · B 그대로 | 스위치 끄기 → 404, 새 폴더에 설치 파일·blockmap만(스위치 파일 없음), 7.3.3 → 7.3.5 · migrate 변경 0 · 42행, 피드 7.3.5·서명 응답, 계정 전환·환자 동기화·EMR 감사 시나리오 19/19 · 13·0·2 · 31/31 |
| V4 | 인트라넷 7.3.5(설치하지 않고, 임시 데이터 폴더) | 로그인 화면, 새 이관 읽기 형식, 스위치가 없으면 업데이트를 확인하지 않음 |
| R2 | 7.3.4 설치본 + 새 서버 화면 | 이관이 "설치본을 업데이트한 뒤 다시 시도해 주세요"로 막힘 — 셸 확인 창·읽기·전송 없음, 환자 추가·저장은 정상 |
| R3 | 7.3.4 → 7.3.5 자동 업데이트(아래 F) | 설치 확인 창 → 설치 → 7.3.5로 다시 뜸, 장치 키 그대로, 로그인, 이관 확인 창까지 보고 취소 |
| R4 | 독립형 7.3.5가 암호화한 데이터 → 인트라넷 7.3.5 이관(임시 데이터 폴더) | 환자·프리셋이 원본과 같게 올라감, AI 키는 올라가지 않음, 항목 하나를 깨뜨리면 전체가 막히고 전송 0 · 막힌 항목이 화면에 보임 |
| R5 | 되돌리기(아래 "롤백 절차") | 서버 7.3.3 왕복(각 11초, postgres 재생성 없음, DB 그대로), 인트라넷 설치본 7.3.4 재설치 뒤 같은 장치로 인식·다시 올라가지 않음 |
| R6 | 독립형 7.3.5 설치(이 PC의 실제 데이터) → 인트라넷 7.3.5 재설치 | 아래 "사전 검증한 것" |

### 3) 설치본 점검 (사람이 직접)

- **Win7 EMR PC(시범) — 이것이 스위치를 켜는 조건이다**: 아래 E.
- 독립형은 첫 전달 PC에서 안내문 5의 확인을 받는다.

---

## 사전 준비 (운영 서버)

### 0) 현재 상태 (읽기 전용)

```powershell
docker ps --filter "name=wr-prod-app-1" --format "{{.Image}} {{.Status}}"   # → wr-app-server:7.3.3 … (healthy)
$installDir = (docker inspect wr-prod-app-1 --format '{{json .Config.Labels}}' | ConvertFrom-Json).'com.docker.compose.project.working_dir'
$installDir                                                              # → 지금 쓰는 7.3.3 패키지 폴더(지우지 않는다)
$upd = Join-Path $installDir 'updates'
Select-String -Path "$upd\latest.yml" -Pattern '^version'               # → version: 7.3.4
Test-Path "$upd\update-policy.json"                                     # → True면 스위치가 켜져 있다(절차 0에서 끈다)
docker exec wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -tAc "select count(*), max(filename) from schema_migrations"   # → 42|0042_queue_namespace.sql
docker images wr-app-server --format "{{.Tag}}"                          # → 7.3.3 이 있다(되돌리기에 쓴다)
```

7.3.2에 머문 PC가 있는지(로그인할 때의 설치본 버전 — 최근 7일):

```powershell
docker exec wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -c "select substring(user_agent from 'wr-evaluation-unified/[0-9.]+') as shell, count(distinct user_id) as users, max(created_at) as last_login from sessions where created_at > now() - interval '7 days' and user_agent like '%wr-evaluation-unified/%' group by 1 order by 1"
```

7.3.2에 머문 PC는 F에서 7.3.5로 바로 올라간다(아래 "알려진 함정·한계").

### 1) 패키지 이송·무결성 검증

- `wr-evaluation-unified-7.3.5-intranet.zip`을 서버로 복사해 압축을 푼다(예: `C:\wr\wr-evaluation-unified-7.3.5-intranet`). **7.3.3 폴더는 지우지 않는다**(되돌리기와 피드 사본에 쓴다).
- zip을 옮긴 뒤 개발 PC에서 받은 SHA256 값과 같은지 본다: `Get-FileHash <zip 경로> -Algorithm SHA256`.
- 압축을 푼 폴더에서 무결성을 검증한다:

```powershell
$pkg = 'C:\wr\wr-evaluation-unified-7.3.5-intranet'      # 압축을 푼 폴더
$utf8 = New-Object System.Text.UTF8Encoding $false
$lines = [System.IO.File]::ReadAllLines("$pkg\SHA256SUMS", $utf8)
foreach ($line in $lines) {
  if (-not $line) { continue }
  $h, $f = ($line -split '  ', 2)
  $actual = (Get-FileHash -LiteralPath (Join-Path $pkg $f) -Algorithm SHA256).Hash.ToLower()
  if ($actual -ne $h.ToLower()) { Write-Warning "MISMATCH: $f" }
}
Write-Host "Verified $($lines.Count) files"     # MISMATCH 경고가 없어야 한다
Select-String -Path "$pkg\updates\latest.yml" -Pattern '^version'       # → version: 7.3.5
Test-Path "$pkg\updates\update-policy.json"                             # → False (패키지에는 스위치 파일이 없다)
```

- `release-manifest.json`의 `version`이 7.3.5, 이미지 3종이 7.3.5 태그, `electronInstaller.updateFeedSigned`가 `true`인지 본다.

### 2) 지금의 피드 사본 (급히 멈추기·되돌리기용 — 반드시)

```powershell
$keep = Join-Path $installDir 'feed-backup-7.3.4'        # updates\ 밖에 둔다(서버가 내주지 않게)
New-Item -ItemType Directory -Force $keep | Out-Null
Copy-Item "$upd\latest.yml", "$upd\latest.yml.sig" -Destination $keep
Get-ChildItem $keep                                       # → latest.yml·latest.yml.sig
Select-String -Path "$keep\latest.yml" -Pattern '^version'   # → version: 7.3.4
```

사본은 7.3.3 폴더 안의 `feed-backup-7.3.4`에 남는다. 다른 PowerShell 창에서 쓸 때는 `$keep`에 그 경로를 다시 넣는다.

### 3) 업데이트 직전 DB 백업(권장)

백업 시간대(한국 시간 02:00)를 피해 진행한다.

```powershell
docker exec wr-prod-backup-1 sh /scripts/backup.sh
docker exec wr-prod-backup-1 sh -c 'ls -lt /backups/daily | head -3'          # 방금 만든 파일 이름을 적어 둔다
```

### 4) .env.production

```
# 수정 전:   WR_VERSION=7.3.3
# 수정 후:   WR_VERSION=7.3.5
```

다른 값은 바꾸지 않는다.

---

## 업데이트 절차

서버에서 PowerShell 관리자 권한으로, **위 "사전 준비"를 실행한 같은 창에서** 이어서 한다(`$installDir`·`$upd`·`$pkg`·`$keep`을 그대로 쓴다). 명령에 한글 파일 이름을 직접 적지 않는다.

### 0. 스위치 끄기 — 켜져 있으면

```powershell
if (Test-Path "$upd\update-policy.json") { Remove-Item "$upd\update-policy.json" }
Test-Path "$upd\update-policy.json"                                     # → False
$url = 'https://<설치본이 접속하는 주소>:8443'          # 서버에서 그 이름이 풀리지 않으면 7.3.3 안내서 B-4처럼 --resolve 로 127.0.0.1 에 붙인다
curl.exe -sk -o NUL -w "%{http_code}`n" "$url/updates/update-policy.json"   # → 404
```

**스위치가 켜진 채 서버를 올리면 모든 PC가 시범 확인(E) 전에 7.3.5를 받는다.** 0단계 전에 이미 7.3.4를 받기 시작했던 7.3.2 PC는 스위치를 꺼도 7.3.4를 한 번 설치할 수 있다(해는 없다 — 아래 "알려진 함정·한계").

### A. 서버 업데이트 — **EMR 사용이 없는 시간에**

```powershell
cd $pkg
$envFile = '<운영 .env.production 절대경로>'      # 이후 모든 명령에 이 변수를 쓴다
$newUpd = Join-Path $pkg 'updates'                # 새 폴더의 updates\ — F · H · 급히 멈추기 · 롤백에서 쓴다

# 1. updates\ — 이전 폴더에서 설치 파일·blockmap만 새 폴더로 복사한다(되돌리기용 7.3.4·7.3.2 설치 파일).
#    새 패키지의 latest.yml·.sig(7.3.5)는 그대로 두고, 스위치 파일은 가져오지 않는다. 이전 폴더는 건드리지 않는다(복사).
Get-ChildItem $upd -File | Where-Object { $_.Name -like '*Setup *.exe*' -and -not (Test-Path (Join-Path .\updates $_.Name)) } | Copy-Item -Destination .\updates\ -ErrorAction Stop
Get-ChildItem .\updates                                                      # → latest.yml·.sig · 7.3.5 설치 파일·blockmap · 7.3.4·7.3.2 설치 파일(·blockmap)
Test-Path .\updates\update-policy.json                                      # → False 여야 한다(True면 멈춘다)
Select-String -Path .\updates\latest.yml -Pattern '^version'                # → version: 7.3.5
# canary 채널을 쓰고 있었다면 canary 피드와 그 설치본을 따로 옮긴다(이 명령은 canary.yml 을 옮기지 않는다).

# 2. 이미지 로드(wr-app-server / wr-backup-monitor / wr-backup 7.3.5)
.\scripts\import-images.ps1
docker images | Select-String "wr-app-server|wr-backup"                    # → 7.3.5 와 7.3.3 이 함께 보인다

# 3. 설정 확인 → 정지 → 기동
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
# 5. 통계 엔진(STATS_WORKBENCH_ENABLED=true인 경우)
docker exec wr-prod-app-1 /opt/stats-venv/bin/python /app/stats-engine/analyze.py --selfcheck   # → stats-engine selfcheck OK
# 6. 운영 설정 그대로 — 로그 크기 제한, 백업 컨테이너 시계
docker inspect wr-prod-app-1 --format '{{json .HostConfig.LogConfig}}'      # → {"Type":"json-file","Config":{"max-file":"5","max-size":"50m"}}
docker exec wr-prod-backup-1 date                                       # → … KST …
docker exec wr-prod-backup-1 crontab -l                                 # → 0 2 * * * sh /scripts/backup.sh
# 7. 설치본 피드 — 7.3.5 피드와 서명, 스위치 없음
curl.exe -sk "$url/updates/latest.yml"                                  # → version: 7.3.5 · size: 135298384
curl.exe -sk -o NUL -w "%{http_code} %{size_download}`n" "$url/updates/latest.yml.sig"   # → 200 89 안팎(base64 한 줄)
curl.exe -sk -o NUL -w "%{http_code}`n" "$url/updates/update-policy.json"   # → 404
# 8. 호스트 Caddy 상태
.\caddy-host\install-caddy-host.ps1 -Status -EnvFile $envFile
```

문제(FAIL)가 나오면 진행을 멈추고 알린다.

### C. EMR 감사 기록이 계속 들어오는지

EMR 프로그램이 있는 PC 한 대에서 **7.3.4 설치본**으로 로그인해 EMR 동작(추출 등)을 **한 번** 한다. 동작 직전 시각과 그 PC의 아이디를 적어 둔다.

```powershell
docker exec wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -c "select now() - a.created_at as ago, a.action, a.outcome, u.login_id from audit_logs a left join users u on u.id = a.actor_user_id where a.action like 'emr_%' order by a.created_at desc limit 5"
```

→ 적어 둔 시각 이후의 행이 **한 건** 생기고 아이디가 같으면 정상이다.

### D. 클라이언트

**업데이트 뒤 열려 있던 모든 화면은 새로고침(F5)하고, 설치본은 한 번 종료했다가 다시 실행한다.** 이때부터 7.3.4 설치본에서는 이관이 "설치본을 업데이트한 뒤 다시 시도해 주세요"로 막힌다(F 뒤 풀린다).

### E. 시범 PC(Win7 EMR PC 한 대) 수동 설치 — **통과 전에는 F로 가지 않는다**

1. 설치 파일(`… Setup 7.3.5.exe` — 패키지의 `electron\` 또는 `updates\`)을 PC로 옮긴다.
2. 설치본을 닫고(작업 관리자에 남은 것이 없게) 설치 파일을 실행한다. **설치 범위는 예전과 같게**. 7.3.4 위에 덮어 설치하며 데이터 폴더는 그대로 남는다.
3. 실행 → 로그인 → 도움말 > 버전 정보 7.3.5.
4. EMR **직접입력 한 번 · 진료기록 추출 한 번** — 결과·문구가 7.3.4와 같다(설치본의 EMR 쪽 코드는 7.3.4와 같다). 감사 로그에 그 기록이 로그인한 사용자와 발생 시각으로 들어왔는지 C의 명령으로 본다.
5. 설정 › "이 PC의 로컬 환자 데이터를 서버로 이전" → [마이그레이션 시작] → **셸의 확인 창('로컬 데이터 마이그레이션')이 뜨는지 보고 "취소"** 한다(그 PC에 로컬 데이터가 없으면 확인 창 뒤 "이관할 데이터가 없습니다"가 나올 수 있다). 실제 이관이 필요한 PC는 담당자가 따로 진행한다.
6. 설치본을 한 번 더 실행해 기존 창이 앞으로 오는지 본다.

### F. 스위치 켜기 — 사용이 적은 시간에

**새 폴더의 `updates\`에 쓴다** — 위 0에서 쓴 `$upd`는 옛 폴더다. 옛 폴더에 쓰면 아무 표시 없이 켜지지 않는다. **파일은 BOM 없이 쓴다**(BOM이 붙으면 아무 표시 없이 꺼짐으로 읽힌다 — 7.3.4 안내서 D).

```powershell
$cur = (docker inspect wr-prod-app-1 --format '{{json .Config.Labels}}' | ConvertFrom-Json).'com.docker.compose.project.working_dir'
$cur                                                                     # → 7.3.5 패키지 폴더여야 한다
$newUpd = Join-Path $cur 'updates'
[System.IO.File]::WriteAllText("$newUpd\update-policy.json", '{"enabled":true,"channels":["latest"]}')
Get-Content "$newUpd\update-policy.json"                                # → {"enabled":true,"channels":["latest"]}
curl.exe -sk "$url/updates/update-policy.json"                          # → 같은 내용
```

**켠 뒤 확인** — 시범 PC의 설치본을 끝냈다가 다시 실행하고, 그 PC에서:

```powershell
Get-Content "$env:APPDATA\wr-evaluation-unified\updater.log" | Select-Object -Last 3     # Windows 7 기본 PowerShell 2.0에서도 된다
```

→ 방금 시각의 `[updater] checking-for-update`와 `[updater] update-not-available`(시범 PC는 이미 7.3.5)이 있어야 한다. 새 줄이 없으면 스위치가 꺼진 것으로 읽히고 있다 — 경로·내용·BOM을 다시 본다.

- 모든 PC가 설치본을 시작할 때 바로, 켜 둔 동안에는 4시간마다 확인한다. 받기가 끝나면 **"업데이트 준비됨 — 업데이트가 준비되었습니다. 지금 설치하시겠습니까?"**(단추 나중에 / 지금 설치) 창이 뜬다. "지금 설치"를 누르면 프로그램이 재시작되며 7.3.5로 뜬다(다시 로그인).

### G. 진행 확인 — 며칠 두는 것을 기본으로

- PC마다 도움말 > 버전 정보가 7.3.5인지.
- 보조 수단 — 사전 준비 0의 User-Agent 조회(`wr-evaluation-unified/7.3.5`). 세션을 만들 때의 값이라 업데이트 전에 로그인해 둔 세션은 예전 버전으로 남는다.
- 설치 확인 창에서 "나중에"를 고른 PC는 도움말의 "업데이트 설치 (재시작)"를 누를 때까지 예전 버전에 머문다(끝낼 때 저절로 설치하지 않는다).

### H. 스위치 끄기 — 다 받은 뒤

```powershell
if (Test-Path "$newUpd\update-policy.json") { Remove-Item "$newUpd\update-policy.json" }
Test-Path "$newUpd\update-policy.json"                     # → False
```

### 경로 다시 구하기 — 급히 멈추기·롤백 전에

아래 "급히 멈추기"와 "롤백 절차"는 `$newUpd`(새 폴더의 `updates\`) · `$keep`(피드 사본) · `$pkg` · `$envFile`을 쓴다. **다른 PowerShell 창에서 하거나, E가 실패해 F 전에 되돌릴 때는 먼저 이것을 실행한다**(변수가 비어 있으면 명령이 드라이브 맨 위 폴더를 가리킨다):

```powershell
$cur = (docker inspect wr-prod-app-1 --format '{{json .Config.Labels}}' | ConvertFrom-Json).'com.docker.compose.project.working_dir'
$cur                                                                     # → 7.3.5 패키지 폴더(서버를 7.3.3으로 되돌린 뒤에도 같은 폴더)
$pkg = $cur
$newUpd = Join-Path $cur 'updates'
$keep = '<7.3.3 패키지 폴더>\feed-backup-7.3.4'                           # 사전 준비 2의 사본
$envFile = '<운영 .env.production 절대경로>'
Test-Path "$newUpd\latest.yml"; Test-Path "$keep\latest.yml"             # → True · True (하나라도 False면 멈춘다)
```

### 급히 멈추기 — F 뒤에 문제가 드러났을 때

순서는 7.3.4 안내서 "급히 멈추기"와 같다. 명령은 새 폴더의 `updates\`(`$newUpd`)와 사본 `$keep`(7.3.3 폴더의 `feed-backup-7.3.4`)으로 쓴다.

1. **스위치 끄기**(H).
2. **피드를 7.3.4로 되돌려 놓기** — 내려받기를 아직 시작하지 않은 PC는 여기서 멈춘다:

   ```powershell
   Copy-Item "$keep\latest.yml.sig" "$newUpd\latest.yml.sig.new"; Copy-Item "$keep\latest.yml" "$newUpd\latest.yml.new"
   Move-Item -Force "$newUpd\latest.yml.sig.new" "$newUpd\latest.yml.sig"; Move-Item -Force "$newUpd\latest.yml.new" "$newUpd\latest.yml"
   Select-String -Path "$newUpd\latest.yml" -Pattern '^version'            # → version: 7.3.4
   ```

   7.3.4 설치 파일은 A-1에서 새 폴더로 복사해 두었다.
3. **내려받는 중이거나 이미 내려받은 PC**: 설치 확인 창이 지금 떠 있거나 앞으로 뜨면 **"나중에"** 를 누르고 설치본을 완전히 끝냈다가 다시 실행하도록 알린다.
4. **이미 7.3.5로 올라간 PC**: 아래 "롤백 절차 — 인트라넷 설치본".

### I. 독립형 전달 — A ~ D가 끝난 뒤에만

- 독립형 설치본(`… Standalone Setup 7.3.5.exe`)과 [STANDALONE_UPDATE_7.3.5.md](STANDALONE_UPDATE_7.3.5.md)를 함께 전달한다(연락처는 전달하는 사람이 덧붙인다). 스위치 단계(F ~ H)와는 무관하다.
- **첫 실행에서 데이터가 암호화로 옮겨지고, 예전 버전으로 되돌려 설치하면 데이터가 보이지 않는다.** 안내문의 "설치하기 전에 데이터 폴더 복사"를 꼭 지키게 한다.
- 독립형 설치 파일은 인트라넷 설치본을 쓰는 PC에 설치하지 않는다(설치하면 그 PC의 인트라넷 설치본이 독립형으로 바뀐다).

---

## 검증 시나리오

| 시나리오 | 기대 결과 |
|---|---|
| 서버를 올린 뒤 7.3.4 설치본으로 로그인 · 환자 열기 · 저장 | 7.3.3 때와 같다 |
| 7.3.4 설치본에서 이관 | "설치본을 업데이트한 뒤 다시 시도해 주세요" — 확인 창·전송 없음 |
| 시범 PC 7.3.5 수동 설치 → 로그인 → EMR 직접입력·추출 | 결과·문구가 7.3.4와 같고 감사 로그에 한 건씩 |
| 7.3.5 설치본에서 이관 | 셸의 확인 창('로컬 데이터 마이그레이션') → 취소 |
| 스위치를 켠 뒤 다른 PC 재시작 | 설치 확인 창 → 지금 설치 → 7.3.5로 다시 뜸, 다시 로그인 |
| 독립형 7.3.5 첫 실행 | 예전 저장 목록 그대로, 백업 안내 한 번 |

## 롤백 절차

### 서버 → 7.3.3 (DB 복원 없음)

위 "경로 다시 구하기"로 변수를 확인한 뒤, **먼저 스위치가 꺼졌는지 확인한다**(`Test-Path "$newUpd\update-policy.json"` → False). 7.3.5와 7.3.3은 DB·compose가 같다. **7.3.5 폴더를 그대로 두고** 이미지만 7.3.3으로 돌린다.

```powershell
cd $pkg                                                                    # 7.3.5 폴더
docker images wr-app-server --format "{{.Tag}}"                           # → 7.3.3 이 보이면 다음 줄로(없을 때만 7.3.3 폴더의 이미지를 로드: .\scripts\import-images.ps1 -ImagesPath <7.3.3 폴더>\images\wr-images.tar)
# .env.production: WR_VERSION=7.3.5 → 7.3.3
docker compose -p wr-prod --env-file $envFile -f docker-compose.yml -f docker-compose.prod.yml --profile backup up -d
docker ps --filter "name=wr-prod-app-1" --format "{{.Image}} {{.Status}}"    # → wr-app-server:7.3.3 … (healthy)
docker exec wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -tAc "select count(*) from schema_migrations"   # → 42
```

- 되돌린 뒤 열려 있던 모든 화면을 새로고침하고 설치본을 다시 실행한다.
- **서버만 되돌리면 7.3.5 설치본의 이관은 서버 화면이 옛것이라 막히지 않고 "완료 0명"처럼 끝날 수 있다**(로컬 데이터는 그대로 — 서버를 다시 7.3.5로 올린 뒤 다시 하면 된다). 되돌린 동안에는 이관을 하지 않는다.
- 피드는 7.3.5 폴더의 것(7.3.5)이 그대로 나간다 — 스위치가 꺼져 있으면 어떤 PC도 받지 않는다.
- 다시 7.3.5로 올릴 때는 `WR_VERSION=7.3.5`로 고치고 `up -d`만 하면 된다.
- 리허설 결과: 7.3.5 폴더에서 `WR_VERSION`만 바꿔 `up -d` → 11초 뒤 정상 응답, app·migrate·backup-monitor만 다시 만들어지고 postgres·caddy는 그대로, migrate 변경 0 · 42행 · 데이터 그대로, 계정 전환 시나리오 19/19. 다시 7.3.5로 올릴 때도 11초. 그때 피드는 7.3.5 패키지의 `electron\`에 있는 `latest.yml`·`.sig`로 "급히 멈추기 2"와 같은 방법으로 바꿔 끼운다(되돌린 동안 7.3.4로 바꿨다면).

### 인트라넷 설치본 → 7.3.4

0. 위 "경로 다시 구하기"로 변수를 확인한다(E가 실패해 F 전에 되돌릴 때도).
1. **스위치 끄기**(H) — 켠 채 두면 다시 올라간다.
2. **피드를 7.3.4로**(위 "급히 멈추기" 2의 명령).
3. 되돌릴 PC에서 설치본을 끝내고 **7.3.4 설치 파일로 다시 설치**한다(7.3.5 폴더의 `updates\`에 A-1에서 복사해 둔 것, 또는 7.3.4 패키지의 `electron\`).
4. 7.3.5가 쓴 인트라넷 데이터 폴더(장치 파일·감사 대기열·설정)를 7.3.4가 그대로 읽는다 — 로그인하면 같은 장치로 인식된다. (리허설: 7.3.4 재설치 뒤 로그인할 때 같은 장치로 인식되고 장치 키 파일이 그대로였으며, 스위치가 없어 다시 올라가지 않았다.)

### 독립형 → 7.3.4

안내문 [STANDALONE_UPDATE_7.3.5.md](STANDALONE_UPDATE_7.3.5.md) 6의 "예전 버전으로 돌아가야 할 때" — 지금 데이터 폴더를 다른 이름으로 바꿔 두고(사본과 합치지 않는다) 설치 전에 복사해 둔 폴더를 제자리에 놓은 뒤 7.3.4를 설치한다. 7.3.5에서 새로 저장한 것은 사본에 없다. **이 절차는 리허설하지 않았다.**

## 알려진 함정·한계

- **서버를 올린 뒤 설치본이 올라가기 전의 이관 막힘**: 7.3.4 이하 설치본에서는 이관이 막힌다(다른 기능은 그대로). 시범 확인 뒤 스위치를 바로 켠다.
- **7.3.2에 머문 PC**는 F에서 7.3.5로 바로 올라간다(7.3.4를 거치지 않는다 — 7.3.2 → 7.3.5 경로는 리허설하지 않았다. 7.3.2 → 7.3.4는 지난 릴리스에서 확인).
- **0단계 전에 7.3.4를 받던 7.3.2 PC**: 스위치를 꺼도, 끄기 전에 내려받기를 시작했거나 받아 둔 PC는 7.3.4를 설치할 수 있다(설치 확인 창에서 "지금 설치"를 누르면). 해는 없고 F에서 한 번 더 올라갈 뿐이다.
- **스위치 파일의 BOM**: 7.3.4 안내서 D. 메모장으로 고칠 때도 "UTF-8(BOM 없음)"으로 저장해야 한다.
- **스위치 파일의 자리**: 서버 폴더를 옮긴 뒤에는 새 폴더의 `updates\`에 둔다(F). 옛 폴더에 쓰면 켜지지 않는다.
- **`SHA256SUMS` 대조가 어긋남(정상)**: A-1에서 옛 설치 파일을 복사한 뒤에는 새 폴더의 `updates\` 목록이 `SHA256SUMS`와 다르다 — 더한 파일이므로 정상이다.
- **독립형은 되돌리기 어렵다**: 되돌려 설치하면 데이터가 보이지 않는다(안내문 6). 백업 비밀번호를 잊으면 그 백업은 복구할 수 없다.
- **독립형 저장소의 알려진 한계**: [STANDALONE_STORAGE.md](STANDALONE_STORAGE.md) "알려진 한계".

---

## 사전 검증한 것 / 확인하지 못한 것

> 2026-12-05, 개발 PC — 검증 스택 `wr-verify`(Docker Caddy 모드). 설치본은 버전 범프(#601)와 감사 허용 목록(#602) 뒤의 `main` 커밋 `f1a0220`에서 빌드했고, 서명은 사용자가 자기 터미널에서 했다. 최종 패키지는 이 문서가 들어간 `main` 커밋에서 같은 설치 파일로 만든다(`release-manifest.json`의 `gitCommit`).

### 사전 검증한 것

- **코드 수준**(`f1a0220`): `npm run check:full` 18단계 전부 통과(실DB 통합 테스트·운영 버전 pytest·의존성 감사·gitleaks), `npm run verify:asar`(독립형 13.57 MB · 인트라넷 6.71 MB, 상한 16 / 8 MiB), `npm run verify:electron-smoke`(두 타깃), 독립형 저장소 끝에서 끝까지(`scripts/dev/store-e2e.mjs` — 옛 데이터 이전 · 이전 도중 강제 종료 세 시점(시작 전 · 옮기는 중 · 정본 전환 뒤)에서 잃은 것 0 · 개발 실행 보호 · 백업 가져오기 뒤 쓰기 열림 · 세대 고르기). 7.3.3 대비 서버·`packages/`·`shared/`·compose·마이그레이션 차이 없음.
- **설치 파일**: 인트라넷 `… Setup 7.3.5.exe` 135,298,384 B · SHA-256 `918c45829e3a977686d22b63a914dbc48e6c8c30a7a6653b840e3f92d5609d07`(7.3.4 대비 +145,875 B), 독립형 `… Standalone Setup 7.3.5.exe` 146,109,969 B · SHA-256 `8af5d76b81977e4447375fac3fdb41fa22f9533e97e4c4ef15849d41431df9b2`. 독립형 빌드는 `latest.yml`을 만들지 않는다.
- **풀린 설치본으로(설치하지 않고, 임시 데이터 폴더로)**: 두 타깃 x64·ia32의 설치본 내용 검사(금지 0, 빌드 종류가 타깃과 같음) · 독립형 기동(preload가 기준과 같음, 글꼴이 설치본 안에서 실림, 설정의 저장 보안·백업 구역) · **7.3.4 모양의 합성 데이터 → 암호화로 이전**(본문이 원본과 같음, 보관 폴더, 저장 목록에 보임) · **백업 왕복**(내보내기 → 열쇠가 다른 프로필에서 가져오기 → 본문 대조 → 되돌리기 — 세대 전환마다 화면이 한 번 다시 불러와짐, 데이터 폴더 안으로 내보내기는 거부) · 두 번 실행(두 타깃). 이 PC의 설치본 데이터 폴더는 이 단계에서 바뀌지 않았다(기동 전후 비교).
- **서명**: `sign-update-feed.mjs --verify` 성공, `verify-update-artifacts.mjs --require-signature`(sha512·서명).
- **리허설**(위 표, 이 PC의 인트라넷 7.3.4 설치본 — 화면 조작은 사람이, 로그·서버 기록 대조는 도구가):
  - R0 ~ R1: 위 사전 준비 2 · 절차 0 · A · B 그대로. 스위치를 끈 뒤 `/updates/update-policy.json` 404, 새 폴더 `updates\`에는 7.3.5 피드와 7.3.2·7.3.4·7.3.5 설치 파일·blockmap만(스위치 파일 없음). `migrate` 변경 0 · `schema_migrations` 42행(체크섬 빈 행 0) · health(앱 안 · 루프백 · 8443) · 통계 selfcheck · 로그 옵션 · 피드 7.3.5와 `.sig` · 계정 전환 시나리오 19/19 · 환자 동기화 시나리오 통과 13 · 실패 0 · EMR 감사 시나리오(옛 설치본 사본 + 현재 설치본 코드) 31/31.
  - V4 · R2: 인트라넷 7.3.5는 새 이관 읽기 형식을 알린다. 7.3.4 설치본(새 서버 화면)에서 이관을 누르면 위 "무엇이 바뀌나"의 안내가 뜨고 셸의 확인 창·로컬 데이터 읽기·서버 전송이 모두 없다. 환자 추가·저장은 정상.
  - R3: 스위치를 새 폴더에 켜고(F의 명령) 7.3.4 실행 → `updater.log` `update-available: 7.3.5` → 약 2.5초 뒤 `update-downloaded: 7.3.5`(거부 줄 없음) → 설치 확인 창 → 지금 설치 → 7.3.5가 다시 떠 `update-not-available` → 로그인(세션 User-Agent `wr-evaluation-unified/7.3.5`, 같은 장치). 장치 키 그대로. 이관 → 셸 확인 창 '로컬 데이터 마이그레이션' → 취소(서버 전송 없음). 그 뒤 스위치 끔(H).
  - R4: 독립형 7.3.5가 암호화한 합성 데이터를 같은 프로필에서 인트라넷 7.3.5가 읽어 이관 — 셸 확인 창 "이 PC의 로컬 환자 데이터를 서버 이전 목적으로 읽습니다." → 환자 3명·프리셋 1개 등록, 본문이 원본과 같음(두 설치본 사이의 복호화), AI 키는 서버 어디에도 없음. 정본 파일 하나를 깨뜨리면 "확인이 필요한 로컬 항목이 1개 있어 서버로 보내지 않았습니다(일부만 보내지 않습니다)." 와 항목(환자 · id · 풀지 못함)이 보이고 환자·프리셋 전송 0.
  - R5: 위 "롤백 절차" 그대로 — 서버 7.3.3 왕복, 인트라넷 7.3.4 재설치(같은 장치, 다시 올라가지 않음), 다시 7.3.5로 올린 뒤 EMR 감사 시나리오 31/31.
  - R6: 이 PC에 독립형 7.3.5 설치(인트라넷 설치본이 바뀜, 실제 데이터 폴더를 먼저 통째로 복사해 둠) → 기존 저장 목록 그대로 · 환자 열기·저장 · 백업 만들기(데이터 폴더 밖) → 가져오기 → 되돌리기 뒤 목록 그대로 · 실제 키로 AI 1회(입력란 "저장됨") · 백업 안내와 설정의 저장 보안·백업 문구 확인(고칠 것 없음) → AI 키 지움 → 인트라넷 7.3.5 재설치 → 로그인, 같은 장치로 인식.
  - 실행 뒤 검증 DB의 기관·사용자·환자·장치 수가 시작 때와 같다(시험 기관은 매번 지웠다). 7.3.3 · 7.3.4 패키지 zip은 바뀌지 않았다.

### 확인하지 못한 것

- 다른 Windows 계정·다른 PC에서 백업 가져오기의 실제 화면(서로 다른 열쇠의 프로필 사이 왕복은 자동으로 확인했다).
- Windows 7에서 독립형(저장·열기 창, 백업 비밀번호의 키 유도 시간) · 독립형으로 EMR 실기기.
- 원래 열쇠로 되돌리기의 드문 경우 실측 3건(로드맵 "구간 B 마감"의 1 ~ 3).
- USB(FAT32 · exFAT)로 내보내기 · 가져오기 도중 강제 종료 뒤의 실제 화면 · 절전에서 돌아온 뒤의 판정 · 실제 재부팅 뒤 14일 삭제.
- 독립형을 7.3.4로 되돌렸을 때의 실제 화면(안내문 6).
- 7.3.2 → 7.3.5 자동 업데이트 · Windows 7에서의 자동 업데이트 · 실제 망에서의 내려받기 시간.
- EMR 실기기(시범 PC E에서 처음 본다).
- 호스트 Caddy(host 모드) 경로 — 검증 스택은 Docker Caddy 모드다.
