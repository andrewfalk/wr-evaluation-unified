# v7.3.2 → v7.3.3 업데이트 절차

이미 v7.3.2가 운영 중인 인트라넷 서버를 v7.3.3으로 올리는 절차. 형식은 7.3.1·7.3.2 안내서를 따르고, 필요한 명령은 모두 이 문서에 적었다(이 패키지의 `docs/`에는 이전 버전 안내서가 들어 있지 않다).

> **서버 전용 패키지다 — 설치본은 바꾸지 않는다.** 현장의 7.3.2 인트라넷 설치본은 화면을 서버에서 받으므로, 서버만 올리면 새 화면이 뜬다. 독립형(로컬 전용) 설치본은 이번 변경을 받지 않는다(옛 화면 그대로).
>
> **새 DB 마이그레이션은 없다**(마지막은 0042) — 서버는 7.3.2 이미지로 DB 복원 없이 되돌릴 수 있다. compose·Caddy 설정·백업 구성도 7.3.2와 같다.
>
> 전제: 운영이 **7.3.2**다. 아직 7.3.1이면 먼저 7.3.2 패키지의 `docs/UPDATE_7.3.2.md`대로 7.3.2(서버와 설치본 교체)를 마친 뒤 이 문서를 따른다.
>
> 웹(Vercel)은 이미 이 변경이 반영돼 있다. 운영 서버가 호스트 Caddy(host 모드) 상태라고 본다 — 업데이트 절차(A ~ E)는 호스트 Caddy 설정을 건드리지 않는다. 응답 압축을 켜는 것은 업데이트가 정상인 것을 확인한 뒤의 **선택 단계**다(아래 "응답 압축 켜기").

## 무엇이 바뀌나

### 화면 전체

| 변화 | 내용 |
|---|---|
| 글꼴 | 화면 글꼴이 **Pretendard**로 바뀐다 — 지금까지 인트라넷 화면과 인터넷 없는 설치본은 시스템 글꼴로 보였다. 통계 화면도 Pretendard로 보이고, 숫자·코드 칸은 IBM Plex Mono다. 글꼴은 서버가 함께 준다(외부 주소에 접속하지 않는다). |
| 다크 모드 — 글자 | 다크 모드에서 팔꿈치·손목·경추 결과의 신호 표시, 척추 계산식 배지, 동기화 경고, 로그인 오류 문구와 링크, 통계의 성공·위험 글자가 밝은 색으로 바뀌어 읽기 쉬워진다. |
| 다크 모드 — 바탕 | 다크 모드에서 대시보드의 성별·연령 토글과 연령대 막대 바탕, 환자 범위 선택, 부팅 상자가 어두운 면으로 바뀐다. 노란 경고 띠와 배지, 위험도 배지, 오류 문구 상자, 환자 목록의 상태 점은 밝은 판 대신 옅은 색 면과 밝은 글자로 보인다. |
| 메뉴·막대·제목 색 | Excel 내보내기·계정 메뉴에서 항목에 마우스를 올리면 바탕색이 바뀐다 · 설치본의 EMR 추출 진행 막대가 채워지는 것이 보인다 · 종합소견에서 척추·경추 상병의 '▶ 평가' 제목이 파란 강조색으로 보인다. |
| 처음 열 때 잠깐 | 통계 화면·영상 분석 단계·관리자 콘솔·프리셋 관리·프리셋 조회 창은 처음 열 때 잠깐 '불러오는 중' 안내가 보이거나 빈 자리였다가 뜬다. |
| 받지 못했을 때의 안내 | 위 화면과 내보내기를 열다가 화면 일부를 받지 못하면 "앱이 업데이트되었거나 연결이 끊겨 화면 일부를 불러오지 못했습니다" 안내가 뜬다 — 새로고침하면 된다(영상 분석 단계는 창이 아니라 단계 자리에 안내가 뜬다). 이 안내는 **7.3.3 화면부터** 동작한다(아래 "알려진 함정·한계"). |

### 소견서·EMR 문구

| 변화 | 내용 |
|---|---|
| 부위 순서 | 소견서와 EMR 4번 칸(4.직업적 요인)·6번 칸(6.종합소견)의 부위 순서가 **평가 부위를 선택한 순서**를 따른다. |
| 4번 칸 = 소견서 전문 | EMR 4번 칸이 부위마다 소견서와 같은 전문이 된다(6번 칸은 요약 그대로). 직력 번호는 [직업력] 번호와 같다. |
| 경추 4번 칸 길이 | 경추를 평가한 환자는 4번 칸이 소견서 전문으로 길어져, 한도를 넘으면 **전송 전 확인창이 알리고 뒤쪽이 잘린다**(전문은 소견서·엑셀에 남는다). |
| 직접 편집한 종합소견 | "종합소견 직접 편집"을 저장해 둔 환자는 업데이트 뒤 낡음 안내와 전송 전 재확인이 **한 번** 뜬다(6번 칸 자동 문구가 바뀌어서 — "최신 반영 확인"으로 해제). |
| 직력 표기(화면) | 모듈 평가·결과 화면과 기본정보의 직력 제목이 `직력1`처럼 붙여 써지고, 직종명이 빈 직력은 결과 화면에도 `(미입력)`으로, 척추·전신진동 결과의 직업별 내역에서 근무 기간이 0이면 `(-)`로 보인다. |
| 빈 직종명(출력) | 직종명이 빈 직력은 소견서·EMR의 [직업력] 줄과 경추·척추 블록에 `직업 미입력`으로 나온다(이런 직력이 있으면서 종합소견을 직접 편집해 둔 환자도 낡음 안내가 한 번 뜬다). 무릎·어깨 블록에는 직종명이 빈 직력이 원래 나오지 않는다(바뀐 것 아님). |
| 팔꿈치 결과 | 팔꿈치 결과 화면 위쪽에 시간적 선후관계 표시(또는 '선후관계 확인되지 않음')가 생긴다 — 손목과 같은 모양. |
| 손목 결과 카드 | 손목/손가락 결과 카드에 '입력 누락' 같은 안내가 나올 때 그 위에 팔꿈치 결과 카드와 같은 간격이 생긴다. |

