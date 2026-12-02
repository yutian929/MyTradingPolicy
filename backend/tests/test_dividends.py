import json

import pandas as pd
import pytest
import requests
from fastapi.testclient import TestClient

from backend import dividends
from backend.instruments import ITEMS
from backend.main import app


def frame(rows):
    return pd.DataFrame(rows, columns=["日期Date", "指数代码Index Code", "股息率1（总股本）D/P1", "股息率2（计算用股本）D/P2"])


def test_official_schema_units_identity_and_missing_values():
    result = dividends.parse_frame(frame([
        [20250103, 300.0, 9.99, 2.64],
        [20250101, "000300", 9.99, 0],
        [20250102, 300, 9.99, "--"],
        [20250104, 905, 9.99, 7.7],
        [20250105, 300, 9.99, -1],
        [20990101, 300, 9.99, 2.5],
        ["broken", 300, 9.99, 2.5],
    ]), "000300")
    assert result == [
        {"time": "2025-01-01", "value": 0},
        {"time": "2025-01-02", "value": None},
        {"time": "2025-01-03", "value": 2.64},
        {"time": "2025-01-05", "value": None},
    ]
    assert dividends.parse_frame(frame([[20250101, "H30269", 3, 4.78]]), "H30269")[0]["value"] == 4.78


def test_rejects_wrong_index_and_changed_schema():
    with pytest.raises(ValueError):
        dividends.parse_frame(frame([[20250101, 905, 4, 3]]), "000300")
    with pytest.raises(ValueError):
        dividends.parse_frame(pd.DataFrame({"date": [], "yield": []}), "000300")


@pytest.fixture
def isolated_cache(tmp_path, monkeypatch):
    monkeypatch.setattr(dividends, "CACHE", tmp_path)
    monkeypatch.setattr(dividends, "FAILURES", {})
    return tmp_path


def test_accumulates_history_updates_overlap_and_returns_stale(isolated_cache, monkeypatch):
    responses = iter([
        [{"time": "2025-01-01", "value": 2.1}, {"time": "2025-01-02", "value": 2.2}],
        [{"time": "2025-01-02", "value": 2.3}, {"time": "2025-01-03", "value": 0}],
    ])
    monkeypatch.setattr(dividends, "fetch_rows", lambda instrument: next(responses))
    first = dividends.load_dividends("sh000300", source="csindex")
    assert first["as_of"] == "2025-01-02"
    assert dividends.load_dividends("sh000300", source="csindex")["rows"] == first["rows"]
    updated = dividends.load_dividends("sh000300", refresh=True, source="csindex")
    assert [row["value"] for row in updated["rows"]] == [2.1, 2.3, 0]
    assert updated["as_of"] == "2025-01-03"

    def fail(_):
        raise requests.Timeout()
    monkeypatch.setattr(dividends, "fetch_rows", fail)
    stale = dividends.load_dividends("sh000300", refresh=True, source="csindex")
    assert stale["status"] == "stale"
    assert stale["rows"] == updated["rows"]
    assert dividends.load_dividends("sh000300", source="csindex")["status"] == "stale"
    saved = json.loads((isolated_cache / "sh000300.json").read_text())
    assert saved["fetched_at"] == updated["fetched_at"]


def test_unavailable_coverage_and_failure_do_not_produce_zero(isolated_cache, monkeypatch):
    assert len(ITEMS) == 46
    assert sum(dividends.supported(item) for item in ITEMS) == 32
    def fail(_):
        raise requests.ConnectionError()
    monkeypatch.setattr(dividends, "fetch_rows", fail)
    assert dividends.load_dividends("sh000300", source="csindex")["status"] == "error"
    assert dividends.load_dividends("sh000300", source="csindex")["rows"] == []
    for item in ITEMS:
        if not dividends.supported(item):
            result = dividends.load_dividends(item["symbol"], source="csindex")
            assert result["status"] == "unavailable"
            assert result["rows"] == []


def test_api_unknown_index_and_unavailable_index(isolated_cache):
    client = TestClient(app)
    assert client.get("/api/dividends/unknown").status_code == 404
    response = client.get("/api/dividends/usgspc?source=csindex")
    assert response.status_code == 200
    assert response.json()["status"] == "unavailable"


def test_all_indices_have_sources_and_old_data_is_explicit():
    from backend.dividend_catalog import JIU_CODES
    assert len(JIU_CODES) == 41
    assert all(dividends.sources_for(item) for item in ITEMS)
    assert dividends.with_freshness({"as_of": "2024-04-09", "frequency": "daily"})["delayed"]


def test_auto_fallback_and_provider_caches_never_mix(isolated_cache, monkeypatch):
    from backend import dividend_sources
    def fail(_):
        raise requests.Timeout()
    monkeypatch.setattr(dividend_sources, "fetch_jiu", fail)
    monkeypatch.setattr(dividends, "fetch_rows", lambda _: [{"time": "2025-01-03", "value": 2.64}])
    official = dividends.load_dividends("sh000300")
    assert official["provider"] == "csindex"
    assert "切换" in official["note"]
    dividends.FAILURES.clear()
    monkeypatch.setattr(dividend_sources, "fetch_jiu", lambda _: [{"time": "2025-01-02", "value": 3.0}])
    vendor = dividends.load_dividends("sh000300")
    assert vendor["provider"] == "jiucaishuo"
    assert vendor["rows"] == [{"time": "2025-01-02", "value": 3.0}]
    assert dividends.load_dividends("sh000300", source="csindex")["rows"] == official["rows"]
    assert len(list(isolated_cache.glob("*.json"))) == 2


def test_third_party_identity_percentages_and_empty_series():
    from backend.dividend_sources import parse_jiu
    payload = {"code": "399001.SZ", "metric": "xilv", "series": [
        {"date": "2025-01-02", "value": 1.25}, {"date": "2025-01-03", "value": 0},
        {"date": "2025-01-06", "value": -1}, {"date": "2099-01-01", "value": 3},
    ]}
    assert [row["value"] for row in parse_jiu(payload, "399001.SZ")] == [1.25, 0, None]
    for bad in [{**payload, "code": "000001.SH"}, {**payload, "metric": "pe"}, {**payload, "series": []}]:
        with pytest.raises(ValueError):
            parse_jiu(bad, "399001.SZ")


def test_monthly_pdf_column_identity_and_approximate_disclosure():
    from backend.dividend_sources import parse_ftse, disclosure_rows
    text = "Index characteristics (As of 10/31/2026)\n Russell 2000 Russell 3000\nDividend Yield 1.32 1.09\nMarket capitalization"
    assert parse_ftse(text) == [{"time": "2026-10-31", "value": 1.32}]
    with pytest.raises(ValueError):
        parse_ftse(text.replace("Russell 2000 Russell 3000", "Russell 3000 Russell 2000"))
    row = disclosure_rows({})[0]
    assert row["value"] == 5 and row["approximate"] and row["published_at"] > row["time"]
