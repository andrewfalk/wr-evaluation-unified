"""argparse 값 검사 — 범위 밖 인자는 argparse 단계에서 거부한다(REFACTORING_ROADMAP Phase 4, P4-14).

cv2 · onnxruntime 없이 import된다(check:full의 pose 가벼운 시험 test_arg_checks.py가 직접 부른다).
argparse는 이 함수들이 던지는 ArgumentTypeError를 사용법 오류(종료 코드 2)로 바꾼다.
"""
from __future__ import annotations

import argparse
import math


def _finite_float(text: str) -> float:
    try:
        value = float(text)
    except ValueError:
        raise argparse.ArgumentTypeError(f"not a number: {text!r}") from None
    if not math.isfinite(value):
        raise argparse.ArgumentTypeError(f"must be a finite number, got {text!r}")
    return value


def positive_finite_float(text: str) -> float:
    """0보다 큰 유한한 수(예: --fps)."""
    value = _finite_float(text)
    if value <= 0:
        raise argparse.ArgumentTypeError(f"must be greater than 0, got {text!r}")
    return value


def nonnegative_finite_float(text: str) -> float:
    """0 이상의 유한한 수(예: --det-interval-sec · --at-ms)."""
    value = _finite_float(text)
    if value < 0:
        raise argparse.ArgumentTypeError(f"must be 0 or greater, got {text!r}")
    return value


def nonnegative_int(text: str) -> int:
    """0 이상의 정수(예: --max-frames — 0은 '전부')."""
    try:
        value = int(text)
    except ValueError:
        raise argparse.ArgumentTypeError(f"not an integer: {text!r}") from None
    if value < 0:
        raise argparse.ArgumentTypeError(f"must be 0 or greater, got {text!r}")
    return value