### EMR 연동

| 변화 | 내용 |
|---|---|
| 일괄 추출 알림 | EMR 진료기록 일괄 추출의 완료 알림에 실패 사유가 함께 나온다(많이 나온 순 3가지와 그 밖). |
| 감사 기록(서버) | 설치본이 같은 EMR 감사 기록을 다시 보내도 감사 로그에는 **한 번만** 남는다. DB 구조는 바뀌지 않는다. |

### 관리자 콘솔

- 설치본에서 가입 신청 거절 확인창이 다른 확인창들과 같은 앱 대화상자로 뜬다(웹은 그대로).
- 환자 배정에서 배정 직후 같은 환자를 곧바로 다시 배정할 수 있다.
- 가입 승인·거절·비밀번호 초기화 버튼은 처리하는 동안 잠깐 잠긴다(두 번 눌러도 한 번만 처리).
- 운영 경고 배너를 누르면 관리자 콘솔이 운영 상태 탭으로 열리고, 운영 상태 탭에서 알림을 확인·해결하면 배너가 바로 갱신된다(지금은 다음 확인까지 최대 5분 남음).

### 설정·일괄 가져오기·프리셋

| 변화 | 내용 |
|---|---|
| 서버 주소 표기 | 설정 창 서버 주소 입력란의 흐린 예시 글자에 포트가 붙는다(주소를 비워 둔 모든 사용자). 주소를 비워 둔 인트라넷 사용자는 잠긴 서버 주소 칸·연결 진단의 '대상 URL'·진단 문구에도 포트가 붙고, '연결 확인'이 그 주소로 요청한다 — 페이지와 같은 출처가 되어 '연결 확인' 결과 표시가 달라질 수 있다(예: '로컬 폴백' → '연결됨'). 저장·불러오기·동기화가 쓰는 실제 서버 주소는 바뀌지 않는다. |
| 일괄 가져오기 안내 | 일괄 가져오기 창의 지원 열 안내에서 이름 9곳이 내보내기 머리글과 같아지고, 화면에 없는 팔꿈치 옛 필드 6개가 안내에서 빠진다(그 열이 든 옛 파일도 그대로 읽힌다). 샘플 일괄입력 파일은 없어졌다(빈 양식 내려받기는 그대로). |
| 프리셋 관리 | 프리셋 관리 창의 경추 작업 카드에 노출 유형·하중·시간이 칩으로 보인다. |
| 로컬 데이터 삭제 | 로컬 모드의 설정 창에 **"이 브라우저의 데이터"**(인트라넷 설치본은 "이 프로그램의 데이터") 구역이 생긴다. "이 브라우저에 저장된 데이터 삭제"는 그 PC의 그 브라우저(설치본은 그 프로그램)에 저장된 환자 데이터·설정·내 직업 프리셋·저장된 로그인 기록을 지운다. **서버의 데이터는 그대로다.** 확인창을 거쳐 지운 뒤 처음 화면으로 돌아간다. |
| 공용 PC 주의 | 로컬 모드의 첫 화면(랜딩·대시보드)에 "이 브라우저에 저장된다 — 공용 PC에서는 다 쓴 뒤 지운다"는 뜻의 주의 한 줄이 보인다. |
| 다른 탭의 삭제 | 같은 브라우저의 다른 탭·창에서 삭제하면, 로컬 모드로 열려 있던 화면이 스스로 새로고침된다. |

### 운영 도구

- 호스트 Caddy 도구(`caddy-host\install-caddy-host.ps1 -Reconfigure`)가 앱 포트가 같아도 이 버전의 설정 템플릿과 설치된 설정을 비교해 다르면 다시 만든다. 7.3.1부터 템플릿에 들어 있던 **응답 압축**을 운영 호스트 Caddy에 켜는 데 쓴다 — 아래 "응답 압축 켜기"(선택).

## 예상 다운타임

- **서버**: 1분 안팎(정지 → `migrate`(변경 0) → 앱 기동). 패키지 폴더가 바뀌므로 폴더를 마운트하는 컨테이너(app·caddy·partition·백업)는 다시 만들어지고, **postgres는 다시 만들어지지 않는다**(기본 이미지가 7.3.2와 같다 — 리허설에서 확인). 데이터는 볼륨에 그대로다. 이미지 로드(A-2)는 정지 전에 하므로 중단 시간에 들어가지 않는다.
- **사용자**: 업데이트 뒤 **열려 있던 모든 화면은 새로고침하고, 설치본은 다시 실행한다**(세션은 유지된다 — D).

---

## 배포 전 점검 (개발 PC) — 통과 전에는 배포하지 않는다

### 1) 패키지 만들기 — 서명 키 필요 없음

```powershell
git switch main; git pull --ff-only
npm run check:full                                              # 전 단계 PASS
.\scripts\export-offline-package.ps1 -AllowMissingElectronInstaller   # 서버 전용 — 설치본·서명 키 불필요
# → release\wr-evaluation-unified-7.3.3-intranet(.zip)
```

`release-manifest.json`에서 `version`이 7.3.3, `gitCommit`이 패키지를 만든 커밋, 이미지 3종이 7.3.3 태그, `electron/PLACEHOLDER.txt`가 있고 `updates/`가 비어 있는지 본다(설치본 피드는 A-1에서 운영의 7.3.2 폴더에서 복사한다). **7.3.2 패키지는 다시 만들지 않는다** — 운영 서버의 7.3.2 폴더와 이미지가 되돌리기에 쓰인다.

### 2) 검증 스택 리허설 (7.3.2 → 7.3.3 업그레이드와 되돌리기)

이 문서 초안이 든 커밋에서 만든 패키지로 한 리허설 결과는 아래 "사전 검증한 것"에 있다. 다시 할 때(개발 PC, 7.3.2 패키지 `release\wr-evaluation-unified-7.3.2-intranet`이 있어야 한다):

