# pose-inference (6.0-5 PoC)

단일 클립 RTMPose(ONNX/CPU) 포즈 추정 PoC. 클립 → `keypoints.json`(관절 좌표 시계열)을
오프라인으로 산출한다. **앱/서버와 결선 없음** — 독립 검증용. 실제 추론 위치/큐 결선은 M2 PR D.

> 추론 스택 격리: 의존성(onnxruntime/opencv/rtmlib)은 이 디렉터리 venv 안에만 둔다.
> privacy guard(§8.13): 실제 작업조사 영상·산출 keypoints·모델 가중치는 **커밋 금지**(.gitignore).
> fixtures/ 에는 **synthetic/공개 샘플만**.

## 설치 (호스트 Python 3.10+)
```bash
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt   # Windows
# (모델 가중치는 rtmlib가 최초 실행 시 ~/.cache/rtmlib 로 자동 다운로드)
```

## 실행
```bash
# 1) 클립 1개 → keypoints.json (profile별 fps 샘플링)
.venv/Scripts/python infer_clip.py --input samples/clip.mp4 --output out/keypoints.json --fps 5
.venv/Scripts/python validate_keypoints.py --input out/keypoints.json   # 계약 검증

# 2) keypoints.json → intrinsic clipFeatures (6.0-6a, 자세시간 비율·각도)
.venv/Scripts/python feature_calc.py --keypoints out/keypoints.json --output out/clip_features.json
.venv/Scripts/python validate_keypoints.py --input out/clip_features.json --schema schema/clip_features.schema.json

# 계산 로직 골든 테스트(합성 keypoints, 의존성 불필요)
.venv/Scripts/python test_feature_calc.py
```

## feature 계산 (6.0-6a)
- `feature_calc.py`: keypoints → **intrinsic clipFeatures**(클립 시간 중 자세 비율·각도). 규칙은
  `feature_config.json`(버전관리: 각도 정의·임계값·OneEuro·품질). PoC 범위 = 자세시간/각도
  (squatDuration 무릎각<90°, overheadHours 손목>어깨 OR 상완거상≥90°, neckFlexion>20°, trunkPostureG peak각 candidate).
- **per-day 환산 아님**: `hours_per_day`/`cyclesPerDay`는 공정 활동시간(수기)과 결합하는 별도 단계(PR D1).
- 계약: `schema/clip_features.schema.json`(canonical) + `shared/contracts/clipFeatures.ts`(zod).
- 반복(cyclesPerMinute/cycleSeconds)은 별도 알고리즘 → 후속.

## 계약 (drift 방지)
- **canonical**: `schema/keypoints.schema.json` (JSON Schema)
- **Node 미러**: `shared/contracts/poseKeypoints.ts` (zod) — `PoseKeypointsSchema`
- Node 테스트(`shared/contracts/__tests__/poseKeypoints.test.ts`)가 synthetic fixture를 zod로 검증(CI).
- Python `validate_keypoints.py`가 산출물을 JSON Schema로 검증(아래 CI 정책).

## 모델
`models/manifest.json` 참조(detector=YOLOX-tiny, pose=RTMPose-s, COCO17). PRD의 RTMDet은 교체 가능
어댑터로 후속 교체(§8.14). sha는 `sourceArchiveSha256`(다운로드 zip)·`onnxSha256`(실행 .onnx, recipe에
들어가는 값)으로 분리. 가중치 미반입(dev)이면 `weightsComplete=false` → recipe `status='unverified'`.

### body 상위 티어 (6.0-14, `--pose-tier`)
`infer_clip.py --pose-tier standard|high|auto` (기본 standard=기존 rtmpose-s 그대로, **body 전용** —
wholebody는 경고 후 무시):

- `auto`(운영 권장, GPU 서버): **l 추정기 자체를 cuda로 build해 2단 검증(세션 EP + 더미 워밍업)** 통과 시에만
  `pose-body-l`(rtmpose-l) 사용. 실패·미반입 시 tier만 s로 강등하고 `--device` 계약은 유지
  (`--device cuda`면 s/cuda, CPU 폴백 없음). **CPU-l 경로는 어떤 조합에서도 없음**(CPU에서 l은 s 대비 ~40% 느림).
