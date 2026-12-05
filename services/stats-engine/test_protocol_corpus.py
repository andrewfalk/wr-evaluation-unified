"""프로토콜 말뭉치 시험(REFACTORING_ROADMAP Phase 4, P4-03).

fixtures/protocol-corpus.json의 사례마다 두 판정을 본다.
  - structure: REQUEST_SCHEMA로 jsonschema 구조 검증만 했을 때 통과(accept)/거부(reject).
  - final: parse_and_validate_request(구조 + 의미 검증)의 결과 — accept 또는 ProtocolError 코드.
    거부면 detail(ProtocolError 문구)도 글자까지 본다(P4-07).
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

from protocol import MAX_VALUES_PER_VARIABLE, REQUEST_SCHEMA, ProtocolError, parse_and_validate_request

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


def _final_outcome(payload) -> tuple[str, str | None]:
    try:
        parse_and_validate_request(json.dumps(payload, ensure_ascii=False))
    except ProtocolError as exc:
        return exc.code, exc.detail
    return "accept", None


def _final_verdict(payload) -> str:
    return _final_outcome(payload)[0]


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
    # 거부면 문구(detail)도 글자까지 같아야 한다(P4-07) — 검증기가 고른 오류 문구가 그대로 나가는 값이다.
    assert _final_outcome(case["payload"]) == (case["final"], case.get("detail"))


def test_every_rejected_case_records_its_detail():
    for case in _CASES:
        assert ("detail" in case) == (case["final"] != "accept"), case["name"]


# 배열 길이 상한(maxItems = MAX_VALUES_PER_VARIABLE)은 큰 배열이 필요해 말뭉치 파일에 싣지 않고 여기서
# 만든다 — 경계는 지금 값(50000)으로 따로 고정하고 상수가 그 값인지도 본다(말뭉치와 같이 구조 판정만
# 본다). 다른 필드는 말뭉치의 정상 요청 그대로다.
def _valid_payload(name: str):
    return json.loads(json.dumps(next(c["payload"] for c in _CASES if c["name"] == name)))


_FROZEN_MAX_ITEMS = 50000  # 지금 판정의 상한 — 상수와 스키마가 함께 바뀌어도 여기서 잡힌다


def test_max_items_limit_is_unchanged():
    assert MAX_VALUES_PER_VARIABLE == _FROZEN_MAX_ITEMS


def _max_items_cases():
    limit = _FROZEN_MAX_ITEMS

    def variables_values(n):
        p = _valid_payload("valid.variables")
        p["variables"][0]["values"] = [1] * n
        return p

    def correlation_values(n):
        p = _valid_payload("valid.correlationMatrix")
        p["correlationMatrix"]["variables"][0]["values"] = [None] * n
        return p

    def rows(shape, field):
        def build(n):
            p = _valid_payload(f"valid.{shape}" if shape != "regression" else "valid.regression.hc3")
            p[shape][field] = [0] * n if field == "y" else [[0]] * n
            return p
        return build

    builders = {
        "variables.values": variables_values,
        "correlationMatrix.values": correlation_values,
        "regression.y": rows("regression", "y"),
        "regression.X": rows("regression", "X"),
        "regressionDiagnostics.y": rows("regressionDiagnostics", "y"),
        "regressionDiagnostics.X": rows("regressionDiagnostics", "X"),
        "prediction.y": rows("prediction", "y"),
        "prediction.X": rows("prediction", "X"),
    }
    out = []
    for label, build in builders.items():
        out.append(pytest.param(build, limit, "accept", id=f"{label}-at-limit"))
        out.append(pytest.param(build, limit + 1, "reject", id=f"{label}-over-limit"))
    return out


@pytest.mark.parametrize(("build", "n", "expected"), _max_items_cases())
def test_max_items_limits(build, n, expected):
    assert _structure_verdict(build(n)) == expected


# 동등성 범위 밖 사례(REFACTORING_ROADMAP Phase 4, P4-06) — JavaScript가 읽으면 무한대가 되는 아주 큰 정수 토큰.
# 서버가 만들 수 없는 요청이라 TS 계약과의 대조 대상이 아니고 말뭉치 파일에도 싣지 않는다. Python의 판정
# (상한 없는 integer → 구조 통과)이 스키마를 한 벌로 옮긴 뒤에도 그대로인지만 여기서 본다.
_HUGE_INTEGER_TOKEN = "1" + "0" * 400


def _huge_integer_table_request() -> str:
    payload = _valid_payload("valid.bivariate.table")
    sentinel = 987654321
    payload["bivariate"]["table"][0][0] = sentinel
    raw = json.dumps(payload, ensure_ascii=False)
    assert raw.count(str(sentinel)) == 1
    return raw.replace(str(sentinel), _HUGE_INTEGER_TOKEN)


def test_huge_integer_token_is_outside_the_contract_range_and_python_verdict_is_frozen():
    raw = _huge_integer_table_request()
    assert _structure_verdict(json.loads(raw)) == "accept"
    with pytest.raises(ProtocolError) as exc:
        parse_and_validate_request(raw)
    assert exc.value.code == "LIMIT_EXCEEDED"