```powershell
# a. 7.3.2 패키지로 새 검증 스택 → 시험 데이터(서버 환자, 로컬 모드 저장본, 화면 하나를 열어 둠)
pwsh -File scripts/verify-stack.ps1 purge -Force -PackageDir release\wr-evaluation-unified-7.3.2-intranet
pwsh -File scripts/verify-stack.ps1 up -PackageDir release\wr-evaluation-unified-7.3.2-intranet -LoadImages
# b. A-1 의 updates/ 복사를 그대로(스택이 떠 있는 동안 — 원본은 검증 스택의 app 컨테이너 라벨)
cd release\wr-evaluation-unified-7.3.3-intranet
$installDir = (docker inspect wr-verify-app-1 --format '{{json .Config.Labels}}' | ConvertFrom-Json).'com.docker.compose.project.working_dir'
Get-ChildItem "$installDir\updates" -File | Where-Object { -not (Test-Path (Join-Path .\updates $_.Name)) } | Copy-Item -Destination .\updates\ -ErrorAction Stop
cd ..\..
# c. 정지 → 7.3.3 패키지로
pwsh -File scripts/verify-stack.ps1 down -PackageDir release\wr-evaluation-unified-7.3.2-intranet
pwsh -File scripts/verify-stack.ps1 up -PackageDir release\wr-evaluation-unified-7.3.3-intranet -LoadImages
# d. Tier-3 실서버 시나리오(대상 주소·DB 컨테이너는 환경 변수로)
$env:WR_WEB_URL = 'https://wr.hospital.local:8443'; $env:WR_API_URL = $env:WR_WEB_URL
$env:WR_PG_CONTAINER = 'wr-verify-postgres-1'; $env:WR_IGNORE_HTTPS_ERRORS = '1'
node scripts/tier3/account-switch-smoke.mjs          # 19/19
node scripts/tier3/patient-sync-smoke.mjs            # 통과 13 · 실패 0 · 기록 2   (로그인 제한 때문에 스크립트 사이 1분)
node scripts/tier3/emr-audit-smoke.mjs --shell both  # 31/31
node scripts/tier3/local-data-clear-two-tab.mjs --intranet --url https://wr.hospital.local:8443/   # 모두 통과
```

| 확인 | 기대 결과 |
|---|---|
| verify-stack 6/7 · `logs migrate` 마지막 줄 | `migrate 종료 코드 0` · `roles: 0 change(s), grants: 0 change(s); role separation verified.` |
| `/updates/latest.yml` | b에서 복사한 7.3.2 피드(`version: 7.3.2`)와 서명 |
| 통계 selfcheck · 분석 1회 · 서버 환자 열기·저장 | 7.3.2와 같다 |
| 업그레이드 전에 열어 둔 화면 | 새로고침 없이 "내보내기"를 누르면 영어 오류 알림(아래 "알려진 함정·한계"), 새로고침 뒤 정상·데이터 그대로·로컬 모드 저장 목록 그대로 |
| 새 브라우저로 로그인·작업 화면·통계·관리자 콘솔·프리셋 창 | 다른 출처로 나가는 요청 0, 콘솔의 CSP 위반 0, 글꼴 파일 200 |
| **되돌리기 리허설** | 아래 "롤백 절차"를 검증 스택에서(7.3.3 폴더에서, 환경 파일 `release\.verify-stack\wr-verify.env`의 `WR_VERSION=7.3.2` → `docker compose --project-directory . -f docker-compose.yml -f docker-compose.prod.yml -f ..\.verify-stack\wr-verify.override.yml --env-file ..\.verify-stack\wr-verify.env -p wr-verify up -d` — 검증 스택은 `--profile backup` 없이) → postgres·caddy 컨테이너가 다시 만들어지지 않음, `migrate` 0 · 0, 데이터 그대로, `account-switch-smoke` 19/19, `emr-audit-smoke --shell both`는 **"같은 기록을 두 번 보내면 감사 행은 하나" 한 건만 실패**(7.3.2 서버에는 그 수정이 없다 — 정상) → `WR_VERSION=7.3.3`으로 같은 명령 → 19/19 · 31/31 |

환경 파일을 손으로 고칠 때는 줄끝(LF)을 바꾸지 않는 편집기를 쓴다(verify-stack이 LF로 쓴다).

### 3) 현장 브라우저 버전 (운영 서버, 관리자 PowerShell — 읽기 전용)

화면의 빌드 하한이 Chrome 108이다. 호스트 Caddy 접속 기록에서 108 미만이 없는지 본다(지난 업데이트 때 확인했으면 그 뒤의 기록만).

```powershell
Get-Content C:\ProgramData\wr-caddy\logs\access.log |
  Select-String -Pattern 'Chrome/(\d+)\.' |
  ForEach-Object { [int]$_.Matches[0].Groups[1].Value } |
  Group-Object | Sort-Object { [int]$_.Name } | Format-Table Name, Count
# → 모든 Name(주 버전)이 108 이상이어야 한다(설치본은 108, Windows 7 Chrome은 109)
```

108 미만이 있으면 배포하지 않고 그 PC의 브라우저를 먼저 올린다(또는 설치본을 쓰게 한다).

### 4) 설치본으로 리허설 서버 점검 (개발 PC, 사람이 직접)

2)의 검증 스택(7.3.3 — 7.3.2에서 올린 볼륨)을 띄운 채 **현장과 같은 7.3.2 인트라넷 설치본**으로 접속해 화면을 본다. 시험 관리자 계정은 직접 만든다(계정 값은 문서·대화에 남기지 않는다).

```powershell
pwsh -File scripts/verify-stack.ps1 up -PackageDir release\wr-evaluation-unified-7.3.3-intranet        # PC를 다시 켰으면
pwsh -File scripts/verify-stack.ps1 seed-admin -PackageDir release\wr-evaluation-unified-7.3.3-intranet
```

