# v7.3.4 설치본 업데이트 절차 (서버는 7.3.3 그대로)

이미 서버 7.3.3과 인트라넷 설치본 7.3.2가 운영 중인 환경에서 **인트라넷 설치본(Electron 셸)만** 7.3.4로 올리는 절차. 형식은 [UPDATE_7.3.2.md](UPDATE_7.3.2.md)(설치본을 함께 낸 마지막 릴리스)를 따르되 서버 절을 뺐다.

> **설치본 릴리스다 — 서버 재시작·DB 변경·마이그레이션이 없다.** 도는 7.3.3 서버의 `updates\` 폴더에 인트라넷 설치본 파일 4종(설치 파일·`.blockmap`·`latest.yml`·`latest.yml.sig`)만 넣는다. 서버는 이 폴더를 읽기 전용으로 그대로 내주므로 다시 띄우지 않는다.
>
> **전제**: 서버 7.3.3 · 인트라넷 설치본 7.3.2 · 자동 업데이트 스위치(`updates\update-policy.json`) 꺼짐.
>
> 오프라인 패키지 `wr-evaluation-unified-7.3.4-intranet`은 표준 도구로 전체를 만들었다(서명·검증·매니페스트를 그대로 쓰려고). **패키지 안의 서버 이미지 7.3.4는 7.3.3과 기능이 같고 이번에는 배포하지 않는다** — 운영에는 패키지의 `updates\`만 쓴다. 그래서 서버 화면의 버전 표기는 7.3.3으로 남고, 설치본의 도움말 > 버전 정보와 공개 웹은 7.3.4로 보인다(화면은 같다). 다음 서버 업데이트는 R3b(예정 7.3.5)다.
>
> **독립형 설치본**은 자동 업데이트가 없어 따로 전달한다 — 사용자에게 건네는 안내문은 [STANDALONE_UPDATE_7.3.4.md](STANDALONE_UPDATE_7.3.4.md), 운영자가 알 것은 아래 "독립형".

## 무엇이 바뀌나

**화면은 그대로다**(인트라넷 설치본은 서버 7.3.3의 화면을 그대로 띄운다). 바뀌는 것은 설치본 자체의 동작 다섯 가지다(`docs/REFACTORING_ROADMAP.md` Phase 3 구간 A).

| 변화 | 내용 |
|---|---|
| 두 번 실행하면 기존 창이 앞으로 | 설치본이 이미 실행 중일 때 다시 실행하면 새 창이 뜨지 않고 기존 창이 앞으로 온다(최소화돼 있으면 복원). 같은 PC에서 설치본 창을 두 개 띄울 수 없다. |
| EMR 연동 프로그램에 환자 정보를 넘기는 방식 | EMR 직접입력·진료기록 추출 때 설치본이 EMR 연동 프로그램에 환자 정보를 넘기는 방식이 바뀌었다. 임시 폴더에 EMR 관련 파일이 남지 않는다. **결과와 화면 문구는 7.3.2와 같다.** |
| 감사 기록 재전송 | 서버가 재전송을 오래 늦추라고 해도 30분 뒤에는 다시 보낸다. 대기열 파일 쓰기가 더 안전해졌다(교체 직전 잠금 재확인·디스크 동기화). 대기열 파일 형식은 그대로다. |
| 설치 파일의 빌드 종류만 따른다 | 설치본은 설치 파일에 들어 있는 빌드 종류(인트라넷/독립형)만 따른다. 그 정보가 없는 설치본은 "설치 파일 오류" 창을 띄우고 끝난다(정상 빌드에서는 나오지 않는다). |
| 설치·업데이트 파일이 작아짐 | 인트라넷 설치 파일 148.65 MB(7.3.2) → **135.15 MB**(설치본에 실리는 앱 내용 약 31.6 MB → 6.4 MB). 동작은 같다. |

## 예상 시간

- **서버**: 중단 없음.
- **PC마다**: 자동 업데이트는 **PC마다 설치 파일 전체(약 135 MB)를 받는다** — 차등 내려받기(blockmap)는 서버가 여러 구간 요청에 전체 파일로 답해 전체 내려받기로 바뀐다(리허설에서 확인). 리허설 PC(서버와 같은 PC)에서는 내려받기 약 3초, 설치 확인 창에서 "지금 설치"를 누른 뒤 다시 뜨기까지 30초 안쪽이었다 — 실제 PC는 망 속도에 따라 길어진다. **스위치를 켜면 여러 PC가 한꺼번에 받으므로 사용이 적은 시간에 켠다.**
- 수동 설치는 PC마다 설치하는 동안만.

---

## 배포 전 점검 (개발 PC)

### 1) 빌드·서명·패키지 — 서명 키가 있는 PC에서 사용자가 직접

설치본은 **버전 범프 커밋(#571 머지 커밋)에서 한 번만** 빌드했다. 그 뒤 `main`에는 문서만 들어갔고, 최종 패키지는 리허설한 그 설치 파일을 그대로 담는다(파일 해시로 확인). 처음부터 다시 만들 때의 명령:

```powershell
git fetch origin
git switch main
git pull --ff-only
npm ci
npm run check:full                       # 전 단계 PASS
npm run verify:asar                      # 두 타깃의 설치본 내용·크기 상한
npm run verify:electron-smoke            # 두 타깃 기동 스모크
npm run electron:build:standalone        # 독립형 — release\…Standalone Setup 7.3.4.exe (latest.yml을 만들지 않는다)
npm run electron:build:intranet          # 인트라넷 — release\…Setup 7.3.4.exe + .blockmap + latest.yml
.\scripts\export-offline-package.ps1 -UpdateSigningKey "<서명 키 파일 경로>"   # 키에 암호가 있으면 먼저 $env:WR_UPDATE_SIGNING_PASSPHRASE
# → release\wr-evaluation-unified-7.3.4-intranet(.zip)
```

- 빌드 종류는 빌드 명령이 정한다(7.3.2 때의 별도 빌드 종류 설정 단계는 없어졌다). **독립형을 먼저, 인트라넷을 나중에** 빌드한다 — 두 빌드가 `release\win-unpacked`를 같이 쓰고, `release\latest.yml`은 인트라넷 빌드가 만든다.
- 키 경로와 암호는 자기 터미널에서만 다룬다(문서·대화에 남기지 않는다). export는 설치 파일을 다시 빌드하지 않는다 — `release\latest.yml`의 버전과 해시만 본다.
- `release-manifest.json`: `version` 7.3.4, `gitCommit`이 패키지를 만든 커밋, `electronInstaller.included`·`sha512Verified`·`updateFeedSigned`가 `true`. 서명은 `node scripts/sign-update-feed.mjs --verify --dir <패키지>\updates --channel latest`로 다시 확인한다(오프라인 패키지와 서버에는 이 도구가 없다 — 소스가 있는 PC에서).
- **독립형 설치 파일은 패키지에 들어가지 않는다** — `release\`의 `… Standalone Setup 7.3.4.exe`를 따로 전달한다(아래 "독립형").

### 2) 리허설 결과

검증 스택(서버 7.3.3 + 7.3.2 피드 — 운영과 같은 상태)과 이 PC에 깔린 7.3.2 설치본으로 아래 절차를 그대로 돌렸다. 결과는 맨 아래 "사전 검증한 것".

| # | 무엇을 | 결과 |
|---|---|---|
| R1 | 피드 교체(아래 A) | 서버 재시작 없이 `/updates/latest.yml`이 7.3.4·서명 응답, EMR 감사 시나리오 31/31 |
| R2 | 7.3.2 → 7.3.4 자동 업데이트(아래 D) | 설치 확인 창 → 설치 → 7.3.4로 다시 뜸, 장치 키·대기열 그대로, 로그인 |
| R2-b | 스위치 파일 형식 | BOM이 붙은 파일은 조용히 꺼짐, 아래 D의 명령으로 쓰면 켜짐 |
| R3 | 두 번 실행 | 기존 창이 앞으로(최소화 상태 포함), 설치 뒤 재실행 정상 |
| R4 | 되돌리기(아래 "롤백") | 7.3.2 재설치, 7.3.4가 쓴 장치 파일을 7.3.2가 그대로 읽음, 다시 올라가지 않음 |
| R4-b | 급히 멈추기(아래 "급히 멈추기") | 설치 확인 창에서 "나중에" 뒤 끝내고 다시 실행해도 7.3.2 그대로 |
| R5 | 수동 설치(아래 C) | 7.3.4 로그인, EMR 실패 문구가 7.3.2와 같음, 임시 폴더에 EMR 관련 파일 없음 |
| R6 | 독립형 설치·AI 1회·인트라넷 재설치 | 기존 저장 목록 그대로, AI 응답, 재설치한 인트라넷 설치본이 장치 상태를 그대로 가짐 |

### 3) 설치본 점검 (사람이 직접)

- **Win7 EMR PC(시범) — 이것이 스위치를 켜는 조건이다**: 아래 C.
- **독립형으로 EMR 실기기**: 독립형을 쓰는 EMR PC에서 독립형 7.3.4로 직접입력·추출 한 번씩. 그런 PC를 따로 쓰기 어려우면 시범 PC에서 독립형으로 잠깐 바꿔 확인한 뒤 인트라넷 7.3.4를 다시 설치한다(장치 상태는 PC의 데이터 폴더에 남는다 — 리허설 R6에서 확인).
- **옛 독립형(7.1.4) 위에 덮어 설치 → 데이터 유지**: 개발 PC에 7.1.4 독립형 설치 파일이 없어 리허설하지 못했다 — 첫 전달 PC에서 안내문의 "데이터 폴더 복사" 뒤에 확인한다.

### 4) 운영 서버의 자동 업데이트 스위치 (읽기 전용)

```powershell
$installDir = (docker inspect wr-prod-app-1 --format '{{json .Config.Labels}}' | ConvertFrom-Json).'com.docker.compose.project.working_dir'
Get-ChildItem "$installDir\updates"                                      # → latest.yml·latest.yml.sig·7.3.2 설치 파일(·blockmap)
if (Test-Path "$installDir\updates\update-policy.json") { Get-Content "$installDir\updates\update-policy.json" }   # 없거나 "enabled": false 여야 한다
```

스위치가 켜져 있으면(`"enabled": true`) 진행하지 말고 개발 담당과 상의한다 — 피드를 바꾸는 순간 모든 PC가 받기 시작한다.

---

## 사전 준비 (운영 서버)

### 0) 현재 상태 (읽기 전용)

```powershell
docker ps --filter "name=wr-prod-app-1" --format "{{.Image}} {{.Status}}"   # → wr-app-server:7.3.3 … (healthy)
$installDir = (docker inspect wr-prod-app-1 --format '{{json .Config.Labels}}' | ConvertFrom-Json).'com.docker.compose.project.working_dir'
$installDir                                                              # → 지금 쓰는 7.3.3 패키지 폴더 — 이 폴더의 updates\ 를 바꾼다
$upd = Join-Path $installDir 'updates'
Select-String -Path "$upd\latest.yml" -Pattern '^version'               # → version: 7.3.2
Test-Path "$upd\update-policy.json"                                     # → False (스위치 꺼짐)
```

### 1) 패키지 이송·무결성 검증

- `wr-evaluation-unified-7.3.4-intranet.zip`을 서버로 복사해 압축을 푼다(예: `C:\wr\wr-evaluation-unified-7.3.4-intranet`). **서버를 이 폴더로 옮기지 않는다** — 이번에는 `updates\`의 4종만 쓴다.
- zip을 옮긴 뒤 개발 PC에서 받은 SHA256 값과 같은지 본다: `Get-FileHash <zip 경로> -Algorithm SHA256`.
- 압축을 푼 폴더에서 `updates\` 4종의 해시를 `SHA256SUMS`와 대조한다:

```powershell
$pkg = 'C:\wr\wr-evaluation-unified-7.3.4-intranet'      # 압축을 푼 폴더
$utf8 = New-Object System.Text.UTF8Encoding $false
[System.IO.File]::ReadAllLines("$pkg\SHA256SUMS", $utf8) | Where-Object { $_ -match '  updates/' } | ForEach-Object {
  $h, $f = ($_ -split '  ', 2)
  $actual = (Get-FileHash -LiteralPath (Join-Path $pkg $f) -Algorithm SHA256).Hash.ToLower()
  if ($actual -ne $h.ToLower()) { Write-Warning "MISMATCH: $f" } else { "OK $f" }
}                                                         # → OK 네 줄, MISMATCH 경고 없음
Select-String -Path "$pkg\updates\latest.yml" -Pattern '^version'       # → version: 7.3.4
```

- `release-manifest.json`의 `version`이 7.3.4, `electronInstaller.updateFeedSigned`가 `true`인지 본다.

### 2) 지금의 피드 사본 (되돌리기용 — 반드시)

```powershell
$keep = Join-Path $installDir 'feed-backup-7.3.2'        # updates\ 밖에 둔다(서버가 내주지 않게)
New-Item -ItemType Directory -Force $keep | Out-Null
Copy-Item "$upd\latest.yml", "$upd\latest.yml.sig" -Destination $keep
Get-ChildItem $keep                                       # → latest.yml·latest.yml.sig
```

---

## 업데이트 절차

서버에서 PowerShell로, **위 "사전 준비"를 실행한 같은 창에서** 이어서 한다(`$installDir`·`$upd`·`$pkg`·`$utf8`·`$keep`을 그대로 쓴다). 명령에 한글 파일 이름을 직접 적지 않는다 — 이름에 `Setup 7.3.4.exe`가 든 파일을 찾아 옮긴다.

### A. 피드 교체 — 스위치가 꺼진 채로

```powershell
# 1. 스위치 꺼짐 확인 — True면 멈춘다
Test-Path "$upd\update-policy.json"                                     # → False
# 2. 설치 파일·blockmap 먼저(이름에 7.3.4가 든 두 파일). 옛 7.3.2 설치 파일·blockmap은 지우지 않는다(되돌리기용).
Get-ChildItem "$pkg\updates\*Setup 7.3.4.exe*" | Copy-Item -Destination $upd
# 3. 서명과 yml은 마지막에 연달아 — 새 이름으로 복사한 뒤 바꿔 끼운다
Copy-Item "$pkg\updates\latest.yml.sig" "$upd\latest.yml.sig.new"; Copy-Item "$pkg\updates\latest.yml" "$upd\latest.yml.new"
Move-Item -Force "$upd\latest.yml.sig.new" "$upd\latest.yml.sig"; Move-Item -Force "$upd\latest.yml.new" "$upd\latest.yml"
```

서버는 다시 띄우지 않는다. yml과 서명이 어긋난 몇 초 사이에 확인한 PC는 그 한 번만 받지 않고 15분 뒤 다시 확인한다(정상). 스위치가 꺼져 있으면 어떤 PC도 피드를 읽지 않는다.

### B. 확인

```powershell
# 1. 서버의 파일 — 위 1)과 같은 대조를 $upd 에 대해(latest.yml·.sig·7.3.4 설치 파일·blockmap 네 줄 OK)
[System.IO.File]::ReadAllLines("$pkg\SHA256SUMS", $utf8) | Where-Object { $_ -match '  updates/' } | ForEach-Object {
  $h, $f = ($_ -split '  ', 2); $n = Split-Path $f -Leaf
  $actual = (Get-FileHash -LiteralPath (Join-Path $upd $n) -Algorithm SHA256).Hash.ToLower()
  if ($actual -ne $h.ToLower()) { Write-Warning "MISMATCH: $n" } else { "OK $n" }
}
# 2. 서버가 내주는 피드 — 설치본이 접속하는 주소로(서버에서 그 이름이 풀리지 않으면 7.3.3 안내서 B-4처럼 --resolve 로 127.0.0.1 에 붙인다)
$url = 'https://<설치본이 접속하는 주소>:8443'
curl.exe -sk "$url/updates/latest.yml"                  # → version: 7.3.4 · size: 135152509
curl.exe -sk -o NUL -w "%{http_code} %{size_download}`n" "$url/updates/latest.yml.sig"   # → 200 89 안팎(base64 한 줄)
curl.exe -sk -o NUL -w "%{http_code}`n" "$url/health"   # → 200 (서버 상태 변화 없음)
```

### C. 시범 PC(Win7 EMR PC 한 대) 수동 설치 — **통과 전에는 D로 가지 않는다**

1. 설치 파일(`… Setup 7.3.4.exe` — 패키지의 `electron\` 또는 `updates\`)을 PC로 옮긴다.
2. 설치본을 닫고(작업 관리자에 남은 것이 없게) 설치 파일을 실행한다. **설치 범위는 예전과 같게**("현재 사용자만"으로 깔았다면 그대로) — 다르게 고르면 같은 프로그램이 두 벌 생길 수 있다. 7.3.2 위에 덮어 설치하며 데이터 폴더는 그대로 남는다.
3. 실행 → 로그인 → 도움말 > 버전 정보 7.3.4.
4. **EMR 확인 5항목**:
   - 직접입력(주입): 한글·줄바꿈·따옴표·긴 소견이 든 환자로 한 번 — 결과가 7.3.2 때와 같다.
   - 진료기록 추출(재해일자 포함) 한 번.
   - 다학제 회신 추출 한 번.
   - 임시 폴더에 EMR 관련 파일이 남지 않는다(개발 담당이 건네는 점검표의 명령으로 확인).
   - 결과·오류 문구가 7.3.2와 같다.
5. 감사 로그에 그 기록이 **로그인한 사용자와 발생 시각**으로 들어왔는지 본다(동작 직전 시각을 적어 둔다):

```powershell
docker exec wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -c "select now() - a.created_at as ago, a.action, a.outcome, u.login_id from audit_logs a left join users u on u.id = a.actor_user_id where a.action like 'emr_%' order by a.created_at desc limit 5"
```

   관리자 콘솔 "감사 로그"(대상 유형 `emr`)의 비고에 "발생 …"이 보이고 "옛 설치본" 표시는 없어야 한다.
6. 설치본을 한 번 더 실행해 기존 창이 앞으로 오는지 본다.

### D. 스위치 켜기 — 사용이 적은 시간에

**파일은 BOM 없이 쓴다.** Windows PowerShell 5.1의 `Set-Content -Encoding UTF8`·`Out-File`은 파일 앞에 BOM을 붙이고, 설치본은 BOM이 붙은 파일을 읽지 못해 **아무 표시 없이 꺼짐**으로 처리한다(리허설 R2-b). 아래 명령은 PowerShell 2.0 이상에서 BOM 없이 쓴다:

```powershell
[System.IO.File]::WriteAllText("$upd\update-policy.json", '{"enabled":true,"channels":["latest"]}')
Get-Content "$upd\update-policy.json"                                   # → {"enabled":true,"channels":["latest"]}
```

**켠 뒤 확인** — 시범 PC의 설치본을 끝냈다가 다시 실행하고, 그 PC에서:

```powershell
Get-Content "$env:APPDATA\wr-evaluation-unified\updater.log" | Select-Object -Last 3     # Windows 7 기본 PowerShell 2.0에서도 된다
```

→ 방금 시각의 `[updater] checking-for-update`와 `[updater] update-not-available`(시범 PC는 이미 7.3.4)이 있어야 한다. **새 줄이 없으면 스위치가 꺼진 것으로 읽히고 있다** — 파일 내용·BOM을 다시 본다.

- 모든 PC가 설치본을 시작할 때 바로, 켜 둔 동안에는 4시간마다 확인한다(재시작하면 바로). 받기가 끝나면 사용 중인 PC에 **"업데이트 준비됨 — 업데이트가 준비되었습니다. 지금 설치하시겠습니까?"**(단추 나중에 / 지금 설치) 창이 뜬다. "지금 설치"를 누르면 프로그램이 재시작되며 7.3.4로 뜬다(다시 로그인).
- **급히 멈춰야 하면 스위치만 끄지 말고 아래 "급히 멈추기"를 따른다** — 스위치를 꺼도 이미 시작한 내려받기와 설치 확인 창은 취소되지 않는다.

### E. 진행 확인 — 며칠 두는 것을 기본으로

- PC마다 도움말 > 버전 정보가 7.3.4인지. 서버에는 설치본 버전 필드가 없다.
- 보조 수단 — 로그인할 때 기록되는 세션 User-Agent에 설치본 버전이 들어 있다(`… wr-evaluation-unified/7.3.4 Chrome/108… Electron/22…`):

```powershell
docker exec wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -c "select substring(user_agent from 'wr-evaluation-unified/[0-9.]+') as shell, count(distinct user_id) as users, max(created_at) as last_login from sessions where created_at > now() - interval '7 days' and user_agent like '%wr-evaluation-unified/%' group by 1 order by 1"
```

  세션을 만들 때의 값이라, 업데이트 전에 로그인해 둔 세션은 7.3.2로 남는다(다시 로그인하면 7.3.4).
- 설치 확인 창에서 **"나중에"를 고른 PC는 도움말의 "업데이트 설치 (재시작)"를 누를 때까지 7.3.2에 머문다** — 7.3.2 설치본은 끝낼 때 저절로 설치하지 않는다(리허설 R4-b). 다음 실행에서 받아 둔 파일로 바로 설치 확인 창이 다시 뜬다(스위치가 켜져 있는 동안).

### F. 스위치 끄기 — 다 받은 뒤

```powershell
Remove-Item "$upd\update-policy.json"                   # 또는 {"enabled":false} 로 다시 쓴다(위 D의 명령으로)
Test-Path "$upd\update-policy.json"                     # → False
```

### 급히 멈추기 — D 뒤에 문제가 드러났을 때 (리허설 R4-b에서 확인한 순서)

1. **스위치 끄기**(F).
2. **피드를 옛 7.3.2로 되돌려 놓기** — **내려받기를 아직 시작하지 않은 PC**는 여기서 멈춘다(이미 시작한 내려받기는 스위치를 끄거나 피드를 되돌려도 취소되지 않는다 — 3):

   ```powershell
   Copy-Item "$keep\latest.yml.sig" "$upd\latest.yml.sig.new"; Copy-Item "$keep\latest.yml" "$upd\latest.yml.new"
   Move-Item -Force "$upd\latest.yml.sig.new" "$upd\latest.yml.sig"; Move-Item -Force "$upd\latest.yml.new" "$upd\latest.yml"
   Select-String -Path "$upd\latest.yml" -Pattern '^version'            # → version: 7.3.2
   ```

3. **내려받는 중이거나 이미 내려받은 PC — 스위치를 켠 뒤 설치본을 실행한 PC는 모두 여기에 든다**: 설치 확인 창("업데이트 준비됨")이 **지금 떠 있거나 앞으로 뜨면** **"나중에"** 를 누르고, 설치본을 완전히 끝냈다가 다시 실행하도록 알린다. 내려받는 중이던 PC는 내려받기가 끝나는 순간 창이 뜨므로, 창이 아직 안 떴어도 같은 안내를 미리 보낸다. 7.3.2 설치본은 끝낼 때 저절로 설치하지 않고, 스위치가 꺼져 있으면 다시 실행해도 설치를 권하지 않는다(도움말의 "업데이트 설치 (재시작)"은 회색).
4. **이미 7.3.4로 올라간 PC**: 아래 "롤백 절차"로 7.3.2를 다시 설치한다.

3·4는 PC마다 손이 가는 일이라, 스위치는 시범 PC 확인(C) 뒤 사용이 적은 시간에 켠다.

---

## 독립형

- 독립형 설치본(`… Standalone Setup 7.3.4.exe`, 기준 버전 7.1.4)은 **자동 업데이트가 없다** — 사용자에게 설치 파일과 [STANDALONE_UPDATE_7.3.4.md](STANDALONE_UPDATE_7.3.4.md)를 함께 전달한다(연락처는 전달하는 사람이 덧붙인다). 파일 해시는 그 안내문에 있다.
- 독립형은 7.1.4 뒤 처음 나가므로 7.3.1 ~ 7.3.3의 화면 변경(글꼴·다크 모드·소견서와 EMR 문구·직력 표기·어깨 하루 시간 표기 등)이 한꺼번에 들어간다. 저장 형식과 데이터 폴더는 7.1.4와 같다. 인트라넷 전용 기능 연결(토큰 전달 등)을 독립형에서 등록하지 않게 바뀌었다(화면 동작은 같다).
- **독립형 설치 파일은 인트라넷 설치본을 쓰는 PC에 설치하지 않는다.** 두 설치본은 같은 프로그램으로 취급되어, 설치하면 그 PC의 인트라넷 설치본이 독립형으로 바뀐다(데이터 폴더는 남는다 — 되돌리려면 인트라넷 설치 파일로 다시 설치한다).

---

## 검증 시나리오

| 시나리오 | 기대 결과 |
|---|---|
| 시범 PC 수동 설치 → 로그인 | 도움말 > 버전 정보 7.3.4, 화면은 7.3.3 서버 화면 그대로 |
| EMR 직접입력·진료기록 추출·다학제 회신 추출 | 결과·문구가 7.3.2와 같음, 감사 로그에 로그인 사용자·발생 시각으로 한 건씩 |
| 설치본을 한 번 더 실행 | 새 창 없이 기존 창이 앞으로 |
| 스위치를 켠 뒤 다른 PC 재시작 | 설치 확인 창 → 지금 설치 → 7.3.4로 다시 뜸, 다시 로그인 |
| 스위치를 켠 뒤 `updater.log` | `checking-for-update` 새 줄 |
| 설치 뒤 EMR 버튼 | 7.3.2 때와 같은 상태(잠기지 않음 — 장치 파일은 그대로 쓰인다) |

## 롤백 절차 — 설치본 → 7.3.2 (서버 되돌리기 없음)

1. **스위치 끄기**(F) — 켠 채 두면 다시 올라간다.
2. **피드를 옛 7.3.2로**(위 "급히 멈추기" 2의 명령).
3. 되돌릴 PC에서 설치본을 끝내고 **7.3.2 설치 파일로 다시 설치**한다(7.3.4 위에 낮은 버전을 까는 설치 — 리허설에서 특별한 질문 없이 설치됐다). 7.3.2 설치 파일은 7.3.3 패키지 폴더의 `updates\`(또는 7.3.2 패키지의 `electron\`)에 있다.
4. 7.3.4가 쓴 데이터 폴더(장치 파일·감사 대기열·설정)를 7.3.2가 그대로 읽는다 — 로그인하면 같은 장치로 인식된다(리허설 R4, 장치를 다시 등록하지 않는다).

자동 업데이트는 더 낮은 버전을 깔지 않으므로 되돌리기는 PC마다 수동 설치다.

## 알려진 함정·한계

- **같은 프로그램 취급**: 인트라넷 설치본과 독립형 설치본은 Windows에서 같은 프로그램이다 — 한 PC에 둘을 같이 둘 수 없고, 나중에 깐 것이 앞의 것을 바꾼다.
- **설치 범위**: 예전과 다르게("모든 사용자") 고르면 같은 프로그램이 두 벌 생길 수 있다(실측하지 않음). 예전과 같게 고른다.
- **버전 표기**: 서버 화면·서버 상태는 7.3.3, 설치본의 버전 정보와 공개 웹은 7.3.4로 보인다 — 화면은 같다.
- **창 두 개**: 같은 PC(같은 Windows 사용자)에서 설치본 창을 두 개 띄울 수 없다(두 번째 실행은 기존 창을 앞으로 가져온다).
- **스위치 파일의 BOM**: 위 D. 메모장으로 고칠 때도 "UTF-8(BOM 없음)"으로 저장해야 한다.
- **`SHA256SUMS` 대조가 어긋남(정상)**: 피드를 바꾼 뒤에는 서버가 쓰는 7.3.3 폴더의 `SHA256SUMS`가 `updates/` 줄에서 맞지 않는다 — 바꾼 파일이므로 정상이다.
- **받아 둔 설치 파일**: 설치 확인 창에서 "나중에"를 고른 PC는 받아 둔 7.3.4 설치 파일을 PC에 남겨 두고, 스위치가 다시 켜지고 피드가 7.3.4면 받지 않고 바로 설치 확인 창을 띄운다.
- **EMR 연동 프로그램의 기존 한계**: 값 안의 "역슬래시+n" 같은 글자 쌍을 줄바꿈으로 바꾸는 단순 해석은 7.3.2와 같다.
- **다음 서버 업데이트 때**: 새 패키지 폴더로 옮기면 지금 폴더의 `updates\`(7.3.4 피드·설치 파일, 있으면 스위치 파일)를 새 폴더로 복사한다 — 7.3.3 안내서 A-1의 방식.

---

## 사전 검증한 것 / 확인하지 못한 것

> 2026-12-01, 개발 PC — 검증 스택 `wr-verify`(7.3.3 패키지, Docker Caddy 모드). 설치본은 #571 머지 커밋 `ba4e517`에서 빌드했고, 서명은 사용자가 자기 터미널에서 했다. 최종 패키지는 이 문서가 들어간 `main` 커밋에서 같은 설치 파일로 만든다(`release-manifest.json`의 `gitCommit`).

### 사전 검증한 것

- **코드 수준**(`ba4e517`): `npm run check:full` 18단계 전부 통과(실DB 통합 테스트·운영 버전 pytest·audit·gitleaks 포함), `npm run verify:asar`(독립형 13.21 MB · 인트라넷 6.37 MB, 상한 16 / 8 MiB), `npm run verify:electron-smoke`(두 타깃). 7.3.3 대비 서버·화면 코드 차이 없음.
- **설치 파일**: 인트라넷 `… Setup 7.3.4.exe` 135,152,509 B · SHA-256 `fdb3a3c05963677edd91e2ec80e2db90b81ed8b428c03c634f07aa608e606191`, 독립형 `… Standalone Setup 7.3.4.exe` 145,945,498 B · SHA-256 `ad8809ef536d576e4f31ec0dead20df1640ac6befcbc6b9fdc711bfee8b6696c`. 독립형 빌드는 `latest.yml`을 만들지 않는다.
- **풀린 설치본으로(설치하지 않고, 임시 데이터 폴더로)**: 두 타깃 x64·ia32의 설치본 내용 검사(금지 0, 빌드 종류가 타깃과 같음) · 독립형 기동(preload 30, 글꼴이 설치본 안에서 실림, 지연 로딩 창이 열림) · 옛 데이터 폴더 모양의 합성 데이터를 저장 목록에서 열기 · 인트라넷 기동(검증 스택의 로그인 화면, preload 17, 스위치가 없으면 업데이트 확인을 하지 않음) · 두 번 실행(두 번째 프로세스가 바로 끝남). 이 PC의 설치본 데이터 폴더는 이 단계에서 바뀌지 않았다(전후 전수 비교).
- **서명**: `sign-update-feed.mjs --verify` 성공, `verify-update-artifacts.mjs --require-signature`(sha512·서명).
- **리허설**(위 표 R1 ~ R6, 이 PC의 7.3.2 설치본 — 화면 조작은 사람이, 로그·서버 기록 대조는 도구가):
  - R1: 위 A 그대로 → `/updates/latest.yml` 7.3.4·서명 200, 서버 health 그대로, EMR 감사 시나리오(7.1.4 설치본 사본 + 현재 설치본 코드) 31/31, 시험 기관 0. 여러 구간 요청에 서버가 전체 파일(200)로 답한다.
  - R2: 스위치를 켜고 7.3.2 재실행 → `updater.log` `update-available: 7.3.4` → `update-downloaded: 7.3.4`(거부 줄 없음) → 설치 확인 창 → 지금 설치 → 7.3.4가 저절로 다시 뜸 → `checking-for-update` → `update-not-available` → 로그인. 설치 중 다른 창 없음. 설치 파일 전체를 한 번에 받았다(약 3초, 같은 PC). 장치 ID·장치 키 그대로, 쌓여 있던 감사 기록 1건은 전송돼 서버에 들어감. 세션 User-Agent에 `wr-evaluation-unified/7.3.4`.
  - R2-b: PowerShell 5.1 `Set-Content -Encoding UTF8`로 쓴 스위치 → 업데이트 확인 기록 없음, 위 D의 명령으로 쓴 스위치 → 확인함.
  - R3: 떠 있을 때·최소화했을 때 다시 실행 → 기존 창이 앞으로. 설치 뒤 재실행에서 창 두 개·오류 없음.
  - R4: 위 "롤백" 그대로 → 7.3.2로 다시 설치, 로그인 때 같은 장치로 인식, 스위치가 없어 다시 올라가지 않음.
  - R4-b: 7.3.4 피드를 다시 올리고 스위치를 켜 7.3.2가 받기까지(설치 확인 창) → "나중에" → 위 "급히 멈추기" 1·2 → 끝내고 다시 실행 → 7.3.2 그대로, 설치를 권하지 않고 "업데이트 설치 (재시작)"은 회색.
  - R5: 위 C의 방식(수동 설치) → 7.3.4 로그인, EMR 추출·직접입력의 실패 문구가 7.3.2와 같고(이 PC에는 EMR이 없다) 감사 로그에 두 버전의 기록이 발생 시각과 함께 들어옴, 임시 폴더에 EMR 관련 파일 없음.
  - R6: 독립형 7.3.4 설치(인트라넷 설치본이 바뀜) → 기존 저장 목록·글꼴·프리셋 창·실제 키로 AI 분석 1회·두 번 실행·EMR 실패 문구 → AI 키 지움 → 인트라넷 7.3.4 재설치 → 로그인, EMR 버튼 잠기지 않음.
  - 실행 뒤 검증 DB의 기관·사용자·환자·장치 수가 시작 때와 같다. 7.3.3 패키지 zip은 바뀌지 않았다.

### 확인하지 못한 것

- **EMR 실기기**(주입 — 한글·줄바꿈·따옴표·긴 소견, 진료기록 추출, 다학제 회신 추출, 임시 폴더) — 위 C의 시범 PC와 독립형 EMR PC에서.
- **Windows 7에서 자동 업데이트** — 시범 PC는 수동 설치라 자동 경로를 거치지 않는다. 스위치를 켠 뒤 Win7 PC 한 대가 실제로 받아 올라가는지 지켜본다.
- 실제 망에서의 내려받기 시간(PC마다 약 135 MB).
- 내려받는 도중에 급히 멈추기 — 리허설(R4-b)은 내려받기가 끝나 설치 확인 창이 뜬 뒤에서만 했다(같은 PC라 내려받기가 3초 안에 끝났다). 내려받는 중이던 PC도 끝나면 같은 창이 뜬다고 보고 "급히 멈추기" 3에 넣었다.
- 설치 범위를 예전과 다르게 골랐을 때 두 벌이 생기는지.
- 옛 독립형(7.1.4) 위에 덮어 설치한 뒤 데이터 유지 — 7.1.4 독립형 설치 파일이 없어 첫 전달 PC에서.
- 호스트 Caddy(host 모드) 경로 — 검증 스택이 Docker Caddy 모드다. `/updates/`는 압축 대상이 아니었다(Docker Caddy 모드).
