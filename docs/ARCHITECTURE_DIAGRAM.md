# Architecture Diagram

code-review-graph 기반 아키텍처 다이어그램 (407 nodes, 2852 edges, 49 communities)

## 범례
- **초록(module)**: 평가 모듈 (knee, spine, shoulder)
- **파랑(core)**: 공유 UI 컴포넌트
- **주황(svc)**: 서비스 레이어 (데이터 동기화, 스토리지)
- **보라(util)**: 유틸리티 (계산, 내보내기, 마이그레이션)
- **회색(infra)**: 인프라 (Electron IPC, Vercel API)

## Diagram

```mermaid
graph TB

    subgraph APP["App.jsx - Entry Point"]
        c127["App / Router<br/>(25 nodes)"]
    end

    subgraph MODULES["Evaluation Modules"]
        KNEE["Knee Module<br/>(knee)"]
        SPINE["Spine / MDDM<br/>(spine)"]
        SHOULDER["Shoulder Module<br/>(shoulder)"]
    end

    subgraph CORE_COMP["Core Components"]
        BATCH["BatchExport / PatientList<br/>(12)"]
        FORMAT["ResultPanel / Format<br/>(12)"]
        BASIC["BasicInfoForm<br/>(6)"]
        DIAG["DiagnosisForm<br/>(4)"]
        AIPANEL["AIAnalysisPanel<br/>(3)"]
        SETTINGS["SettingsModal<br/>(4)"]
    end

    subgraph CORE_SVC["Core Services"]
        STATUS_SVC["statusSync<br/>(22)"]
        WORKSPACE["workspaceService<br/>(15)"]
        PATIENT_SVC["patientRecords<br/>(12)"]
        REMOTE["remoteStorageService<br/>(9)"]
        ANALYZE["analysisClient<br/>(5)"]
    end

    subgraph CORE_UTILS["Core Utils"]
        EXPORT["excelExport<br/>(22)"]
        CALC1["calculations<br/>(17)"]
        COMPUTE["computeCalc<br/>(13)"]
        MIGRATE["data migration<br/>(8)"]
        STORAGE["storage<br/>(4)"]
    end

    subgraph AUTH["Auth"]
        SESSION["session<br/>(9)"]
        AUTHCTX["AuthContext<br/>(4)"]
    end

    subgraph HOOKS["Hooks"]
        USE_AI["useAIAnalysis<br/>(2)"]
        USE_PATIENT["usePatientList<br/>(3)"]
        USE_INTRANET["useIntranet<br/>(3)"]
    end

    subgraph ELECTRON["Electron Desktop"]
        MAIN["main.js + main/** / IPC"]
        EMR["EmrHelper.cs<br/>(45)"]
    end

    subgraph API["Vercel Serverless"]
        API_HANDLER["api/analyze.js<br/>(4)"]
    end

    %% App -> Core
    c127 --> WORKSPACE
    c127 --> PATIENT_SVC

    %% Workspace orchestrates
    WORKSPACE -->|18| STATUS_SVC
    WORKSPACE --> PATIENT_SVC
    WORKSPACE --> REMOTE

    %% Services
    REMOTE --> PATIENT_SVC
    STATUS_SVC --> REMOTE

    %% Auth
    AUTHCTX --> SESSION
    USE_AI --> AUTHCTX
    USE_AI --> ANALYZE

    %% AI path branching
    ANALYZE -->|web| API_HANDLER
    ANALYZE -->|electron| MAIN

    %% Modules use utils
    KNEE --> CALC1
    SPINE --> COMPUTE
    KNEE --> EXPORT
    SPINE --> EXPORT

    %% Components
    BATCH --> PATIENT_SVC
    BATCH --> EXPORT
    AIPANEL --> USE_AI

    %% Electron
    MAIN --> EMR

    %% Styles
    classDef module fill:#4CAF50,stroke:#388E3C,color:#fff
    classDef core fill:#2196F3,stroke:#1565C0,color:#fff
    classDef svc fill:#FF9800,stroke:#E65100,color:#fff
    classDef util fill:#9C27B0,stroke:#6A1B9A,color:#fff
    classDef infra fill:#607D8B,stroke:#37474F,color:#fff

    class KNEE,SPINE,SHOULDER module
    class BATCH,FORMAT,BASIC,DIAG,AIPANEL,SETTINGS core
    class STATUS_SVC,WORKSPACE,PATIENT_SVC,REMOTE,ANALYZE svc
    class EXPORT,CALC1,COMPUTE,MIGRATE,STORAGE util
    class MAIN,EMR,API_HANDLER infra
```

## 통계 엔진 · 영상 분석 Python 경계 (Phase 4 구간 A)