- 로그인 · 환자 목록 · 편집·저장 · 환자 전환 · 편집 락
- 메뉴 3종(새로 만들기·초기화·통계) · 저장하지 않은 입력이 있을 때 창 닫기 확인 · 종료 시 로그아웃 · 일괄입력 · 내보내기
- 글꼴이 바뀌었는지(시스템 글꼴이 아님), 다크 모드
- 통계·관리자 콘솔·프리셋 관리 창을 처음 열 때(잠깐 안내 뒤 뜬다)
- 환자 한 명의 소견서와 EMR 전송 전 확인창(4번 칸 초과 경고), 종합소견을 직접 편집해 둔 환자의 낡음 안내
- EMR 추출 버튼 — 이 PC에는 EMR이 없어 실패한다. 실패 사유가 보이는지, 진행 막대
- 관리자 콘솔의 가입 거절 확인창(앱 대화상자), 운영 경고 배너
- 설정 창의 서버 주소 표기와 '연결 확인' 결과(본 대로 적어 둔다)
- 로컬 모드로 전환 → 설정 창 "이 프로그램의 데이터" → 삭제: 확인창 셋째 줄 "이 프로그램의 다른 창에서 하던 작업도 함께 사라집니다.", 삭제 뒤 로그인 화면
- AI 분석 버튼이 없는 것이 정상(운영 `AI_PROVIDER=none`)

설치본이 지난 리허설의 장치 상태를 들고 있어 EMR 버튼이 잠겨 있으면: 설치본을 닫고 `%APPDATA%\wr-evaluation-unified`의 `wr-device.json`과 `wr-device-key.enc` **두 파일만** 지운 뒤(대기열 파일은 두고) 다시 실행·로그인 → 관리자 콘솔 "디바이스"에서 승인한다.

### 5) 운영 서버의 자동 업데이트 스위치 (읽기 전용)

```powershell
$installDir = (docker inspect wr-prod-app-1 --format '{{json .Config.Labels}}' | ConvertFrom-Json).'com.docker.compose.project.working_dir'
Get-ChildItem "$installDir\updates"                                      # → latest.yml·latest.yml.sig·7.3.2 설치본(·blockmap)
if (Test-Path "$installDir\updates\update-policy.json") { Get-Content "$installDir\updates\update-policy.json" }   # 없거나 "enabled": false 여야 한다
```

스위치가 켜져 있으면(`"enabled": true`) 배포 전에 개발 담당과 상의한다 — 이번 업데이트는 설치본을 바꾸지 않는다.

---

## 사전 준비 (운영 서버)

### 0) 현재 상태 (읽기 전용)

```powershell
docker ps --filter "name=wr-prod-app-1" --format "{{.Image}} {{.Status}}"   # → wr-app-server:7.3.2 … (healthy)
$installDir = (docker inspect wr-prod-app-1 --format '{{json .Config.Labels}}' | ConvertFrom-Json).'com.docker.compose.project.working_dir'
$installDir                                                              # → 7.3.2 패키지 폴더(updates/ 복사 원본, 지우지 않는다)
docker exec wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -tAc "select count(*), max(filename) from schema_migrations"   # → 42|0042_queue_namespace.sql
docker images wr-app-server --format "{{.Tag}}"                          # → 7.3.2 가 있다(되돌리기에 쓴다)
```

### 1) 패키지 이송·무결성 검증

- `wr-evaluation-unified-7.3.3-intranet.zip`을 서버로 복사해 압축을 푼다(예: `C:\wr\wr-evaluation-unified-7.3.3-intranet`). **7.3.2 폴더는 지우지 않는다.**
- zip을 옮긴 뒤 개발 PC에서 받은 SHA256 값과 같은지 본다: `Get-FileHash <zip 경로> -Algorithm SHA256`.
- 압축을 푼 폴더에서 무결성을 검증한다:

```powershell
cd C:\wr\wr-evaluation-unified-7.3.3-intranet
$utf8 = New-Object System.Text.UTF8Encoding $false
$lines = [System.IO.File]::ReadAllLines("$pwd\SHA256SUMS", $utf8)
foreach ($line in $lines) {
  if (-not $line) { continue }
  $h, $f = ($line -split '  ', 2)
  $actual = (Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash.ToLower()
  if ($actual -ne $h.ToLower()) { Write-Warning "MISMATCH: $f" }
}
Write-Host "Verified $($lines.Count) files"     # MISMATCH 경고가 없어야 한다
```

- `release-manifest.json`의 `version`이 7.3.3, 이미지 3종이 7.3.3 태그인지 확인한다.

### 2) 업데이트 직전 DB 백업(권장)

백업 시간대(한국 시간 02:00)를 피해 진행한다.

```powershell
docker exec wr-prod-backup-1 sh /scripts/backup.sh
docker exec wr-prod-backup-1 sh -c 'ls -lt /backups/daily | head -3'          # 방금 만든 파일 이름을 적어 둔다
```

### 3) .env.production

```
# 수정 전:   WR_VERSION=7.3.2
# 수정 후:   WR_VERSION=7.3.3
```

다른 값은 바꾸지 않는다.

---

## 업데이트 절차

### A. 서버 업데이트 — **EMR 사용이 없는 시간에**

서버에서 PowerShell 관리자 권한으로:

```powershell
cd C:\wr\wr-evaluation-unified-7.3.3-intranet
$envFile = '<운영 .env.production 절대경로>'      # 이후 모든 명령에 이 변수를 쓴다

# 1. updates/ 복사 — 서버를 멈추기 전에(실행 중인 컨테이너의 라벨로 7.3.2 폴더를 찾는다).
#    이번 패키지의 updates/ 는 비어 있다 — 7.3.2 폴더의 파일(서명된 7.3.2 피드·설치본, 있으면 스위치 파일)이
#    그대로 복사된다. 새 폴더에 이미 있는 이름은 덮어쓰지 않고, 7.3.2 폴더는 건드리지 않는다(복사이지 이동이 아니다).
$installDir = (docker inspect wr-prod-app-1 --format '{{json .Config.Labels}}' | ConvertFrom-Json).'com.docker.compose.project.working_dir'
$installDir                                                                  # → 7.3.2 패키지 폴더여야 한다
Get-ChildItem "$installDir\updates" -File | Where-Object { -not (Test-Path (Join-Path .\updates $_.Name)) } | Copy-Item -Destination .\updates\ -ErrorAction Stop
Get-ChildItem .\updates                                                      # → latest.yml·latest.yml.sig·7.3.2 설치본(·blockmap)
# canary 채널을 쓰고 있었다면 canary.yml 이 가리키는 설치본·blockmap 이 함께 있는지 확인한다.

# 2. 이미지 로드(wr-app-server / wr-backup-monitor / wr-backup 7.3.3)
.\scripts\import-images.ps1
docker images | Select-String "wr-app-server|wr-backup"                    # → 7.3.3 과 7.3.2 가 함께 보인다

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
# 4. app health / 루프백 / 8443
docker exec wr-prod-app-1 wget -qO- http://localhost:3001/health
curl.exe -s -o NUL -w "loopback 3001: %{http_code}`n" http://127.0.0.1:3001/health
curl.exe -k --resolve wr.hospital.local:8443:127.0.0.1 -o NUL -w "8443: %{http_code}`n" https://wr.hospital.local:8443/health
# 5. 통계 엔진(STATS_WORKBENCH_ENABLED=true인 경우)
docker exec wr-prod-app-1 /opt/stats-venv/bin/python /app/stats-engine/analyze.py --selfcheck   # → stats-engine selfcheck OK
# 6. 7.3.2에서 온 운영 설정 그대로 — 로그 크기 제한, 백업 컨테이너 시계
docker inspect wr-prod-app-1 --format '{{json .HostConfig.LogConfig}}'      # → {"Type":"json-file","Config":{"max-file":"5","max-size":"50m"}}
docker exec wr-prod-backup-1 date                                       # → … KST …
docker exec wr-prod-backup-1 crontab -l                                 # → 0 2 * * * sh /scripts/backup.sh
# 7. 설치본 피드 — 복사한 7.3.2 피드를 그대로 준다
curl.exe -k --resolve wr.hospital.local:8443:127.0.0.1 https://wr.hospital.local:8443/updates/latest.yml        # → version: 7.3.2
curl.exe -k --resolve wr.hospital.local:8443:127.0.0.1 https://wr.hospital.local:8443/updates/latest.yml.sig    # → base64 한 줄
# 8. 호스트 Caddy 상태
.\caddy-host\install-caddy-host.ps1 -Status -EnvFile $envFile
```

8의 `-Status`는 **`Caddyfile.host differs from the template of this version …` 경고 한 줄**을 낼 수 있다 — 응답 압축 설정이 아직 설치되지 않았다는 뜻이고, 아래 "응답 압축 켜기"를 하기 전까지는 정상이다(경고는 문제 수에 들어가지 않는다). 그 밖의 문제(FAIL)가 나오면 진행을 멈추고 알린다.

### C. EMR 감사 기록이 계속 들어오는지

EMR 프로그램이 있는 PC 한 대에서 7.3.2 설치본으로 로그인해 EMR 동작(추출 등)을 **한 번** 한다. 동작 직전 시각과 그 PC의 아이디를 적어 둔다.

```powershell
docker exec wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -c "select now() - a.created_at as ago, a.action, a.outcome, u.login_id from audit_logs a left join users u on u.id = a.actor_user_id where a.action like 'emr_%' order by a.created_at desc limit 5"
```

→ 적어 둔 시각 이후의 행이 **한 건** 생기고 아이디가 같으면 정상이다(관리자 콘솔 "감사 로그"에서 대상 유형 `emr`로도 볼 수 있다).

### D. 클라이언트 — 필수

**업데이트 뒤 열려 있던 모든 화면은 새로고침(F5)하고, 설치본은 한 번 종료했다가 다시 실행한다.** 설치본 교체는 필요 없다. 새로고침하지 않은 화면은 일부 기능에서 오류 알림을 띄울 수 있다(아래 "알려진 함정·한계" — 데이터는 잃지 않는다).

### E. 화면 확인

| 확인 | 기대 결과 |
|---|---|
| 첫 화면·작업 화면 | 글꼴이 바뀌었다(시스템 글꼴이 아님), 다크 모드 정상 |
| 환자 한 명의 소견서·EMR 4번 칸 | 부위 순서 = 평가 부위 선택 순서, 4번 칸 = 소견서 전문 |
| 종합소견을 직접 편집해 둔 환자 | 낡음 안내가 한 번 뜨고 "최신 반영 확인"으로 해제된다 |
| 관리자 콘솔 | 탭이 열리고(처음 열 때 잠깐 안내), 운영 경고 배너를 누르면 운영 상태 탭 |
| 통계·프리셋 관리 창 | 처음 열 때 잠깐 안내 뒤 뜬다 |

---

## 응답 압축 켜기 (선택 — 업데이트가 정상인 것을 확인한 뒤, 다른 날이어도 된다)

7.3.1부터 호스트 Caddy 설정 템플릿에 응답 압축이 들어 있지만, 운영에 설치된 설정은 그 전 모양이라 압축이 꺼져 있다. 켜지 않아도 동작에는 문제가 없다(첫 접속의 전송량이 클 뿐 — 첫 화면 기준 압축 없이 약 1.3 MB, 압축하면 약 0.5 MB. 리허설 실측). 켤 때는 **관리자 PowerShell**에서, 7.3.3 패키지 폴더에서:

```powershell
cd C:\wr\wr-evaluation-unified-7.3.3-intranet
$envFile = '<운영 .env.production 절대경로>'

# 1. 지금의 설정 파일을 다른 이름으로 복사해 둔다(되돌릴 때 쓴다 — 도구가 성공하면 도구가 만든 사본은 지워진다)
Copy-Item C:\ProgramData\wr-caddy\bin\Caddyfile.host C:\ProgramData\wr-caddy\bin\Caddyfile.host.before-7.3.3

# 2. 템플릿과 다른지 — "Caddyfile.host differs from the template of this version" 경고
.\caddy-host\install-caddy-host.ps1 -Status -EnvFile $envFile

# 3. 바뀔 것인지만 확인(아무것도 바꾸지 않는다) — "-WhatIf: configuration: changed (upstream port changed: no)"
.\caddy-host\install-caddy-host.ps1 -Reconfigure -EnvFile $envFile -WhatIf

# 4. 사용이 적은 시간에 적용 — 검증 뒤 서비스를 다시 시작한다(잠깐 끊긴다). 끝에 "Reconfigured: upstream 127.0.0.1:<앱 포트>."
.\caddy-host\install-caddy-host.ps1 -Reconfigure -EnvFile $envFile

