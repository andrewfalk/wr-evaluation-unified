<#
.SYNOPSIS
    Builds Docker images and assembles an air-gapped offline deployment package.

.DESCRIPTION
    Produces release/wr-evaluation-unified-{VERSION}-intranet/ containing
    everything needed to install on an intranet server without internet access.
    Secrets (.env files, private keys, DB dumps) are explicitly excluded.

    The Electron installer is NOT built by this script (only the three Docker images are).
    Build it first with `npm run electron:build:intranet`; the script then verifies the
    resulting latest.yml/canary.yml + installer against the release version (package.json)
    BEFORE any image build or package-directory cleanup, and aborts on a mismatch so a
    stale installer from a previous release can never be packaged under a new version.

.PARAMETER Version
    Package version (semver). If omitted, read from package.json.

.PARAMETER SkipBuild
    Skip Docker image builds and use existing local images.
    The three required images must already exist with the correct tag.

.PARAMETER ExcludeBaseImages
    Exclude postgres:16-alpine and caddy:2-alpine from wr-images.tar.
    By default base images ARE included because the package targets air-gapped
    intranet servers that cannot pull from Docker Hub.
    Use this flag only when the target server has verified internet access to Docker Hub.

.PARAMETER ElectronInstallerPath
    Explicit path to the intranet Electron installer .exe (recommended).
    If omitted, the script searches release\ (electron-builder's directories.output)
    for the .exe referenced by the chosen -UpdateChannel's metadata file
    (latest.yml/canary.yml) — NOT simply the newest .exe by timestamp, since stale
    artifacts left in release\ from a previous build could otherwise be paired with
    the wrong metadata file. When -ElectronInstallerPath IS given, its containing
    directory is used as the search directory for the matching metadata/blockmap.

.PARAMETER UpdateChannel
    Which electron-updater channel's metadata file to package: "latest" (default)
    or "canary". Determines whether latest.yml or canary.yml (plus its installer
    and .blockmap) gets copied into electron/ — see docs/INTRANET_DEPLOYMENT.md
    "자동 업데이트" section for the full canary rollout procedure.

.PARAMETER AllowMissingElectronInstaller
    Opt-out escape hatch: by default the script FAILS if -UpdateChannel's metadata
    file (latest.yml/canary.yml) isn't found, since electron-updater is now a
    required runtime dependency and a package silently missing its installer
    defeats the point of air-gapped delivery. Pass this switch only for
    intentionally server-only exports (e.g. a hotfix that doesn't touch the
    Electron shell) — in that case a PLACEHOLDER.txt is written instead.

.PARAMETER UpdateSigningKey
    Path to the Ed25519 PRIVATE key used to sign -UpdateChannel's metadata file
    (scripts/sign-update-feed.mjs). REQUIRED whenever an Electron installer is
    packaged (unless -AllowUnsignedUpdateFeed): the shell (7.1.4+) only downloads an
    update after verifying <channel>.yml.sig against the public key built into it, so a
    package whose updates/ holds an unsigned feed would make every shell reject updates.
    The script signs release\<channel>.yml BEFORE the pre-flight (nothing is packaged if
    signing or verification fails), copies the yml + .sig pair, and re-verifies the copied
    files. If the key file is passphrase-protected, set $env:WR_UPDATE_SIGNING_PASSPHRASE
    in the same PowerShell window first (never put it in .env.production or on the server).
    Keep the key OUTSIDE this repository and outside cloud-synced folders.

.PARAMETER AllowUnsignedUpdateFeed
    Opt-out escape hatch: package the installer WITHOUT signing the update feed. Shells
    (7.1.4+) will refuse every update from such a package (fail-closed); only use it for
    a package that is installed fresh and never meant to update through the feed.
    Recorded as updateFeedSigned=false in release-manifest.json. Cannot be combined with
    -UpdateSigningKey.

.PARAMETER NoZip
    Create the package directory but skip the .zip archive.

.PARAMETER ExcludeCaddyHost
    Opt-out escape hatch: by default the script FAILS unless caddy\windows-amd64\caddy.exe
    exists and matches the SHA-512 pinned in caddy\caddy-windows-amd64.sha512 (run
    scripts\fetch-caddy.ps1 first). The verified caddy.exe + LICENSE go into caddy-host\
    for the Windows host Caddy service (release B). Pass this switch only for a package
    that intentionally ships without the host Caddy; recorded as caddyHost.included=false.

.EXAMPLE
    # Standard: includes ALL images (app + base), suitable for air-gapped install
    .\scripts\export-offline-package.ps1

    # Explicit installer directory (recommended when both build targets exist)
    .\scripts\export-offline-package.ps1 -ElectronInstallerPath "release\직업성 질환 통합 평가 프로그램 Setup 6.5.0.exe"

    # Canary channel package
    .\scripts\export-offline-package.ps1 -UpdateChannel canary

    # Standard release with a signed update feed (key outside the repo; set the passphrase env var first if the key is encrypted)
    .\scripts\export-offline-package.ps1 -UpdateSigningKey "D:\wr-keys\update-signing-private.pem"

    # Server-only export — no Electron shell change this release
    .\scripts\export-offline-package.ps1 -AllowMissingElectronInstaller

    # Exclude base images (target has Docker Hub access)
    .\scripts\export-offline-package.ps1 -ExcludeBaseImages

    # Explicit version, skip rebuild (CI reuse of previously built images)
    .\scripts\export-offline-package.ps1 -Version "5.0.0" -SkipBuild
#>
[CmdletBinding()]
param(
    [string]$Version               = "",
    [string]$ElectronInstallerPath = "",
    [string]$UpdateChannel         = "latest",
    [switch]$SkipBuild             = $false,
    [switch]$ExcludeBaseImages     = $false,
    [switch]$NoZip                 = $false,
    [switch]$AllowDirty            = $false,
    [switch]$AllowMissingElectronInstaller = $false,
    [string]$UpdateSigningKey      = "",
    [switch]$AllowUnsignedUpdateFeed = $false,
    [switch]$ExcludeCaddyHost      = $false
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

if ($UpdateChannel -ne "latest" -and $UpdateChannel -ne "canary") {
    Write-Error "-UpdateChannel must be 'latest' or 'canary' (got '$UpdateChannel')"
    exit 1
}
$UpdateMetadataFileName = "$UpdateChannel.yml"

# 업데이트 피드 서명(HF8). 기본은 서명 필수 — 서명 없는 피드가 든 패키지는 7.1.4 이후 셸이 모든 업데이트를 거부(fail-closed)한다.
# 서명 없이 만드는 것은 -AllowUnsignedUpdateFeed로 명시한 경우뿐이다(키와 함께 줄 수 없다).
if ($AllowUnsignedUpdateFeed -and $UpdateSigningKey) {
    Write-Error "-AllowUnsignedUpdateFeed 와 -UpdateSigningKey 는 함께 쓸 수 없습니다. 서명하려면 -AllowUnsignedUpdateFeed 를 빼세요."
    exit 1
}
$SignUpdateFeed = -not $AllowUnsignedUpdateFeed

# ── Helpers ──────────────────────────────────────────────────────────────────

function Write-Step([string]$msg) {
    Write-Host ""
    Write-Host "==> $msg" -ForegroundColor Cyan
}

function Write-Ok([string]$msg)   { Write-Host "    OK  $msg" -ForegroundColor Green  }
function Write-Warn([string]$msg) { Write-Host "    WARN $msg" -ForegroundColor Yellow }

function Write-Utf8NoBom([string]$path, [string]$content) {
    $enc = New-Object System.Text.UTF8Encoding $false
    [System.IO.File]::WriteAllText($path, $content, $enc)
}

function Copy-Required([string]$src, [string]$destDir) {
    # -LiteralPath: 한글/특수문자 파일명이 와일드카드로 해석되면 일치 0건이어도 Copy-Item이 오류 없이
    # 지나간다(설치본이 패키지에서 조용히 빠졌던 원인). 복사 후 존재까지 확인해 빠지면 중단한다.
    if (-not (Test-Path -LiteralPath $src -PathType Leaf)) { Write-Error "복사할 파일이 없습니다: $src"; exit 1 }
    Copy-Item -LiteralPath $src -Destination $destDir
    $dest = Join-Path $destDir (Split-Path $src -Leaf)
    if (-not (Test-Path -LiteralPath $dest -PathType Leaf)) { Write-Error "복사 후 파일이 없습니다: $dest"; exit 1 }
}

function Assert-DockerCmd([string]$desc) {
    if (-not $?) { Write-Error "$desc failed (exit code $LASTEXITCODE)"; exit 1 }
}

# ── Version ───────────────────────────────────────────────────────────────────

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

if (-not $Version) {
    $pkgJson = Join-Path $RepoRoot "package.json"
    if (Test-Path $pkgJson) {
        # package.json은 BOM 없는 UTF-8. PS 5.1 Get-Content는 BOM 없으면 시스템 ANSI(CP949)로
        # 읽어 한글이 깨지고 ConvertFrom-Json이 실패하므로 .NET API로 명시적 UTF-8 읽기.
        $raw = [System.IO.File]::ReadAllText($pkgJson, [System.Text.Encoding]::UTF8)
        $Version = ($raw | ConvertFrom-Json).version
    }
}
if (-not $Version) {
    # -c core.excludesFile= : 릴리즈 PC 전역 excludesFile 권한 경고가 Stop 정책에서 스크립트를 죽이지 않게.
    $gitTag = git -C $RepoRoot -c core.excludesFile= describe --tags --exact-match 2>$null
    if ($LASTEXITCODE -eq 0 -and $gitTag) {
        $Version = $gitTag.Trim() -replace '^v', ''
    }
}
if (-not $Version) {
    Write-Error "Cannot determine version. Set 'version' in package.json or pass -Version."
    exit 1
}

# ── Image names ───────────────────────────────────────────────────────────────

$APP_IMAGE     = "wr-app-server:$Version"
$MONITOR_IMAGE = "wr-backup-monitor:$Version"
$BACKUP_IMAGE  = "wr-backup:$Version"

# ── Git commit (build-arg + manifest 동일 기록 — recipe code commit 출처 일치, 6.0-9) ──
# 릴리즈 PC에 따라 git이 전역 excludesFile 권한 경고를 stderr로 낼 수 있고($ErrorActionPreference=Stop +
# PSNativeCommandUseErrorActionPreference 환경에선 그게 스크립트를 죽임), -c core.excludesFile= 로 비활성화
# + EAP를 잠시 Continue로 두고 stderr를 버려 안전 캡처한다.
$prevEAP = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$gitCommit = git -C $RepoRoot -c core.excludesFile= rev-parse HEAD 2>$null
$gitBranch = git -C $RepoRoot -c core.excludesFile= rev-parse --abbrev-ref HEAD 2>$null
$dirty     = git -C $RepoRoot -c core.excludesFile= status --porcelain 2>$null
$ErrorActionPreference = $prevEAP
$gitCommitClean = if ($gitCommit) { ($gitCommit | Select-Object -First 1).Trim() } else { "unknown" }
$gitBranchClean = if ($gitBranch) { ($gitBranch | Select-Object -First 1).Trim() } else { "unknown" }

# dirty worktree 가드: build context는 uncommitted 변경까지 포함하므로 이미지=HEAD+dirty인데
# recipe/manifest는 HEAD만 기록 → provenance 불일치. dirty면 중단(명시 -AllowDirty로만 진행).
Write-Step "Git worktree clean check (recipe commit 정합)"
if ($dirty) {
    if ($AllowDirty) {
        Write-Warn "Uncommitted 변경이 있으나 -AllowDirty로 진행 — 이미지 코드가 commit $gitCommitClean 과 다를 수 있음."
    } else {
        Write-Error "Uncommitted 변경이 있습니다. 릴리즈 패키지는 깨끗한 worktree에서 빌드해야 recipe code commit이 정확합니다.`n커밋/스태시 후 재실행하거나, 의도적이면 -AllowDirty 를 주세요.`n$dirty"
        exit 1
    }
} else {
    Write-Ok "worktree clean (HEAD = $gitCommitClean)"
}

# ── 영상 추론 가중치(baked) 실제 파일 검증 — manifest 플래그가 아니라 실 .onnx SHA256을 대조(6.0-9) ──
# manifest.weightsComplete=true인데 실제 .onnx가 없거나 해시가 다르면 fail-closed(PR-B verified_model_shas와 동일 원칙).
$poseManifestPath = Join-Path $RepoRoot "services\pose-inference\models\manifest.json"
$poseModelsDir    = Split-Path $poseManifestPath -Parent
$poseInfo = $null
if (Test-Path $poseManifestPath) {
    Write-Step "영상 추론 가중치 검증 (실 파일 SHA256 대조)"
    $poseInfo = ([System.IO.File]::ReadAllText($poseManifestPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json)
    if ($poseInfo.weightsComplete) {
        foreach ($m in $poseInfo.models) {
            $onnx = Join-Path $poseModelsDir $m.file
            if (-not (Test-Path -LiteralPath $onnx)) {
                Write-Error "weightsComplete=true 이나 가중치 파일 없음: $($m.file)`nscripts/fetch-pose-weights.ps1 을 먼저 실행하세요."
                exit 1
            }
            $actual = (Get-FileHash -LiteralPath $onnx -Algorithm SHA256).Hash.ToLower()
            if ($actual -ne ([string]$m.onnxSha256).ToLower()) {
                Write-Error "가중치 SHA 불일치($($m.role)): manifest=$($m.onnxSha256) actual=$actual`n오염/다른 모델 — 재반입 필요(fetch-pose-weights.ps1)."
                exit 1
            }
            Write-Ok "$($m.role) onnxSha256 검증 OK ($($m.file))"
        }
    } else {
        Write-Warn "pose 가중치 미반입(weightsComplete=false) — scripts/fetch-pose-weights.ps1 먼저 실행 권장."
        Write-Warn "이대로 app 이미지를 빌드하면 영상 추론 recipe가 unverified가 되어 운영 apply가 막힌다(fail-closed)."
    }
}

# ── 호스트용 Caddy(릴리스 B) — 저장소의 고정 SHA-512와 실제 caddy.exe 대조 ──────────────
# 패키지 폴더를 지우기 전에 확인한다(실패해도 기존 패키지가 보존된다). 고정 값 파싱 규칙은 fetch-caddy.ps1과 같은 헬퍼를 쓴다.
. (Join-Path $PSScriptRoot "caddy-pin.ps1")
$caddyHostSrcDir = Join-Path $RepoRoot "caddy\windows-amd64"
$caddyPin = $null
if ($ExcludeCaddyHost) {
    Write-Warn "호스트용 Caddy 제외(-ExcludeCaddyHost) — 이 패키지로는 호스트 Caddy 서비스를 설치할 수 없습니다."
} else {
    Write-Step "호스트용 Caddy 검증 (caddy\windows-amd64\caddy.exe vs 고정 SHA-512)"
    try { $caddyPin = Read-CaddyPin (Join-Path $RepoRoot "caddy") } catch { Write-Error $_.Exception.Message; exit 1 }
    foreach ($f in @("caddy.exe", "LICENSE")) {
        if (-not (Test-Path -LiteralPath (Join-Path $caddyHostSrcDir $f) -PathType Leaf)) {
            Write-Error "caddy\windows-amd64\$f 가 없습니다. scripts\fetch-caddy.ps1 을 먼저 실행하세요(호스트 Caddy 없이 만들려면 -ExcludeCaddyHost)."
            exit 1
        }
    }
    $caddyExeSha = Get-Sha512 (Join-Path $caddyHostSrcDir "caddy.exe")
    if ($caddyExeSha -ne $caddyPin.ExeSha512) {
        Write-Error "caddy.exe SHA-512가 고정 값과 다릅니다 — scripts\fetch-caddy.ps1 로 다시 받으세요.`n  고정: $($caddyPin.ExeSha512)`n  실제: $caddyExeSha"
        exit 1
    }
    Write-Ok "caddy.exe $($caddyPin.Version) SHA-512 = 고정 값"
}

$PackageName = "wr-evaluation-unified-$Version-intranet"
$PackageDir  = Join-Path $RepoRoot "release\$PackageName"

Write-Host ""
Write-Host "  Package : $PackageName" -ForegroundColor White
Write-Host "  Output  : $PackageDir"  -ForegroundColor White

# ── Update artifact pre-flight (fail-fast) ────────────────────────────────────
# 설치본·latest.yml(또는 canary.yml)의 SHA-512/blockmap/버전 일치를 이미지 빌드와 패키지 디렉터리
# 삭제보다 **먼저** 확인한다. 이전 릴리즈의 설치본이 release\에 남아 있으면(해시는 서로 맞음)
# 새 버전 패키지에 그대로 포장되므로, 버전은 package.json(=$Version)과 반드시 일치해야 한다.
# 실패해도 이 시점엔 아무 산출물도 만들거나 지우지 않았으므로 기존 패키지가 보존된다.
# -ElectronInstallerPath를 주면 그 파일이 있는 폴더를 검색 위치로 쓴다.
$artifactDir  = if ($ElectronInstallerPath) { Split-Path $ElectronInstallerPath -Parent } else { Join-Path $RepoRoot "release" }
$metadataPath = Join-Path $artifactDir $UpdateMetadataFileName
$signaturePath = Join-Path $artifactDir "$UpdateMetadataFileName.sig"

function Test-UpdateArtifacts {
    # 비교 로직은 JS 검증기(vitest로 검증됨)에 있고, 여기서는 인자를 넘기고 종료코드로 중단만 한다.
    # 서명이 필요한 패키징이면 --require-signature로 .sig도 셸에 내장된 공개 키로 검증한다(서명 없는 피드는 여기서 막힌다).
    $verifyArgs = @('--artifact-dir', $artifactDir, '--metadata-file', $UpdateMetadataFileName, '--expected-version', $Version)
    if ($SignUpdateFeed) { $verifyArgs += '--require-signature' }
    $stdout = & node (Join-Path $RepoRoot "scripts\verify-update-artifacts.mjs") @verifyArgs
    if ($LASTEXITCODE -ne 0) {
        # verify-update-artifacts.mjs가 위에서 console.error로 원인을 이미 출력했다.
        Write-Error "Update artifact verification failed (release version $Version) — refusing to package a possibly-mismatched or unsigned installer+metadata pair."
        exit 1
    }
    return ($stdout | ConvertFrom-Json)
}

# 서명은 JS 도구(vitest로 검증됨)에 맡기고 종료코드로 중단만 한다. 비밀 키 암호는 환경변수 WR_UPDATE_SIGNING_PASSPHRASE로
# 도구가 직접 읽으므로 이 스크립트는 암호를 받지도 출력하지도 않는다.
function Invoke-UpdateFeedSigning {
    & node (Join-Path $RepoRoot "scripts\sign-update-feed.mjs") --sign --key $UpdateSigningKey --dir $artifactDir --channel $UpdateChannel
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Update feed signing failed — refusing to package an unsigned feed."
        exit 1
    }
}

# 비밀 키 없이 이미 만들어진(복사된) 피드를 셸에 내장된 공개 키로 다시 확인한다.
function Test-UpdateFeedSignature([string]$dir) {
    & node (Join-Path $RepoRoot "scripts\sign-update-feed.mjs") --verify --dir $dir --channel $UpdateChannel
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Update feed signature verification failed in $dir — refusing to ship a feed that shells would reject."
        exit 1
    }
}

# 설치본을 패키지에 넣을지 여기서 한 번만 정한다 — 아래 사전 점검(서명 포함)과 "Electron installer" 복사가 같은 값을 쓴다.
# -AllowMissingElectronInstaller(서버 전용 export)인데 release\에 이전 빌드의 yml이 남아 있고 그 버전이 이 릴리스와
# 다르면 그 설치본은 이 릴리스의 것이 아니다 → 서명·검증·복사하지 않고 설치본 없이 만든다(예: 셸 변경이 없는 7.1.5를
# 만드는데 release\에 7.1.4 latest.yml이 남아 있는 경우 — 전에는 버전 대조에서 실패해 서버 전용 export를 만들 수 없었다).
# 스위치가 없으면 지금처럼 사전 점검이 버전 불일치로 실패시킨다(뒤섞인 설치본을 조용히 빼지 않는다).
function Get-UpdateMetadataVersion([string]$path) {
    foreach ($line in (Get-Content -LiteralPath $path -TotalCount 20)) {
        if ($line -match '^version:\s*[''"]?([^''"\s]+)') { return $Matches[1] }
    }
    return $null
}
$PackageInstaller = Test-Path $metadataPath
if ($PackageInstaller -and $AllowMissingElectronInstaller) {
    $leftoverVersion = Get-UpdateMetadataVersion $metadataPath
    if ($leftoverVersion -ne $Version) {
        $shown = if ($leftoverVersion) { $leftoverVersion } else { '(version not found)' }
        Write-Warn "$UpdateMetadataFileName in $artifactDir is $shown, not $Version — leftover from another build; packaging WITHOUT an installer (-AllowMissingElectronInstaller)"
        $PackageInstaller = $false
    }
}

Write-Step "Update artifact pre-flight ($UpdateMetadataFileName vs release version $Version)"
if ($PackageInstaller) {
    if ($SignUpdateFeed) {
        # 사전 점검보다 **먼저** 서명한다. release\에 이전 빌드의 .sig가 남아 있어도 현재 yml에 대해 새로 만들어 덮어쓰므로
        # 낡은 서명이 포장되지 않는다. 키 누락·서명 실패·검증 실패는 아무 산출물도 만들거나 지우기 전에 중단한다.
        if (-not $UpdateSigningKey) {
            Write-Error "업데이트 피드 서명 키가 필요합니다: -UpdateSigningKey <비밀키.pem> (서명 없이 만들려면 -AllowUnsignedUpdateFeed — 그 패키지의 셸은 업데이트를 모두 거부합니다)."
            exit 1
        }
        if (-not (Test-Path -LiteralPath $UpdateSigningKey -PathType Leaf)) {
            Write-Error "서명 키 파일이 없습니다: $UpdateSigningKey"
            exit 1
        }
        $signingKeyFull = [System.IO.Path]::GetFullPath($UpdateSigningKey)
        if ($signingKeyFull.StartsWith([System.IO.Path]::GetFullPath($RepoRoot), [System.StringComparison]::OrdinalIgnoreCase)) {
            Write-Warn "서명 키가 저장소 폴더 안에 있습니다 — 커밋되지 않게 주의하고 저장소 밖으로 옮기세요."
        }
        if ($signingKeyFull -match 'OneDrive|Dropbox|Google ?Drive|iCloud') {
            Write-Warn "서명 키가 클라우드로 동기화되는 폴더에 있는 것으로 보입니다($signingKeyFull) — 비밀 키는 동기화되지 않는 저장소 밖 폴더에 두세요."
        }
        Write-Host "    signing $UpdateMetadataFileName ..." -ForegroundColor Gray
        Invoke-UpdateFeedSigning
        Write-Ok "$UpdateMetadataFileName.sig 생성 (서명 직후 셸에 내장된 공개 키로 자가 검증됨)"
    } else {
        Write-Warn "서명 없이 패키징합니다(-AllowUnsignedUpdateFeed) — 이 패키지의 셸(7.1.4+)은 업데이트 피드를 신뢰하지 않아 자동 업데이트를 모두 거부합니다."
    }
    $preflight = Test-UpdateArtifacts
    Write-Ok "$($preflight.installerFile) — $UpdateMetadataFileName version $($preflight.version) = release version $Version"
} elseif ($AllowMissingElectronInstaller) {
    Write-Warn "no $Version $UpdateMetadataFileName in $artifactDir — will write PLACEHOLDER.txt (-AllowMissingElectronInstaller was passed)"
} else {
    Write-Error "$UpdateMetadataFileName not found in $artifactDir. Build with 'npm run electron:build:intranet' first, or pass -AllowMissingElectronInstaller for an intentional server-only export."
    exit 1
}

# ── Secret leak guard ─────────────────────────────────────────────────────────

Write-Step "Secret leak guard"
$neverInclude = @(".env", ".env.production", ".env.staging", ".env.local", "*.pem", "*.key", "*.asc")
foreach ($pat in $neverInclude) {
    $hits = Get-ChildItem -Path $RepoRoot -Filter $pat -File -Recurse -ErrorAction SilentlyContinue |
            Where-Object { $_.FullName -notmatch '\\node_modules\\' -and $_.FullName -notmatch '\\\.git\\' }
    foreach ($h in $hits) {
        Write-Warn "$($h.Name) found in repo — will NOT be included in package (by design)"
    }
}
Write-Ok "No secrets will be packaged"

# ── Docker image build ────────────────────────────────────────────────────────

if (-not $SkipBuild) {
    Write-Step "Building Docker images (tag: $Version)"

    Write-Host "  [1/3] $APP_IMAGE (Python 추론 동봉 + baked 가중치, WR_GIT_COMMIT 주입)"
    docker build --build-arg WR_GIT_COMMIT=$gitCommitClean -t $APP_IMAGE -f (Join-Path $RepoRoot "server\Dockerfile") $RepoRoot
    Assert-DockerCmd "app image build"
    Write-Ok $APP_IMAGE

    Write-Host "  [2/3] $MONITOR_IMAGE"
    docker build -t $MONITOR_IMAGE (Join-Path $RepoRoot "services\backup-monitor")
    Assert-DockerCmd "backup-monitor image build"
    Write-Ok $MONITOR_IMAGE

    Write-Host "  [3/3] $BACKUP_IMAGE"
    docker build -t $BACKUP_IMAGE -f (Join-Path $RepoRoot "backup\Dockerfile") $RepoRoot
    Assert-DockerCmd "backup image build"
    Write-Ok $BACKUP_IMAGE
}
else {
    Write-Step "Skipping builds (-SkipBuild) — verifying local images exist"
    foreach ($img in @($APP_IMAGE, $MONITOR_IMAGE, $BACKUP_IMAGE)) {
        docker image inspect $img *>$null
        if ($LASTEXITCODE -ne 0) {
            Write-Error "Image not found: $img. Build it first or remove -SkipBuild."
            exit 1
        }
        Write-Ok "$img (local)"
    }
}

# ── Create clean package directory ───────────────────────────────────────────

Write-Step "Creating package directory"
if (Test-Path $PackageDir) {
    Remove-Item -Recurse -Force $PackageDir
}
New-Item -ItemType Directory -Force $PackageDir | Out-Null
Write-Ok $PackageDir

# ── Compose files at package root ─────────────────────────────────────────────
#    Docker Compose resolves relative volume paths from the directory that
#    contains the compose file — so compose files must be at the package root.

Write-Step "Copying compose + env template"

foreach ($f in @("docker-compose.yml", "docker-compose.prod.yml", ".env.production.example")) {
    $src = Join-Path $RepoRoot $f
    if (-not (Test-Path $src)) { Write-Error "$f not found at repo root"; exit 1 }
    Copy-Item $src $PackageDir
    Write-Ok $f
}

# caddy/ — referenced as ./caddy/Caddyfile in docker-compose.yml
$caddyDest = Join-Path $PackageDir "caddy"
New-Item -ItemType Directory -Force $caddyDest | Out-Null
$caddySrc = Join-Path $RepoRoot "caddy\Caddyfile"
if (-not (Test-Path $caddySrc)) { Write-Error "caddy/Caddyfile not found"; exit 1 }
Copy-Item $caddySrc $caddyDest
Write-Ok "caddy/Caddyfile"

# caddy-host/ — Windows 호스트 Caddy 서비스용 바이너리(릴리스 B). 사전 점검을 통과한 파일을 복사하고 복사본을 다시 대조한다.
if ($caddyPin) {
    $caddyHostDest = Join-Path $PackageDir "caddy-host"
    New-Item -ItemType Directory -Force $caddyHostDest | Out-Null
    Copy-Required (Join-Path $caddyHostSrcDir "caddy.exe") $caddyHostDest
    Copy-Required (Join-Path $caddyHostSrcDir "LICENSE")   $caddyHostDest
    if ((Get-Sha512 (Join-Path $caddyHostDest "caddy.exe")) -ne $caddyPin.ExeSha512) {
        Write-Error "복사한 caddy-host/caddy.exe 가 고정 SHA-512와 다릅니다."
        exit 1
    }
    Write-Ok "caddy-host/caddy.exe ($($caddyPin.Version), SHA-512 재대조)"
    Write-Ok "caddy-host/LICENSE"
    # 설치 스크립트는 패키지 레이아웃(caddy-host\caddy.exe + 패키지 루트의 release-manifest.json)을 기준으로 동작한다.
    Copy-Required (Join-Path $RepoRoot "scripts\install-caddy-host.ps1") $caddyHostDest
    Copy-Required (Join-Path $RepoRoot "caddy\Caddyfile.host.template") $caddyHostDest
    Write-Ok "caddy-host/install-caddy-host.ps1, Caddyfile.host.template"
}

# ── Scripts ───────────────────────────────────────────────────────────────────

Write-Step "Copying scripts"
$scriptsDest = Join-Path $PackageDir "scripts"
New-Item -ItemType Directory -Force $scriptsDest | Out-Null

# Operational scripts (bind-mounted by compose at runtime)
$opsScripts = @(
    "backup.sh", "restore.sh",
    "audit-partition.sh", "backup-crontab", "partition-crontab"
)
# Installer helper scripts (for use during offline installation)
$helperScripts = @("import-images.ps1", "import-images.sh", "install-prod.ps1", "backup-caddy-ca.ps1", "check-app-publish.ps1",
                   "export-backup-snapshot.ps1", "register-backup-export-task.ps1")

foreach ($f in ($opsScripts + $helperScripts)) {
    $src = Join-Path $RepoRoot "scripts\$f"
    if (Test-Path $src) {
        Copy-Item $src $scriptsDest
        Write-Ok "scripts/$f"
    } else {
        Write-Warn "scripts/$f not found — skipping"
    }
}

# ── Docs ──────────────────────────────────────────────────────────────────────

Write-Step "Copying docs"
$docsDest = Join-Path $PackageDir "docs"
New-Item -ItemType Directory -Force $docsDest | Out-Null

# UPDATE_<버전>.md는 해당 릴리즈의 기존 서버 업데이트 안내서(없으면 아래 루프가 경고만 하고 건너뜀).
$docFiles = @(
    "INTRANET_DEPLOYMENT.md",
    "BACKUP_RESTORE.md",
    "OPERATIONS_RUNBOOK.md",
    "PRODUCTION_RELEASE_PLAN.md",
    "OFFLINE_DEPLOYMENT_PACKAGE.md",
    "BACKUP_EXPORT_OPS.md",
    "AUDIT_LOG_ACTIONS.md",
    "UPDATE_$Version.md"
)
foreach ($f in $docFiles) {
    $src = Join-Path $RepoRoot "docs\$f"
    if (Test-Path $src) {
        Copy-Item $src $docsDest
        Write-Ok "docs/$f"
    } else {
        Write-Warn "docs/$f not found — skipping"
    }
}

# ── Electron installer ────────────────────────────────────────────────────────

Write-Step "Electron installer ($UpdateChannel channel)"
$electronDest = Join-Path $PackageDir "electron"
New-Item -ItemType Directory -Force $electronDest | Out-Null

# electron-builder default artifact name: "${productName} Setup ${version}.exe"
# productName = "직업성 질환 통합 평가 프로그램" (no artifactName override in package.json).
# Output directory is release\ (package.json build.directories.output via
# electron-builder.base.yml) — NOT dist\electron\, which only holds the
# pre-packaging Vite renderer bundle, not the final installer/yml/blockmap.
#
# We locate the channel's metadata file (latest.yml/canary.yml) FIRST and let
# scripts/verify-update-artifacts.mjs pick + verify the installer it references —
# never "newest .exe by timestamp" independently, since stale artifacts left in
# release\ from a previous build could otherwise pair a fresh installer with a
# stale yml (or vice versa) and ship a mismatched combination into the air-gapped
# package. -ElectronInstallerPath (if given) only selects the search directory;
# the actual filenames always come from the verified metadata.
# $artifactDir/$metadataPath는 위 사전 점검에서 계산했다. 복사 직전에 한 번 더(방어적으로) 같은 검증을 돌린다.
$copiedInstallerName = $null
if ($PackageInstaller) {
    Write-Host "    verifying $UpdateMetadataFileName against installer + blockmap in $artifactDir ..." -ForegroundColor Gray
    $verified = Test-UpdateArtifacts

    Copy-Required (Join-Path $artifactDir $verified.installerFile) $electronDest
    Copy-Required (Join-Path $artifactDir $verified.blockmapFile)  $electronDest
    Copy-Required $metadataPath $electronDest
    $copiedInstallerName = $verified.installerFile

    Write-Ok "electron/$($verified.installerFile)"
    Write-Ok "electron/$($verified.blockmapFile)"
    Write-Ok "electron/$UpdateMetadataFileName (SHA-512 verified against installer)"

    if ($SignUpdateFeed) {
        # yml과 .sig는 **한 쌍**이다 — yml만 복사하면 셸이 서명 파일이 없다는 이유로 업데이트를 거부한다.
        if (-not $verified.signatureVerified) { Write-Error "사전 점검이 서명을 확인하지 못했습니다(signatureVerified 없음)."; exit 1 }
        Copy-Required $signaturePath $electronDest
        Test-UpdateFeedSignature $electronDest
        Write-Ok "electron/$UpdateMetadataFileName.sig (복사본을 셸에 내장된 공개 키로 재검증)"
    }

    $UpdateArtifactManifest = [ordered]@{
        channel        = $verified.channel
        version        = $verified.version
        metadataFile   = $verified.metadataFile
        installerFile  = $verified.installerFile
        blockmapFile   = $verified.blockmapFile
        sha512Verified = $verified.sha512Verified
        updateFeedSigned = [bool]$SignUpdateFeed
        signatureFile  = if ($SignUpdateFeed) { "$UpdateMetadataFileName.sig" } else { $null }
    }
} elseif ($AllowMissingElectronInstaller) {
    $placeholder  = "Electron intranet installer ($UpdateChannel channel) not yet available.`r`n"
    $placeholder += "Build with: npm run electron:build:intranet`r`n"
    $placeholder += "Then re-run: export-offline-package.ps1 -UpdateChannel $UpdateChannel -ElectronInstallerPath <path-to-installer.exe>"
    Write-Utf8NoBom (Join-Path $electronDest "PLACEHOLDER.txt") $placeholder
    Write-Warn "no $Version $UpdateMetadataFileName in $artifactDir — PLACEHOLDER.txt added (-AllowMissingElectronInstaller was passed)"

    $UpdateArtifactManifest = [ordered]@{
        channel        = $UpdateChannel
        version        = $null
        metadataFile   = $null
        installerFile  = $null
        blockmapFile   = $null
        sha512Verified = $false
        updateFeedSigned = $false
        signatureFile  = $null
    }
} else {
    # 기본 동작은 실패다 — electron-updater 도입 이후 에어갭 패키지는 설치본을 반드시
    # 포함해야 한다는 것이 트랙 2의 전제다. 서버 전용(Electron 셸 무변경) 릴리스처럼
    # 의도적으로 빠뜨리는 경우에만 -AllowMissingElectronInstaller로 명시적으로 허용한다.
    Write-Error "$UpdateMetadataFileName not found in $artifactDir. Build with 'npm run electron:build:intranet' first, or pass -AllowMissingElectronInstaller for an intentional server-only export."
    exit 1
}

# G절 관리자 스위치(update-policy.json)의 존재·형식을 운영자가 알 수 있도록 템플릿만 동봉한다.
# 실제 /updates/update-policy.json으로 자동 배치하지는 않는다 — 그러면 설치 직후부터 업데이터가
# 켜진 채로 나가 "평상시 기본 휴면" 전제가 깨진다. 배치는 운영자가 롤아웃 시점에 수동으로 한다.
$policyTemplate = @'
{
  "enabled": false,
  "channels": ["latest"]
}
'@
Write-Utf8NoBom (Join-Path $electronDest "update-policy.example.json") $policyTemplate
Write-Ok "electron/update-policy.example.json (템플릿 — 실제 배치는 운영자가 롤아웃 시점에 수동으로)"

# updates/ — docker-compose.yml의 app.volumes(./updates:/app/updates:ro)가 가리키는 호스트 경로이자
# 서버가 /updates/*로 서빙하는 정적 디렉터리다. compose의 상대경로는 **compose 파일이 있는 패키지 폴더**
# 기준이므로, 새 패키지 폴더에서 기동하면 이전 폴더의 updates/는 보이지 않는다. 운영자가 electron/에서
# 3종을 손으로 복사하지 않아도 되도록 검증을 마친 3종(설치본·.blockmap·yml)을 여기에도 둔다.
# update-policy.json은 위와 같은 이유로 넣지 않는다 — 정책 파일이 없으면 업데이터는 휴면이다.
# (서버 전용 export에서는 빈 디렉터리만 만든다.)
$updatesDest = Join-Path $PackageDir "updates"
New-Item -ItemType Directory -Force $updatesDest | Out-Null
if ($copiedInstallerName) {
    Copy-Required (Join-Path $artifactDir $verified.installerFile) $updatesDest
    Copy-Required (Join-Path $artifactDir $verified.blockmapFile)  $updatesDest
    Copy-Required $metadataPath $updatesDest
    Write-Ok "updates/$($verified.installerFile)"
    Write-Ok "updates/$($verified.blockmapFile)"
    Write-Ok "updates/$UpdateMetadataFileName (update-policy.json은 포함하지 않음 — 정책 파일이 없으면 업데이터 휴면)"
    if ($SignUpdateFeed) {
        # 서버가 실제로 서빙하는 디렉터리다 — 여기서도 yml·.sig 쌍을 복사하고 복사본을 다시 검증한다.
        Copy-Required $signaturePath $updatesDest
        Test-UpdateFeedSignature $updatesDest
        Write-Ok "updates/$UpdateMetadataFileName.sig (복사본을 셸에 내장된 공개 키로 재검증)"
    }
} else {
    Write-Warn "updates/ 는 빈 디렉터리로 생성 (설치본 미포함 export)"
}

# ── Docker image tar ──────────────────────────────────────────────────────────

Write-Step "Saving Docker images"
$imagesDest = Join-Path $PackageDir "images"
New-Item -ItemType Directory -Force $imagesDest | Out-Null

$imagesToSave = [System.Collections.Generic.List[string]]::new()
$imagesToSave.Add($APP_IMAGE)
$imagesToSave.Add($MONITOR_IMAGE)
$imagesToSave.Add($BACKUP_IMAGE)

if (-not $ExcludeBaseImages) {
    $imagesToSave.Add("postgres:16-alpine")
    $imagesToSave.Add("caddy:2-alpine")
    Write-Host "  Including base images: postgres:16-alpine, caddy:2-alpine (default for air-gapped)"
} else {
    Write-Warn "Base images excluded (-ExcludeBaseImages). Target server must pull from Docker Hub."
    Write-Warn "Do NOT use this package on fully air-gapped intranet servers."
}

$tarPath = Join-Path $imagesDest "wr-images.tar"
$dockerSaveArgs = @("save", "-o", $tarPath) + $imagesToSave
& docker @dockerSaveArgs
Assert-DockerCmd "docker save"

$tarMB = [math]::Round((Get-Item $tarPath).Length / 1MB, 1)
Write-Ok "images/wr-images.tar ($tarMB MB)"

# ── release-manifest.json ─────────────────────────────────────────────────────

Write-Step "Generating release-manifest.json"

# gitCommit/gitBranch는 이미지 build-arg와 동일 값을 쓴다(위에서 계산 — recipe code commit 출처 일치).

function Get-ImageId([string]$img) {
    # Returns full sha256:... image ID for tamper-evidence. RepoDigests are only
    # available after pushing to a registry; for locally-built images this is the
    # authoritative identifier.
    $id = docker inspect --format="{{.Id}}" $img 2>$null
    if ($LASTEXITCODE -eq 0 -and $id) { return $id.Trim() }
    return "unknown"
}

# 영상 추론 가중치 출처/해시(재현성 §8.11) — app 이미지에 baked. .onnx 자체는 패키지에 별도 동봉 안 함(이미지 내장).
$poseModelsManifest = @()
if ($poseInfo) {
    $poseModelsManifest = @($poseInfo.models | ForEach-Object {
        [ordered]@{ role = $_.role; onnxSha256 = $_.onnxSha256; sourceArchiveSha256 = $_.sourceArchiveSha256 }
    })
}

$manifest = [ordered]@{
    version              = $Version
    gitCommit            = $gitCommitClean
    gitBranch            = $gitBranchClean
    buildTime            = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    builderHost          = $env:COMPUTERNAME
    images               = @(
        [ordered]@{ name = "wr-app-server";     tag = $Version; imageId = (Get-ImageId $APP_IMAGE) }
        [ordered]@{ name = "wr-backup-monitor"; tag = $Version; imageId = (Get-ImageId $MONITOR_IMAGE) }
        [ordered]@{ name = "wr-backup";         tag = $Version; imageId = (Get-ImageId $BACKUP_IMAGE) }
    )
    baseImages           = @("postgres:16-alpine", "caddy:2-alpine")
    baseImagesIncluded   = [bool](-not $ExcludeBaseImages)
    # 영상 추론(6.0-9): app 이미지에 Python 추론 + baked 가중치 동봉. recipe weight sha 출처.
    videoInference       = [ordered]@{
        bundledInAppImage = $true
        weightsComplete   = if ($poseInfo) { [bool]$poseInfo.weightsComplete } else { $false }
        poseModels        = $poseModelsManifest
    }
    electronInstaller    = [ordered]@{
        included       = [bool]$copiedInstallerName
        channel        = $UpdateArtifactManifest.channel
        version        = $UpdateArtifactManifest.version
        metadataFile   = $UpdateArtifactManifest.metadataFile
        installerFile  = $UpdateArtifactManifest.installerFile
        blockmapFile   = $UpdateArtifactManifest.blockmapFile
        sha512Verified = $UpdateArtifactManifest.sha512Verified
        updateFeedSigned = $UpdateArtifactManifest.updateFeedSigned
        signatureFile  = $UpdateArtifactManifest.signatureFile
        updatesDirPopulated = [bool]$copiedInstallerName
        note           = if (-not $copiedInstallerName) { "인트라넷 Electron 빌드($UpdateChannel 채널) 미완성 — 별도 빌드 후 -ElectronInstallerPath로 재실행 필요" } else { $null }
    }
    # 호스트 Caddy(릴리스 B). exeSha512 = 보안 솔루션 허용 목록에 쓰는 값, zipSha512 = 공식 checksums.txt와 같은 값.
    caddyHost            = [ordered]@{
        included  = [bool]$caddyPin
        version   = if ($caddyPin) { $caddyPin.Version } else { $null }
        file      = if ($caddyPin) { "caddy-host/caddy.exe" } else { $null }
        exeSha512 = if ($caddyPin) { $caddyPin.ExeSha512 } else { $null }
        zipSha512 = if ($caddyPin) { $caddyPin.ZipSha512 } else { $null }
        zipName   = if ($caddyPin) { $caddyPin.ZipName } else { $null }
    }
    checksum             = "SHA256SUMS"
}

Write-Utf8NoBom (Join-Path $PackageDir "release-manifest.json") ($manifest | ConvertTo-Json -Depth 6)
Write-Ok "release-manifest.json"

# ── SHA256SUMS ────────────────────────────────────────────────────────────────
#   Generated after all content files are written.
#   SHA256SUMS itself is not listed within SHA256SUMS (standard convention).

Write-Step "Generating SHA256SUMS"

$sha256Lines = [System.Collections.Generic.List[string]]::new()
Get-ChildItem -Recurse -File $PackageDir | Sort-Object FullName | ForEach-Object {
    $hash = (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower()
    # Forward slashes for cross-platform compatibility with sha256sum -c on Linux
    $rel  = $_.FullName.Substring($PackageDir.Length + 1) -replace '\\', '/'
    $sha256Lines.Add("$hash  $rel")
}

Write-Utf8NoBom (Join-Path $PackageDir "SHA256SUMS") ($sha256Lines -join "`n")
Write-Ok "SHA256SUMS ($($sha256Lines.Count) entries)"

# ── Zip ───────────────────────────────────────────────────────────────────────

if (-not $NoZip) {
    Write-Step "Creating zip archive"
    $zipPath = Join-Path $RepoRoot "release\$PackageName.zip"
    if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
    Compress-Archive -Path $PackageDir -DestinationPath $zipPath
    $zipMB = [math]::Round((Get-Item $zipPath).Length / 1MB, 1)
    Write-Ok "$PackageName.zip ($zipMB MB)"
}

# ── Done ──────────────────────────────────────────────────────────────────────

Write-Host ""
Write-Host "============================================================" -ForegroundColor Green
Write-Host "  Package ready: $PackageName"                                -ForegroundColor Green
Write-Host "  Directory    : $PackageDir"                                 -ForegroundColor Green
if (-not $NoZip) {
    Write-Host "  Archive      : release\$PackageName.zip"                -ForegroundColor Green
}
Write-Host "============================================================" -ForegroundColor Green
Write-Host ""
Write-Host "Verification (on Linux):"    -ForegroundColor White
Write-Host "  cd $PackageName && sha256sum -c SHA256SUMS" -ForegroundColor Gray
Write-Host ""
Write-Host "Verification (PowerShell):"  -ForegroundColor White
Write-Host "  cd $PackageName"                            -ForegroundColor Gray
Write-Host "  Get-Content SHA256SUMS | ForEach-Object {" -ForegroundColor Gray
Write-Host "    `$h, `$f = `$_ -split '  ', 2"          -ForegroundColor Gray
Write-Host "    if ((Get-FileHash `$f -Algorithm SHA256).Hash.ToLower() -ne `$h) { Write-Warning `"MISMATCH: `$f`" }" -ForegroundColor Gray
Write-Host "  }"                                          -ForegroundColor Gray
Write-Host ""
Write-Host "Next steps:"                 -ForegroundColor White
Write-Host "  1. Transfer the .zip to the target server (USB / intranet file share)" -ForegroundColor White
Write-Host "  2. Follow docs/PRODUCTION_RELEASE_PLAN.md section 3"                   -ForegroundColor White
