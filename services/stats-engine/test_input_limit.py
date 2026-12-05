"""analyze.py 표준 입력 바이트 상한(STATS_ENGINE_MAX_INPUT_BYTES) — REFACTORING_ROADMAP Phase 4, P4-14.

서버는 그 호출의 상한을 이 환경 변수로 넘긴다(server/src/stats/engine/__tests__/engineInputLimit.test.ts).
있으면 바이트로 상한 + 1까지만 읽어 넘으면 LIMIT_EXCEEDED, 없으면 지금처럼 끝까지 읽는다.
상한 숫자는 여기에도 적지 않는다 — 요청의 실제 바이트 길이에서 만든다.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from protocol import PROTOCOL_VERSION

ENV_NAME = "STATS_ENGINE_MAX_INPUT_BYTES"

# 한글(여러 바이트 글자)이 든 요청 — 바이트 길이와 글자 수가 다르다.
_REQUEST = {
    "protocolVersion": PROTOCOL_VERSION,
    "variables": [
        {"key": "나이", "kind": "continuous", "values": [41.0, 52.0, 63.0]},
        {"key": "성별", "kind": "discrete", "values": ["남", "여", "여"]},
    ],
}
_DATA = json.dumps(_REQUEST, ensure_ascii=False).encode("utf-8")


def _run(data: bytes, limit: str | None) -> subprocess.CompletedProcess:
    env = {k: v for k, v in os.environ.items() if k not in (ENV_NAME, "STATS_ENGINE_TIMING")}
    env["PYTHONIOENCODING"] = "utf-8"
    if limit is not None:
        env[ENV_NAME] = limit
    return subprocess.run(
        [sys.executable, str(Path(__file__).parent / "analyze.py")],
        input=data, capture_output=True, timeout=60, env=env,
    )


def _error_code(proc: subprocess.CompletedProcess) -> str:
    stderr = proc.stderr.decode("utf-8")
    assert stderr.startswith("STATS_ENGINE_ERROR "), stderr
    return json.loads(stderr[len("STATS_ENGINE_ERROR "):])["code"]


def test_request_has_multibyte_text():
    assert len(_DATA) > len(_DATA.decode("utf-8"))


def test_no_variable_reads_everything():
    proc = _run(_DATA, None)
    assert proc.returncode == 0, proc.stderr
    assert proc.stderr == b""


def test_exactly_at_limit_passes_and_matches_the_unlimited_result():
    unlimited = _run(_DATA, None)
    at_limit = _run(_DATA, str(len(_DATA)))
    assert at_limit.returncode == 0, at_limit.stderr
    assert at_limit.stderr == b""
    assert at_limit.stdout == unlimited.stdout


def test_korean_round_trip_at_limit():
    proc = _run(_DATA, str(len(_DATA)))
    assert proc.returncode == 0, proc.stderr
    payload = json.loads(proc.stdout.decode("utf-8"))
    assert payload["continuous"][0]["variableKey"] == "나이"
    discrete = payload["discrete"][0]
    assert discrete["variableKey"] == "성별"
    assert "남" in json.dumps(discrete, ensure_ascii=False)
    assert "여" in json.dumps(discrete, ensure_ascii=False)


def test_one_byte_over_limit_is_limit_exceeded():
    proc = _run(_DATA, str(len(_DATA) - 1))
    assert proc.returncode == 1
    assert proc.stdout == b""
    assert _error_code(proc) == "LIMIT_EXCEEDED"


def test_limit_cutting_inside_a_multibyte_character_is_limit_exceeded():
    # 한글 글자 중간에서 끊기는 상한도 디코드 오류가 아니라 상한 초과로 끝난다.
    cut = _DATA.index("남".encode("utf-8")) + 1
    proc = _run(_DATA, str(cut))
    assert proc.returncode == 1
    assert _error_code(proc) == "LIMIT_EXCEEDED"


def test_much_larger_input_is_limit_exceeded():
    proc = _run(_DATA + b" " * (len(_DATA) * 4), str(len(_DATA)))
    assert proc.returncode == 1
    assert _error_code(proc) == "LIMIT_EXCEEDED"


@pytest.mark.parametrize("tail", [b"\n", b"\r\n", b"\r\n\r\n"])
def test_trailing_newlines_within_limit_read_the_same_as_without_limit(tail):
    data = _DATA + tail
    unlimited = _run(data, None)
    at_limit = _run(data, str(len(data)))
    assert at_limit.returncode == 0, at_limit.stderr
    assert at_limit.stdout == unlimited.stdout


@pytest.mark.parametrize("value", ["", "abc", "0", "-1", "1.5", " 10", "1e3"])
def test_invalid_limit_value_is_rejected(value):
    proc = _run(_DATA, value)
    assert proc.returncode == 1
    assert proc.stdout == b""
    assert _error_code(proc) == "INVALID_INPUT"