위 그림은 클라이언트 쪽만 그린다. 서버가 Python 자식 프로세스를 부르는 두 경로의 "한 곳" 규칙은 아래와 같다(ADR 0004).

```mermaid
graph LR
    subgraph CONTRACTS["shared/contracts (@wr/contracts)"]
        CONST["statsEngineConstants.ts<br/>프로토콜 버전 · 상한"]
        PROTO["statsEngineProtocol.ts<br/>요청 봉투 6종 (zod/v4)"]
    end

    GEN["scripts/gen-engine-schema.mjs<br/>(gen:engine-schema / verify:engine-schema)"]
    SCHEMA["services/stats-engine/schema/<br/>request.schema · limits · version.json"]

    subgraph SERVER["server/src"]
        ENGINE["stats/engine/<br/>protocol.ts · limits.ts · subprocess.ts"]
        POSEARGS["workers/poseArgs.ts<br/>pose 스크립트 인자 빌더"]
        POSEOUT["workers/poseOutputs.ts<br/>keypoints · probe 출력 검사"]
    end

    subgraph PY["services (Python)"]
        ANALYZE["stats-engine/analyze.py · protocol.py"]
        POSE["pose-inference/<br/>infer_clip · feature_calc · sample_detect · probe_device"]
    end

    CONST --> PROTO
    PROTO --> GEN
    CONST --> GEN
    GEN --> SCHEMA
    SCHEMA --> ANALYZE
    CONST --> ENGINE
    ENGINE -->|"stdin JSON + STATS_ENGINE_MAX_INPUT_BYTES"| ANALYZE
    POSEARGS -->|argv| POSE
    POSE -->|"keypoints.json · stdout"| POSEOUT
```

- 요청 구조 · 상한 · 버전은 계약 파일만 고친다. 생성된 JSON과 계약이 다르면 `check`의 `engine schema` 단계가 실패한다. 서버 운영 경로는 `statsEngineConstants.ts`만 읽는다(`zod/v4`는 시험 · 생성기 전용).
- 입력 바이트 상한은 서버가 먼저 검사하고, 같은 값을 환경 변수로 넘겨 `analyze.py`도 그만큼만 읽는다.
- pose 스크립트 인자는 `poseArgs.ts` 한 곳에서 만들고 시험이 각 스크립트의 argparse 정의와 대조한다. Python 쪽도 범위 밖 값을 argparse에서 거부한다(`arg_checks.py`).

## 팔꿈치 · 손목 계산 코드 (Phase 4 구간 B)

두 모듈의 계산 코드는 같은 순서의 같은 로직이라 `packages/analytics-core/modules/upperLimb/`의 팩토리 한 벌을 쓰고, 모듈마다 다른 값은 모듈 파일에 그대로 둔다.

```mermaid
graph LR
    subgraph UL["analytics-core modules/upperLimb (엔트리 아님)"]
        FX["createExtractors.ts<br/>통계 변수 추출"]
        FN["legacyNormalize.ts<br/>옛 저장 형식 정규화"]
        FD["derived.ts<br/>플래그 · 등급 · 서술 · 전체 계산"]
    end

    subgraph EL["modules/elbow · modules/wrist (엔트리)"]
        CONST2["constants.ts · metadata.ts<br/>값 표 · 변수 정의 (모듈마다)"]
        MOD["extractors · legacyNormalize · derived<br/>표 · 문구 · BK 분기 switch + 얇은 공개 함수"]
    end

    CLIENT["src/modules/{elbow,wrist}/utils/dataConfig.ts<br/>옵션 표 · 분기 필드 · BK 추론 재수출"]

    MOD --> FX
    MOD --> FN
    MOD --> FD
    CONST2 --> MOD
    CONST2 --> CLIENT
    MOD --> CLIENT
```

- 공개 이름 · 시그니처 · 엔트리 export는 팩토리 전과 같다. 팩토리 파일은 tsup 엔트리가 아니고(CJS는 엔트리마다 한 벌씩 들어간다) 모듈 수준의 변하는 상태를 두지 않는다.
- 모듈 사이의 차이(필드 목록과 순서 · 라벨 · 임계값 · 패턴 플래그 · 서술 낱말 · BK 분기)는 "고치지" 않고 모듈 파일에 지금 값 그대로 적는다. 결과는 `packages/analytics-core/__tests__/__goldens__/upper-limb-{elbow,wrist}.json`이 고정한다.
- 클라이언트 쪽 정규화(`src/modules/_shared/upperLimb/dataFactories.ts`)는 core 정규화와 합치지 않는다(경계 동작 차이가 골든에 얼어 있다).
