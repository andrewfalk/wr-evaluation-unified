"""프로토콜 말뭉치 시험(REFACTORING_ROADMAP Phase 4, P4-03).

fixtures/protocol-corpus.json의 사례마다 두 판정을 본다.
  - structure: REQUEST_SCHEMA로 jsonschema 구조 검증만 했을 때 통과(accept)/거부(reject).
  - final: parse_and_validate_request(구조 + 의미 검증)의 결과 — accept 또는 ProtocolError 코드.
요청의 구조 약속을 한 벌로 옮기는 동안(계약 → 생성 스키마 → Python) 판정이 바뀌지 않음을 지키는
안전망이다. 사례는 더하기만 하고 기존 사례의 판정은 바꾸지 않는다. 큰 배열이 필요한 상한 사례는
test_protocol_*.py · test_descriptive.py에 있다.
"""
from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

import jsonschema
import pytest

from protocol import REQUEST_SCHEMA, ProtocolError, parse_and_validate_request

_CORPUS_PATH = Path(__file__).parent / "fixtures" / "protocol-corpus.json"
_CORPUS = json.loads(_CORPUS_PATH.read_text(encoding="utf-8"))
_CASES = _CORPUS["cases"]
_SHAPES = ("variables", "bivariate", "correlationMatrix", "regression", "regressionDiagnostics", "prediction")


def _structure_verdict(payload) -> str:
    try:
        jsonschema.validate(instance=payload, schema=REQUEST_SCHEMA)
    except jsonschema.ValidationError:
        return "reject"
    return "accept"


def _final_verdict(payload) -> str:
    try:
        parse_and_validate_request(json.dumps(payload, ensure_ascii=False))
    except ProtocolError as exc:
        return exc.code
    return "accept"


def test_corpus_case_names_are_unique():
    counts = Counter(case["name"] for case in _CASES)
    assert [name for name, n in counts.items() if n > 1] == []


def test_corpus_has_valid_and_rejected_cases_for_every_shape():
    for shape in _SHAPES:
        accepted = [c for c in _CASES if c["final"] == "accept" and isinstance(c["payload"], dict) and shape in c["payload"]]
        rejected = [c for c in _CASES if c["structure"] == "reject" and c["name"].startswith(f"{shape}.")]
        assert accepted, f"{shape}: 정상 사례가 없다"
        assert rejected, f"{shape}: 구조 거부 사례가 없다"


def test_structure_rejects_never_pass_final():
    # 구조에서 거부된 요청은 최종 판정도 거부(INVALID_INPUT)여야 한다 — 말뭉치 자체의 일관성.
    for case in _CASES:
        if case["structure"] == "reject":
            assert case["final"] == "INVALID_INPUT", case["name"]


@pytest.mark.parametrize("case", _CASES, ids=[c["name"] for c in _CASES])
def test_structure_verdict_matches_corpus(case):
    assert _structure_verdict(case["payload"]) == case["structure"]


@pytest.mark.parametrize("case", _CASES, ids=[c["name"] for c in _CASES])
def test_final_verdict_matches_corpus(case):
    assert _final_verdict(case["payload"]) == case["final"]
