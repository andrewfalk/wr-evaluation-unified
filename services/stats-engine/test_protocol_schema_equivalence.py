"""생성 스키마 ≡ 지금 dict(REFACTORING_ROADMAP Phase 4, P4-07).

schema/request.schema.json(scripts/gen-engine-schema.mjs가 공유 계약에서 만든 것)이 protocol.REQUEST_SCHEMA와
같은지 본다. dict를 지우고 생성 스키마로 바꾸는 PR(P4-08) 전에 이 시험이 main에서 통과해 있어야 하고,
그 PR에서 dict와 함께 지운다(말뭉치 시험 test_protocol_corpus.py는 남는다).
  - 구조: `$schema` 줄만 빼고 깊은 비교 — 배열 순서와 객체 키 순서까지 재귀적으로(properties 안과 검증 키워드
    포함), 값의 타입까지(참거짓 ≠ 정수). 검증기가 오류를 고르는 차례가 순회 순서에 달릴 수 있어서다.
  - 고르는 검증기 클래스가 같다.
  - 말뭉치의 구조 판정이 생성 스키마로도 같다.
  - 오류 전체가 같다: 말뭉치의 모든 거부 사례(두 군데 이상이 동시에 틀린 사례 포함)에서 parse_and_validate_request가
    내는 (코드, 문구)가 dict일 때와 글자까지 같다.
  - limits.json · version.json의 값이 지금 Python 상수와 같다.
"""
from __future__ import annotations

import json
from pathlib import Path

import jsonschema
import pytest

import analyze
import protocol
from protocol import (
    MAX_SPLINE_CONTRAST_POINTS,
    MAX_STRING_LENGTH,
    MAX_TOTAL_VALUES,
    MAX_VALUES_PER_VARIABLE,
    REQUEST_SCHEMA,
    ProtocolError,
    parse_and_validate_request,
)

_HERE = Path(__file__).parent
_SCHEMA_DIR = _HERE / "schema"
_GENERATED = json.loads((_SCHEMA_DIR / "request.schema.json").read_text(encoding="utf-8"))
_CASES = json.loads((_HERE / "fixtures" / "protocol-corpus.json").read_text(encoding="utf-8"))["cases"]
_REJECTED = [c for c in _CASES if c["final"] != "accept"]


def _ordered_differences(a, b, where="$"):
    """a와 b가 키 순서 · 배열 순서 · 값의 타입까지 같은지 재귀로 본다. 다른 곳의 목록을 돌려준다."""
    if type(a) is not type(b):
        return [f"{where}: type {type(a).__name__} != {type(b).__name__}"]
    if isinstance(a, dict):
        if list(a) != list(b):
            return [f"{where}: keys {list(a)} != {list(b)}"]
        return [d for key in a for d in _ordered_differences(a[key], b[key], f"{where}.{key}")]
    if isinstance(a, list):
        if len(a) != len(b):
            return [f"{where}: length {len(a)} != {len(b)}"]
        return [d for i, (x, y) in enumerate(zip(a, b)) for d in _ordered_differences(x, y, f"{where}[{i}]")]
    return [] if a == b else [f"{where}: {a!r} != {b!r}"]


def test_ordered_comparison_sees_key_order_and_bool_vs_int():
    # 비교 함수 자체의 감도 — 키 순서만 다른 객체 · True와 1을 다르게 본다.
    assert _ordered_differences({"a": 1, "b": 2}, {"b": 2, "a": 1})
    assert _ordered_differences({"a": True}, {"a": 1})
    assert _ordered_differences([1, 2], [2, 1])
    assert not _ordered_differences({"a": [1, {"b": "c"}]}, {"a": [1, {"b": "c"}]})


def test_generated_schema_declares_draft_2020_12_only_at_the_top():
    assert list(_GENERATED) == ["$schema", "oneOf"]
    assert _GENERATED["$schema"] == "https://json-schema.org/draft/2020-12/schema"
    assert "$schema" not in json.dumps(_GENERATED["oneOf"])


def test_generated_schema_equals_the_dict_in_order():
    generated = {key: value for key, value in _GENERATED.items() if key != "$schema"}
    assert _ordered_differences(generated, REQUEST_SCHEMA) == []


def test_validator_class_is_the_same():
    assert jsonschema.validators.validator_for(_GENERATED) is jsonschema.validators.validator_for(REQUEST_SCHEMA)


@pytest.mark.parametrize("case", _CASES, ids=[c["name"] for c in _CASES])
def test_corpus_structure_verdict_with_generated_schema(case):
    try:
        jsonschema.validate(instance=case["payload"], schema=_GENERATED)
        verdict = "accept"
    except jsonschema.ValidationError:
        verdict = "reject"
    assert verdict == case["structure"]


def _outcome(payload):
    try:
        parse_and_validate_request(json.dumps(payload, ensure_ascii=False))
    except ProtocolError as exc:
        return exc.code, exc.detail
    return "accept", None


def test_corpus_has_multi_violation_cases_for_every_envelope():
    shapes = ("envelope", "variables", "bivariate", "correlationMatrix", "regression", "regressionDiagnostics", "prediction")
    for shape in shapes:
        assert any(c["name"].startswith(f"{shape}.multi.") for c in _REJECTED), shape


@pytest.mark.parametrize("case", _REJECTED, ids=[c["name"] for c in _REJECTED])
def test_rejection_code_and_detail_are_identical(case, monkeypatch):
    with_dict = _outcome(case["payload"])
    monkeypatch.setattr(protocol, "REQUEST_SCHEMA", _GENERATED)
    with_generated = _outcome(case["payload"])
    assert with_generated == with_dict
    assert with_dict == (case["final"], case["detail"])


def test_limits_and_version_files_match_the_python_constants():
    limits = json.loads((_SCHEMA_DIR / "limits.json").read_text(encoding="utf-8"))
    assert limits == {
        "MAX_VALUES_PER_VARIABLE": MAX_VALUES_PER_VARIABLE,
        "MAX_TOTAL_VALUES": MAX_TOTAL_VALUES,
        "MAX_STRING_LENGTH": MAX_STRING_LENGTH,
        "MAX_SPLINE_CONTRAST_POINTS": MAX_SPLINE_CONTRAST_POINTS,
    }
    version = json.loads((_SCHEMA_DIR / "version.json").read_text(encoding="utf-8"))
    assert version == {"protocolVersion": analyze.PROTOCOL_VERSION}
    assert all(c["payload"].get("protocolVersion") == analyze.PROTOCOL_VERSION for c in _CASES if c["final"] == "accept")
