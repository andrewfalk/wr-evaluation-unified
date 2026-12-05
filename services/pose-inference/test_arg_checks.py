"""arg_checks 단위 시험 + infer_clip.py · sample_detect.py가 그 검사를 쓰는지(REFACTORING_ROADMAP Phase 4, P4-14).

cv2 · onnxruntime 없이 돈다(check:full의 pose 가벼운 시험). 두 스크립트는 cv2를 import하므로 여기서는
소스의 add_argument 줄을 읽어 어떤 검사를 쓰는지 본다.
실행: .venv/Scripts/python -m pytest test_arg_checks.py
"""
from __future__ import annotations

import argparse
import re
from pathlib import Path

import pytest

from arg_checks import nonnegative_finite_float, nonnegative_int, positive_finite_float

HERE = Path(__file__).parent


@pytest.mark.parametrize("text, expected", [("5", 5.0), ("0.5", 0.5), ("30", 30.0), ("1e-3", 0.001)])
def test_positive_finite_float_accepts(text, expected):
    assert positive_finite_float(text) == expected


@pytest.mark.parametrize("text", ["0", "-1", "-0.0", "nan", "NaN", "inf", "-inf", "Infinity", "abc", ""])
def test_positive_finite_float_rejects(text):
    with pytest.raises(argparse.ArgumentTypeError):
        positive_finite_float(text)


@pytest.mark.parametrize("text, expected", [("0", 0.0), ("0.0", 0.0), ("1.0", 1.0), ("2.5", 2.5), ("12345.5", 12345.5)])
def test_nonnegative_finite_float_accepts(text, expected):
    # 상한은 두지 않는다(det 간격 · 대표 프레임 시각) — 큰 값도 통과.
    assert nonnegative_finite_float(text) == expected


@pytest.mark.parametrize("text", ["-0.001", "-1", "nan", "inf", "-inf", "x"])
def test_nonnegative_finite_float_rejects(text):
    with pytest.raises(argparse.ArgumentTypeError):
        nonnegative_finite_float(text)


@pytest.mark.parametrize("text, expected", [("0", 0), ("1", 1), ("300", 300)])
def test_nonnegative_int_accepts(text, expected):
    assert nonnegative_int(text) == expected


@pytest.mark.parametrize("text", ["-1", "1.5", "abc", "", "nan"])
def test_nonnegative_int_rejects(text):
    with pytest.raises(argparse.ArgumentTypeError):
        nonnegative_int(text)


def test_argparse_turns_a_rejected_value_into_a_usage_error(capsys):
    ap = argparse.ArgumentParser(prog="x")
    ap.add_argument("--fps", type=positive_finite_float, default=5.0)
    assert ap.parse_args([]).fps == 5.0
    assert ap.parse_args(["--fps", "12"]).fps == 12.0
    with pytest.raises(SystemExit) as exc:
        ap.parse_args(["--fps", "0"])
    assert exc.value.code == 2
    assert "must be greater than 0" in capsys.readouterr().err


def _argument_types(script: str) -> dict[str, str]:
    """`ap.add_argument("--flag", type=NAME` 줄에서 플래그 → type 이름."""
    text = (HERE / script).read_text(encoding="utf-8")
    return dict(re.findall(r'add_argument\(\s*"(--[\w-]+)",\s*type=(\w+)', text))


def test_infer_clip_uses_the_checks():
    types = _argument_types("infer_clip.py")
    assert types["--fps"] == "positive_finite_float"
    assert types["--det-interval-sec"] == "nonnegative_finite_float"
    assert types["--max-frames"] == "nonnegative_int"


def test_sample_detect_uses_the_checks():
    assert _argument_types("sample_detect.py")["--at-ms"] == "nonnegative_finite_float"
