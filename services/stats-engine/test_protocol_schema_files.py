"""생성 스키마 파일을 읽는 protocol.py(REFACTORING_ROADMAP Phase 4, P4-08 — docs/adr/0004).

요청 구조 · 상한 · 프로토콜 버전은 공유 계약에서 생성한 schema/*.json에서 온다. 여기서 보는 것:
  - protocol.py가 읽은 값 = 파일 내용(REQUEST_SCHEMA · 상한 4개 · PROTOCOL_VERSION), analyze.py는 그 버전을 쓴다.
  - 리터럴 개수: protocol.py · analyze.py에 스키마 dict의 `"const":` · `PROTOCOL_VERSION = 숫자` ·
    `MAX_… = 숫자`가 0건(버전 · 상한은 공유 상수 파일 한 곳에서만 정한다).
  - 의미 검증이 쓰는 method 묶음 세 개의 합 = 스키마의 bivariate.method enum(같은 순서).
판정이 전환 앞뒤로 같은지는 말뭉치 시험(test_protocol_corpus.py — 문구까지)이 본다.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import analyze
import protocol

_HERE = Path(__file__).parent
_SCHEMA_DIR = _HERE / "schema"


def _read(name: str):
    return json.loads((_SCHEMA_DIR / name).read_text(encoding="utf-8"))


def test_request_schema_is_the_generated_file():
    assert protocol.REQUEST_SCHEMA == _read("request.schema.json")
    assert protocol.REQUEST_SCHEMA["$schema"] == "https://json-schema.org/draft/2020-12/schema"
    assert len(protocol.REQUEST_SCHEMA["oneOf"]) == 6


def test_limits_and_version_come_from_the_generated_files():
    limits = _read("limits.json")
    assert {
        "MAX_VALUES_PER_VARIABLE": protocol.MAX_VALUES_PER_VARIABLE,
        "MAX_TOTAL_VALUES": protocol.MAX_TOTAL_VALUES,
        "MAX_STRING_LENGTH": protocol.MAX_STRING_LENGTH,
        "MAX_SPLINE_CONTRAST_POINTS": protocol.MAX_SPLINE_CONTRAST_POINTS,
    } == limits
    assert all(type(value) is int for value in limits.values())
    version = _read("version.json")["protocolVersion"]
    assert type(version) is int
    assert protocol.PROTOCOL_VERSION == version
    assert analyze.PROTOCOL_VERSION == version


def test_every_envelope_pins_the_protocol_version_from_version_json():
    version = _read("version.json")["protocolVersion"]
    for envelope in protocol.REQUEST_SCHEMA["oneOf"]:
        assert envelope["properties"]["protocolVersion"] == {"const": version}


_LITERAL_PATTERNS = {
    "schema const": re.compile(r'"const"\s*:'),
    "protocol version number": re.compile(r"^\s*PROTOCOL_VERSION\s*(?::\s*\w+\s*)?=\s*\d", re.MULTILINE),
    "limit number": re.compile(r"^\s*MAX_\w+\s*(?::\s*\w+\s*)?=\s*\d", re.MULTILINE),
}


def test_no_protocol_literals_in_python_sources():
    hits = []
    for name in ("protocol.py", "analyze.py"):
        text = (_HERE / name).read_text(encoding="utf-8")
        for label, pattern in _LITERAL_PATTERNS.items():
            hits += [f"{name}: {label}: {m.group(0).strip()}" for m in pattern.finditer(text)]
    assert hits == []


def test_literal_patterns_catch_what_they_are_for():
    # 위 시험의 감도 — 지우기 전 모양(숫자 상수 · 타입 주석 · 스키마 const)을 잡는다.
    assert _LITERAL_PATTERNS["schema const"].search('"protocolVersion": {"const": 6},')
    assert _LITERAL_PATTERNS["protocol version number"].search("PROTOCOL_VERSION = 6\n")
    assert _LITERAL_PATTERNS["protocol version number"].search("PROTOCOL_VERSION: int = 6\n")
    assert _LITERAL_PATTERNS["limit number"].search("MAX_TOTAL_VALUES = 350000\n")
    assert not _LITERAL_PATTERNS["limit number"].search('MAX_TOTAL_VALUES: int = _LIMITS["MAX_TOTAL_VALUES"]\n')


def test_bivariate_method_groups_cover_the_schema_enum():
    bivariate = next(e for e in protocol.REQUEST_SCHEMA["oneOf"] if "bivariate" in e["properties"])
    method_enum = bivariate["properties"]["bivariate"]["properties"]["method"]["enum"]
    groups = protocol._GROUP_COMPARISON_METHODS + protocol._CONTINGENCY_METHODS + protocol._CORRELATION_METHODS
    assert list(groups) == method_enum