# 5. 경고 없음
.\caddy-host\install-caddy-host.ps1 -Status -EnvFile $envFile

# 6. 응답이 압축되는지 — Content-Encoding: zstd 또는 gzip
curl.exe -k -s -D - -o NUL -H "Accept-Encoding: gzip" --resolve wr.hospital.local:8443:127.0.0.1 https://wr.hospital.local:8443/ | Select-String "Content-Encoding"
```

그 뒤 브라우저(또는 설치본)에서 화면이 뜨는지 본다.

- 3에서 `configuration: same`이면 이미 켜져 있다 — 4는 하지 않는다.
- 4 도중 창이 닫히는 등으로 끊기면 `-Status`가 문제로 알린다 — 4를 다시 실행하면 마무리된다. 4가 실패하면 도구가 이전 설정을 되돌리고 서비스를 다시 시작한다.
- **되돌리려면**: 1의 사본을 제자리에 놓고 서비스를 다시 시작한 뒤 `-Status`로 확인한다(템플릿 차이 경고가 다시 나오는 것은 정상).
  ```powershell
  Copy-Item C:\ProgramData\wr-caddy\bin\Caddyfile.host.before-7.3.3 C:\ProgramData\wr-caddy\bin\Caddyfile.host -Force
  Restart-Service wr-caddy
  .\caddy-host\install-caddy-host.ps1 -Status -EnvFile $envFile
  ```
- 7.3.2로 되돌린 서버에서도 압축은 그대로 둬도 된다(7.3.2 화면도 압축된 응답을 쓴다).

---

## 검증 시나리오

| 시나리오 | 기대 결과 |
|---|---|
| 로그인·로그아웃, 기존 환자 열기·저장 | 7.3.2와 같다 |
| 관리자 콘솔 감사 로그 | 방금 한 로그인이 보인다 |
| 7.3.2 설치본으로 접속 | 인증서 오류 없이 접속, 새 화면(글꼴), EMR 연동 정상 |
| EMR 동작 한 번(EMR이 있는 PC) | 감사 로그에 `emr_…` 행이 한 건(위 C) |
| 환자 한 명의 소견서·EMR 전송 전 확인창 | 부위 순서 = 선택 순서, 경추가 길면 4번 칸 초과 경고 |
| 통계 분석(켠 경우) | 결과 표시 |
| 관리자 콘솔 가입 요청 거절 | 확인창(설치본은 앱 대화상자) |
| 새로고침한 화면에서 내보내기·일괄입력 | 7.3.2와 같다 |
| 브라우저 자동저장·저장 목록(로컬 모드) | 업데이트 전 것이 그대로 보인다 |
| 로컬 모드로 전환 → 설정 → "이 브라우저의 데이터" → 삭제 | 확인창 → 삭제 → 처음 화면, 서버 데이터는 그대로(인트라넷으로 다시 로그인하면 보인다) |

---

## 롤백 절차 — 서버 → 7.3.2 (DB 복원 없음)

7.3.3과 7.3.2는 DB·compose가 같다. **7.3.3 폴더를 그대로 두고** 이미지만 7.3.2로 돌린다 — 데이터는 그대로 남는다.

```powershell
cd C:\wr\wr-evaluation-unified-7.3.3-intranet
# 1. 7.3.2 이미지가 남아 있는지 — 있으면 로드하지 않는다
docker images wr-app-server --format "{{.Tag}}"                           # → 7.3.2 가 보이면 2로
#    없을 때만 7.3.2 폴더의 이미지를 로드한다:
#    .\scripts\import-images.ps1 -ImagesPath <7.3.2 폴더>\images\wr-images.tar
# 2. .env.production: WR_VERSION=7.3.3 → 7.3.2
# 3. 전체 기동 — migrate 가 "roles: 0 · grants: 0" 으로 끝나고 7.3.2 앱이 뜬다
docker compose -p wr-prod --env-file $envFile -f docker-compose.yml -f docker-compose.prod.yml --profile backup up -d
docker ps --filter "name=wr-prod-app-1" --format "{{.Image}} {{.Status}}"    # → wr-app-server:7.3.2 … (healthy)
docker exec wr-prod-postgres-1 psql -U wr_user -d wr_evaluation -tAc "select count(*) from schema_migrations"   # → 42
```

- 되돌린 뒤 **열려 있던 모든 화면을 새로고침하고 설치본을 다시 실행**한다(D와 같은 이유).
- **되돌린 동안 로컬 모드로 저장한 데이터는 다시 7.3.3으로 올리기 전에 내보내 둔다** — 그 브라우저에서 "이 브라우저에 저장된 데이터 삭제"를 한 적이 있으면, 되돌린 동안 7.3.2 화면이 로컬 모드로 저장한 것(저장 목록·자동저장)은 다시 7.3.3으로 올린 뒤 보이지 않는다(리허설에서 확인). 7.3.3에서 저장해 둔 것은 되돌린 동안에도, 다시 올린 뒤에도 그대로 보인다.
- 되돌린 뒤 새로고침하지 않은 7.3.3 화면은 통계·프리셋 창 등을 처음 열 때 "앱이 업데이트되었거나 연결이 끊겨 화면 일부를 불러오지 못했습니다" 안내를 띄우고, 글자 일부가 다른 글꼴로 보일 수 있다 — 새로고침하면 된다.
- 리허설에서 이 되돌리기는 app·백업 컨테이너만 다시 만들었다(postgres·caddy는 그대로, `up -d` 약 10초).
- 되돌린 7.3.2 서버는 설치본이 다시 보낸 EMR 감사 기록을 한 번 더 적을 수 있다(7.3.2 때와 같다).
- 응답 압축을 이미 켰다면 그대로 둔다.
- 다시 7.3.3으로 올릴 때는 `WR_VERSION=7.3.3`으로 고치고 3의 `up -d`만 하면 된다(7.3.3 이미지는 이미 로드돼 있다).
- DB 복원은 필요 없다. 최후 수단으로 업데이트 직전 백업(사전 준비 2)을 복원해야 하면 [BACKUP_RESTORE.md](BACKUP_RESTORE.md) 5절(복구 절차)을 따른다.

---

## 알려진 함정·한계

### 업데이트 순간 열려 있던 7.3.2 화면에서 "내보내기" 등을 누르면 영어 오류 알림
**원인**: 옛 화면은 기능을 처음 쓸 때 그 기능의 화면 파일을 서버에서 받는데, 업데이트 뒤 서버에는 새 파일만 있다. **알림 원문**(리허설에서 "Excel(전체) → EMR 형식"으로 실측): `Failed to fetch dynamically imported module: https://wr.hospital.local:8443/assets/exportService-<해시>.js`(도메인은 운영 주소). 개발자 도구 콘솔에는 `Failed to load module script: … MIME type of "text/html"`이 함께 남는다. **해결**: 화면을 새로고침한다(설치본은 다시 실행). 데이터는 잃지 않는다. 7.3.3 화면은 같은 상황에서 한국어 새로고침 안내를 띄운다 — 이 안내는 이번 업데이트 **다음** 업데이트부터 보인다(업데이트 순간 열려 있던 화면이 7.3.2이므로).

