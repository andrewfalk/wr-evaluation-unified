# 독립형 저장소 (유지보수용)

독립형 설치본(Electron, 인트라넷 서버 없이 쓰는 판)이 환자 데이터·설정·사용자 프리셋과 AI API 키를 어떻게 저장하는지 정리한다.
REFACTORING_ROADMAP Phase 3 구간 B(P3-23 ~ P3-29)에서 만들었다. 코드가 정본이고, 이 문서는 길잡이다 — 규칙을 바꾸면 여기도 고친다.
사용자에게 건네는 안내는 [`STANDALONE_DATA_GUIDE.md`](STANDALONE_DATA_GUIDE.md).

인트라넷 설치본은 이 저장소를 쓰지 않는다(데이터는 서버에 있다). 인트라넷 설치본이 이 저장소를 읽는 것은 서버로 옮기는 이관 한 번뿐이다(아래 "인트라넷 이관").

## 한눈에

| 무엇 | 어디(`%APPDATA%\<앱>\wr-eval-data\` 아래) | 코드 |
|---|---|---|
| 정본 데이터(세대) | `secure\gen-<n>\` — 항목마다 `*.enc`(`safeStorage` 봉투) | `electron/main/fs/secureStore.js` |
| 어느 세대가 정본인가 | `store-pointer.json`(포인터) · 세대 폴더의 `ACTIVE` · `PREPARED` | `electron/main/fs/storeState.js` |
| 저장소 기록(미해결 · 재부팅 확인 · 보관 · 마지막 백업 등) | `store-meta.json` | `storeState.js` · `storeFacade.js` |
| 이전 전 평문 원본 보관 | `plain-archive\`(목록 `manifest.json`) | `electron/main/fs/plainArchive.js` |
| 지연 삭제함(바뀐 옛 사본) | `secure\gen-<n>\pending-delete\<묶음>\` | `storeFacade.js` |
| AI API 키 | `secure\secrets.enc` · 표식 `secure\secrets.established` | `electron/main/secrets/aiKeyStore.js` |
| 열쇠 사본(원래 열쇠로 되돌리기) | `secure\keybackup` | `electron/main/fs/storeLocked.js` |
| 저장소 잠금(한 프로세스만) | `store.lock` | `electron/main/fs/plainMigration.js` |

연결부는 `electron/main/fs/storeRuntime.js`(창을 만들기 전에 저장소를 준비하고, 주기 작업·잠김 동작·다시 불러오기 관찰을 맡는다). 화면과 주고받는 채널은 `electron/main/ipc/{fs,store,aiKey,backup}.js`, 채널 → 타깃 표는 `electron/ipcGuard.js`.

## 암호화

- Electron `safeStorage`(Windows DPAPI — 그 PC의 그 Windows 사용자 계정에 묶인 열쇠)로 항목마다 봉투를 씌운다. 열쇠는 userData의 `Local State`(`os_crypt.encrypted_key`)에 있다.
- **처음부터 암호화를 쓸 수 없는 PC는 평문 유지**(옛 경로 `wr-eval-data\*.json` 그대로) + 상시 알림. **한 번이라도 암호화본이 정본이 된 PC는 평문으로 돌아가 쓰지 않는다** — 암호화를 쓸 수 없거나 풀지 못하면 잠그고 알린다(사용자 결정 ①).
- 시작 때 키 확인 파일(`secure\keycheck.enc`)로 열쇠가 바뀌었는지 가린다(`key_changed` 잠김). 새 데이터 폴더에서는 열쇠가 약 10초 뒤에야 디스크에 적히므로, 정본 전환은 "디스크의 `Local State`에 열쇠 칸이 있다"를 직접 확인한 뒤에만 한다.

## 첫 실행 이전(평문 → 암호화)

창을 만들기 전에 한다. 옛 평문을 엄격하게 읽어 새 세대(`gen-1`)에 쓰고 되읽어 대조 → 포인터를 한 번 써서 정본을 바꾼다(`committed`) → 대조된 원본을 `plain-archive\`로 옮긴다(`done`). 끊겨도 다음 시작이 이어 간다(전수 실패 주입 시험 — `electron/__tests__/storeMigration*.test.js`). 큰 평문(20 MB 이상)이면 고정 문구의 안내 창을 먼저 띄운다.

## 지우는 규칙(원칙 4 · 사용자 결정 K)

- 옛 사본은 바로 지우지 않는다. 새 사본으로 바뀐 옛 사본은 지연 삭제함으로 옮기고, **새 사본이 "디스크에 확실히 남았다"(재부팅 확인 — 새 사본을 쓴 뒤 PC가 다시 부팅됐고 그 뒤에도 읽힘)는 것을 확인한 뒤에만** 자동으로 지운다. 재부팅은 가동 시간 두 원천(`os.uptime` · `process.hrtime`)이 같은 관찰 간격에서 둘 다 줄었을 때만 센다(`electron/main/fs/bootClock.js`).
- 이전 전 평문 원본(`plain-archive\`)은 14일 + 재부팅 확인 + 항목별 재확인 뒤 자동으로 지운다. 설정 화면에서 바로 지울 수 있다.
- 사용자가 "확인하고 버리기"로 치운 파일은 자동으로 지우지 않는다(결정 J).

## 미해결 · 잠김

- **미해결**: 읽지 못한 항목 · 규칙에 안 맞는 이름 · 끊긴 쓰기의 임시 파일 · 옮긴 뒤 새로 생긴 평문 등. 그 항목(과 그 목록)은 확인 전까지 쓰지 않는다. 설정 화면 · 상시 띠에 보이고, 항목마다 셸이 알려 준 푸는 동작(다시 읽기 · 들이기 · 복구본으로 들이기 · 확인하고 버리기)을 셸 확인 창을 거쳐 한다. 미해결 목록은 세대별로 나뉜다(`meta.unresolvedGen` · `unresolvedStash` — 다른 세대의 항목을 지금 세대에서 풀지 않게).
- **잠김**: 상태 파일을 읽지 못함 · 세대가 모호함 · 열쇠가 바뀜 · 암호화를 쓸 수 없음 · 개발 실행이 설치본의 데이터 폴더를 씀 등. 작업 화면 대신 잠김 화면이 뜨고, 셸이 알려 준 푸는 동작(다시 시도 · 세대 고르기 · 떼어 두고 새로 시작 · 원래 열쇠로 되돌리기)만 보인다.

## 세대 · 백업

- 세대를 바꾸는 길은 하나다(가져오기 적용 · 되돌리기 · 준비분 열기 · 모호 상태에서 고르기): 쓰기 관문을 닫고 → 포인터를 한 번 쓴다(`pendingSettingsResync=true` 포함) → `ACTIVE` → 화면이 셸의 설정으로 localStorage 사본을 맞추고 알린다(`store-settings-resynced`) → **셸이 관찰을 켠 뒤 직접 창을 다시 불러오고, 그 뒤 시작된 메인 프레임 불러오기가 끝난 것을 보고서야** 쓰기를 연다(`storeRuntime.attachReloadWatcher`). 그 전에는 작업 화면을 띄우지 않는다. 끝에서 끝까지 확인: `node scripts/dev/store-e2e.mjs`(장면 E).
- 포인터가 가리키지 않는 세대는 자동으로 지우지 않는다. 준비 완료 목록(`PREPARED`)과 전부 맞으면 "준비분"(통째로 열 수 있다), 아니면 "복구 원천"(항목 하나씩 새 저장 목록으로 들이거나 지운다). `ACTIVE`가 있는데 가리키지 않으면 모호 잠김(사용자가 고른다 — 결정 L).
- **백업 파일**(`.wrbackup`, `electron/main/backup/backupFormat.js`): 44바이트 머리글 + AES-256-GCM(머리글 = AAD) · scrypt(`N=2^15, r=8, p=3`) · 압축한 프레임 열 · 첫 프레임은 목록표. 인증이 끝나기 전에는 본문을 해석하지 않는다. 크기 상한 파일 100 MB · 내용 100 MB. 설정의 API 키 칸은 담지 않는다. 프레임 검증기는 하나 — 내보내기의 마지막 확인과 가져오기가 같이 쓴다.
- **내보내기**: 막힘 확인 → 저장 창 → userData 아래 경로 거부(실제 경로로) → 한 동기 구간에서 여섯 가지를 엄격 읽기 → 임시 파일 → 다시 읽어 풀어 보기 → 이름 바꿔 넣기 → 마지막 백업 날짜. 평문 유지 PC에서도 된다.
- **가져오기**: 바꾸기 + 직전 상태 한 벌 보관(결정 2, 합치기 없음). 암호화 모드에서만(결정 C). API 키 정리가 끝나야 한다. 준비(지금 데이터를 건드리지 않음) → 화면의 초안·요약 확인 → 적용(직전 상태를 지워야 하면 셸이 묻는다). 직전 상태는 되돌리기(맞바꿈) · 바로 지우기 · 14일 + 재부팅 확인 뒤 자동 정리.

## AI API 키

- 키의 정본은 셸의 `secrets.enc`(암호화 모드) 또는 설정 파일의 키 칸(평문 유지 모드). 화면에는 "저장됨"만 보이고 값은 넘기지 않는다. AI 요청은 셸이 키를 붙인다.
- 옛 localStorage의 키는 1회 정리로 셸에 들인 뒤, 그 쓰기의 재부팅 확인이 끝나면 화면이 뺀다. 암호화 모드에서 정리가 끝나면 `settings.enc` · 보관 `settings.json` · 떼어 둔 폴더의 평문 설정에서 키 칸을 지운다(키가 든 원래 파일은 지연 삭제함에 두고 `secrets.enc`가 읽힐 때만 지운다).
- 한 번 만든 `secrets.enc`가 사라지면(`secrets_missing`) 빈 문서로 다시 만들지 않는다 — 설정 화면의 [키 저장소 비우기](셸 확인 창)로만 다시 시작한다.

## 인트라넷 이관

인트라넷 셸의 `migration-load-local-data`(`electron/migrationDataReader.js`)가 이 저장소를 **같은 시작 판정으로 읽기만** 한다 — 평문(이력이 없을 때만) · 암호화(`committed`·`done`). 하나라도 온전하지 않으면 일부만 내주지 않고 `blocked`(`store_locked` · `store_migrating` · `store_unresolved`)를 돌려준다. 화면은 인트라넷 preload의 `migrationReaderFormat`이 2 미만이면(옛 셸) 이관을 시작하지 않는다.

## 시험 · 확인 도구

- 단위 · 하네스 시험: `electron/__tests__/store*.test.js` · `backup*.test.js` · `aiKey*.test.js` · `migrationDataReader.test.js` · `standaloneSettingsShell.test.js`. 메인 프로세스를 가짜 electron으로 그대로 돌리는 하네스 `scripts/lib/mainHarness.cjs`.
- 끝에서 끝까지(실제 Electron, 매번 새 임시 userData): `npm run build:electron && node scripts/dev/store-e2e.mjs`(장면 A ~ E). `npm run check`에는 들어 있지 않다.
- 실측 도구: `scripts/dev/safestorage-probe.cjs`(S0) · `scripts/dev/keyrestore-probe.cjs`(열쇠 되돌리기).
- 개발 실행은 기본으로 별도 데이터 폴더를 쓰고, 설치본의 데이터 폴더를 가리키면 저장소를 열지 않는다(결정 I).