- `high`(dev 디버그 전용): l+cuda 강제 — 불가 시 에러 exit. 운영 env(`VIDEO_POSE_TIER`)는 standard|auto만 허용.
- **운영 디버깅 — "지금 s인지 l인지"**: tier 강등 사유는 keypoints JSON에 남지 않고 stderr 경고뿐이다
  (`fallbackReason`은 device 폴백 전용). 사용 모델 확인은 keypoints/recipe의 `modelName`
  (`rtmlib:body:performance-l`)·`modelVersion`(`rtmlib-…/body-l`)·`poseSha256`으로 한다.
- 근거·실측: `docs/VIDEO_GPU_BENCH_6013.md`(l/cuda ≈ s/cpu 속도, 실작업영상 정성비교 l 전지표 우위).

### 에어갭 반입·컨테이너화 (6.0-9 PR-B)
운영(에어갭)은 가중치를 이미지에 굽는다. dev는 rtmlib가 `~/.cache`로 자동 다운로드(폴백).
`model_loader.build_body()`가 분기: `POSE_MODELS_DIR`(미설정 시 `./models`)에 manifest의 `.onnx`가
모두 있으면 `Body(det=…, pose=…)`로 baked 경로 주입(인터넷 불필요), 없으면 `mode="lightweight"` 자동다운로드.

```powershell
# 1) 온라인 빌드 PC에서 1회: 가중치 다운로드 + manifest sha/weightsComplete 확정 (models/*.onnx는 커밋 금지)
.\scripts\fetch-pose-weights.ps1

# 2) 이미지 빌드(가중치 baked, code commit 주입)
docker build -f server/Dockerfile --build-arg WR_GIT_COMMIT=$(git rev-parse HEAD) -t wr-app-server .

# 3) 에어갭 검증(§8.14): 인터넷 없이 infer_clip + sample_detect 둘 다 성공해야 통과
docker run --rm --network none -v ${PWD}/services/pose-inference/samples:/clips:ro wr-app-server `
  /opt/pose-venv/bin/python /app/pose-inference/infer_clip.py --input /clips/clip.mp4 --output /tmp/k.json --fps 5
docker run --rm --network none -v ${PWD}/services/pose-inference/samples:/clips:ro wr-app-server `
  /opt/pose-venv/bin/python /app/pose-inference/sample_detect.py --input /clips/clip.mp4 --output /tmp/c.json
```

## CI 정책
- **상시(CI)**: 계약/스키마 검증(Node zod 테스트). 가중치·런타임 불필요.
- **`npm run check:full` — "python unit tests (pose, light)"**: cv2 · onnxruntime · rtmlib · 가중치 없이 도는 시험만 pytest로 돈다 —
  `test_arg_checks.py` · `test_feature_calc.py` · `test_keypoint_layout.py` · `test_validate_set.py`. 통계 엔진 테스트 이미지(`services/stats-engine/Dockerfile.test`,
  Python 3.11 · numpy · jsonschema)를 다시 쓰므로 **운영 pose 이미지의 버전 대조가 아니다**. `test_validate_set.py`가 소스 폴더에
  파일을 쓰므로 컨테이너 안에서 필요한 파일만 복사한 뒤 돌린다.
- **수동(로컬 pose 환경 `.venv`)**: 런타임 · 가중치가 필요한 시험 — `test_model_loader.py`(rtmlib) · `test_det_interval.py` ·
  `test_overlay_frames.py` · `test_wholebody_smoke.py`(cv2 · 가중치). 각각 `.venv/Scripts/python <파일>`로 돌려 `ALL PASS`를 본다.
- **opt-in(수동)**: 실제 ONNX 추론 smoke — `RUN_POSE_INFERENCE_TESTS=1` 일 때만(가중치 다운로드 필요).

## PoC 성능 메모 (dev, CPU)
- 768×432 people-detection.mp4, 2fps 샘플 30프레임: ~31ms/frame (YOLOX-tiny + RTMPose-s, onnxruntime CPU).
- 실측 목표(1분 클립 처리시간·동시 1건 큐·취소/만료/재시도)는 PR D에서 서버 워커로 확정.