### 로컬 데이터 삭제를 쓸 때
- 삭제하기 전에 같은 브라우저에서 이 프로그램을 연 다른 탭·창을 닫아 둔다. 업데이트 뒤에는 열려 있던 화면을 모두 새로고침한다(D).
- 다른 탭에 확인창이 떠 있으면 삭제가 "지금은 지울 수 없습니다"는 뜻의 안내로 끝날 수 있다 — 그 확인창을 닫고 다시 삭제한다.
- 삭제는 그 브라우저(설치본은 그 프로그램)의 로컬 데이터만 지운다. 인트라넷에 로그인해 있는 다른 탭의 로그인은 그대로다(로그아웃은 따로 한다).

### 경추 EMR 4번 칸 잘림
경추를 평가한 환자는 4번 칸이 길어 한도를 넘을 수 있다 — 전송 전 확인창이 알리고 뒤쪽이 잘린다. 전문은 소견서·엑셀에 남는다.

### host 모드에서 응답이 압축되지 않음
"응답 압축 켜기"를 하기 전까지는 첫 접속의 전송량이 크다(두 번째 접속부터는 캐시로 화면 파일을 다시 받지 않는다). 리허설 실측(첫 화면 = 로그인 화면): 압축 없이 약 1.3 MB(글꼴 약 0.2 MB 포함), Docker Caddy처럼 압축하면 약 0.5 MB. 글꼴이 더해졌지만 통계·관리자 콘솔 등은 처음 열 때 받게 바뀌어 첫 화면 전송량은 7.3.1 때 기록(압축 없이 약 1.4 MB)과 비슷하다. 로그인 → 통계·관리자 콘솔·프리셋 창까지 한 바퀴 돌면 압축 없이 약 1.9 MB(글꼴 약 0.4 MB)다.

### 독립형 설치본은 옛 화면 그대로
독립형(로컬 전용) 설치본은 설치본 안의 화면을 연다. 이번 화면 변경은 인트라넷 서버와 웹에만 반영된다.

### AI 분석 버튼이 없음
운영은 `AI_PROVIDER=none`이라 AI 분석 버튼이 없는 것이 정상이다.

### `docker compose up -d` 뒤 백업이 돌지 않음
백업 사이드카는 `--profile backup` 서비스라 프로필 없이 `up`하면 뜨지 않는다. 이 문서의 명령처럼 항상 `--profile backup`을 붙인다.

---

## 사전 검증한 것 / 확인하지 못한 것

> 2026-11-30, 개발 PC — 검증 스택 `wr-verify`, Docker Caddy 모드. 리허설 패키지 `7.3.3` = 이 문서 초안이 든 가지 커밋 `1cef4ce`. 배포 패키지는 이 문서가 들어간 `main` 커밋에서 다시 만들고, 리허설 이미지와 `node -v`·두 Python venv의 `pip freeze`·`dpkg -l`·`/app/server/dist` 파일 해시·화면 자산 개수와 크기가 같은지 대조하고 약식 재확인(health·통계·계정 전환·환자 동기화·EMR 감사 시나리오)을 거친다 — 배포 패키지의 커밋은 `release-manifest.json`의 `gitCommit`.

### 사전 검증한 것

