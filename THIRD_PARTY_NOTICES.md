# 제3자 고지 (Third-Party Notices)

이 저장소의 빌드 결과물(웹 `dist/web`·Electron `dist/electron`)에 함께 실리는 제3자 자료 가운데, 소스 코드 패키지와 달리 결과물에 파일 그대로 들어가 별도 고지가 필요한 것을 적는다.

## 글꼴

빌드할 때 `node_modules`의 글꼴 파일(woff2·woff)이 `assets/`로 복사되어 결과물에 실린다(REFACTORING_ROADMAP Phase 2 P2-96b). 라이선스 전문은 결과물의 `licenses/`(저장소의 `public/licenses/`)에 있다.

| 글꼴 | 패키지(버전) | 저작권 | 라이선스 | 전문 |
|---|---|---|---|---|
| Pretendard(가변, 'Pretendard Variable') | `pretendard` (1.3.9) | Copyright (c) 2021, Kil Hyung-jin, with Reserved Font Name Pretendard | SIL Open Font License 1.1 | `public/licenses/Pretendard-OFL-1.1.txt` |
| IBM Plex Mono(라틴 400·500·600) | `@fontsource/ibm-plex-mono` (5.3.0) | Copyright 2017 IBM Corp. | SIL Open Font License 1.1 | `public/licenses/IBM-Plex-Mono-OFL-1.1.txt` |

글꼴 파일은 고치지 않고 패키지가 주는 그대로 싣는다. 두 패키지는 빌드에만 쓰므로 `devDependencies`에 둔다(electron-builder는 `dependencies`의 패키지를 설치본에 함께 넣는다).