- **코드 수준**: `npm run check:full` 17단계 전부 통과(루트 5,192건, 서버 1,874건, 실DB 통합 테스트 428건(`wr_app`), 운영 버전 pytest 260건, audit, gitleaks). 첫 실행에서 루트 테스트 한 건(ESLint를 처음 띄우는 시험)이 5초 시간 제한에 걸려 전체를 한 번 다시 돌렸고, 다시 돌린 실행에서 전 단계가 통과했다(그 시험만 단독으로 돌려도 통과). 7.3.2 대비 서버 코드 차이는 EMR 감사 수신(`server/src/routes/audit.ts`)뿐이고 마이그레이션·compose·Caddy 설정·백업 스크립트는 같다.
- **7.3.3 패키지로 확인한 것**(위 "배포 전 점검" 2) 그대로):
  - **신규 설치**(빈 볼륨): `migrate` `roles: 9 · grants: 22 · role separation verified`, 마이그레이션 42행·체크섬 빈 행 0, 계정 전환 실서버 시나리오 19/19.
  - **7.3.2 → 7.3.3**: 서명된 7.3.2 패키지로 새 검증 스택(시험 기관·서버 환자, 로컬 모드 저장본·자동저장, 화면 하나를 열어 둠) → A-1의 `updates/` 복사(스택이 떠 있는 동안, 컨테이너 라벨로 7.3.2 폴더를 찾음 — 7.3.2 피드·서명·설치본·blockmap 4개) → 정지 → 7.3.3. `migrate` `roles: 0 · grants: 0`, 42행, 앱 연결 `wr_app`, `[audit-partition] … done`, `/updates/latest.yml`이 7.3.2 피드 + 서명, 모든 컨테이너의 로그 옵션 json-file 50m × 5, 백업 컨테이너(패키지 compose로 일회성 실행) `TZ=KST-9`·한국 시각·크론 `0 2 * * *`. 통계 selfcheck, 통계 분석 1회, 서버 환자 저장(revision 1 → 2), 계정 전환 19/19, 환자 동기화 통과 13·실패 0·기록 2, EMR 감사 시나리오(7.1.4 설치본 사본 + 현재 설치본 코드) 31/31, 실행 뒤 시험 기관 0.
  - **폴더를 바꾸는 업데이트의 재생성 범위**: 7.3.2 폴더와 7.3.3 폴더의 compose로 같은 환경을 비교(`up -d --dry-run`)하면 app·caddy·partition만 다시 만들어지고 postgres·백업 모니터는 그대로다(운영은 백업 컨테이너도 다시 만들어진다).
  - **열려 있던 7.3.2 화면**: 새로고침 없이 "Excel(전체) → EMR 형식" → 위 "알려진 함정·한계"의 영어 알림(데이터 그대로). 새로고침하면 새 화면 파일을 받고(인증서 오류를 무시하지 않는 브라우저 프로필) 로컬 모드의 자동저장·저장 목록이 그대로 보이고 내보내기 정상.
  - **새 브라우저로 한 바퀴**(로그인 → 작업 화면 → 통계 → 관리자 콘솔 → 프리셋 조회·저장 창): 다른 출처로 나가는 요청 0, 콘솔의 CSP 위반 0(7.3.2 화면은 외부 글꼴 주소·인라인 스크립트로 4건이 있었다), 글꼴 파일 17개 200, 처음 열 때 받는 화면 파일 4개 모두 200.
  - **같은 브라우저 두 탭의 로컬 데이터 삭제 시나리오**(인트라넷 빌드, 실제 서버의 로그인 화면에서): 7개 시나리오 모두 통과.
  - **되돌리기(아래 "롤백 절차" 그대로)**: 7.3.3 폴더에서 `WR_VERSION=7.3.2` → `up -d`. app·백업 모니터만 다시 만들어지고 **postgres·caddy 컨테이너는 그대로**, `migrate` 0 · 0, 42행·데이터 그대로, 계정 전환 19/19(7.3.2 화면), EMR 감사 시나리오는 예상대로 "같은 기록을 두 번 보내면 감사 행은 하나" 한 건만 실패(30/31 — 7.3.2 서버에는 그 수정이 없다), 7.3.2 화면도 압축된 응답으로 정상. 그 상태에서 새로고침하지 않은 7.3.3 화면의 "프리셋 조회"는 한국어 새로고침 안내를 띄웠다.
  - **브라우저 저장 데이터와 되돌리기**: 7.3.3에서 데이터 삭제 → 저장한 저장본을 되돌린 7.3.2 화면이 읽었고, 되돌린 동안 7.3.2 화면이 저장한 것은 다시 올린 7.3.3에서 보이지 않았다(위 롤백 주의의 근거).
  - **다시 7.3.3**: `WR_VERSION=7.3.3` → `up -d` → `migrate` 0 · 0, 데이터 그대로, 계정 전환 19/19, EMR 감사 시나리오 31/31. 같은 브라우저 프로필로 새로고침하면 첫 페이지만 다시 받고 화면 파일은 캐시에서 실렸다.
  - 첫 화면(Docker Caddy 모드, 압축 켜짐): 첫 방문 약 494 KiB·재방문 때 해시 화면 파일은 요청 없이 캐시에서. 압축 없는 host 모드에 해당하는 원본 전송량은 약 1,327 KiB(글꼴 178 KiB 포함).
  - 패키지의 `caddy-host\Caddyfile.host.template`에 응답 압축 지시문이 있고, `caddy-host\install-caddy-host.ps1`은 저장소의 파일과 같다(글자 대조).
  - 시험 기관·사용자·장치는 실행마다 지웠고, 개발 DB는 건드리지 않았다. 7.3.2 패키지 폴더는 읽기만 했다(`SHA256SUMS` 전부 일치).

### 패키지를 만든 뒤 확인된 것 (2026-12-01, 사용자 보고)

> 이 절은 배포 패키지(`7b3422f`)를 만든 뒤에 더했다. 패키지에 동봉된 안내서에는 이 절이 없고, 그 사본에서는 아래 항목들이 "확인하지 못한 것"에 남아 있다.

- **7.3.2 설치본으로 7.3.3 화면 점검**: 위 "배포 전 점검" 4)의 항목을 리허설 서버에서 사람이 직접 확인했다 — 통과, 결함 없음.
- **설정 창 '연결 확인'**: 결과는 "연결됨"으로 표시되고 잠긴 서버 주소 칸에 포트가 보인다(위 "설정·일괄 가져오기·프리셋"에 적은 대로).
- **운영 배포(2026-12-01)**: 위 A ~ E대로 올렸고 B ~ E의 확인 항목이 정상이었다(C의 EMR 감사 기록 확인 포함) — 운영 서버의 Compose에서 올라온 것이다.
- **호스트 Caddy "응답 압축 켜기"**: 운영 서버에서 위 절차대로 켰고 문제가 없었다(`-Reconfigure`가 설정을 바꾸는 경로의 첫 실행).
- **Windows 7 Chrome 109**: 글꼴이 정상으로 보였다.

### 확인하지 못한 것

- **EMR 실기기**: 바뀐 문구의 4번 칸·6번 칸 주입(잘림 위치·줄바꿈), 일괄 추출 — 운영 배포 직후 시범 PC에서.
- host 모드(호스트 Caddy) 경로 전반을 개발 PC에서 — 검증 스택이 Docker Caddy 모드이고 개발 PC에 호스트 Caddy가 설치돼 있지 않다.
- 스위치 파일(`update-policy.json`)이 함께 복사되는 경우 — 개발 PC의 7.3.2 폴더에는 스위치 파일이 없다(명령은 7.3.2 때와 같다).
- 영상 분석 단계의 처음 열기 — 검증 스택에서 영상 분석이 꺼져 있다.
- 독립형 설치본 — 이번에 나가지 않는다.
