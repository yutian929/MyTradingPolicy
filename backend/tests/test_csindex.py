from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.csindex import fetch_history, parse_history
from backend.instruments import get_instrument
from backend.main import app


def item(code, day, close, open_=None, high=None, low=None):
    return {
        "tradeDate": day,
        "indexCode": code,
        "open": open_,
        "high": high,
        "low": low,
        "close": close,
        "tradingVol": 12300,
        "tradingValue": 4.5,
    }


def test_official_history_preserves_real_candles_and_units():
    instrument = get_instrument("csi932000")
    payload = {"data": [
        item("932000", "20261127", 100),
        item("932000", "20261130", 104, 101, 105, 99),
    ]}
    result = parse_history(payload, instrument)
    assert result["data_kind"] == "history"
    assert result["rows"] == [{
        "time": "2026-11-30", "open": 101, "high": 105, "low": 99,
        "close": 104, "volume": 123, "amount": 450_000_000,
    }]


def test_official_close_only_history_is_not_fabricated():
    instrument = get_instrument("csi931155")
    result = parse_history(
        {"data": [item("931155", "20261127", 100), item("931155", "20261130", 102)]},
        instrument,
    )
    assert result["data_kind"] == "close_only"
    assert [row["close"] for row in result["rows"]] == [100, 102]
    assert all(row["open"] is row["high"] is row["low"] is None for row in result["rows"])


def test_close_only_history_reaches_api_as_a_real_price_series():
    instrument = get_instrument("csi931155")
    history = parse_history(
        {"data": [item("931155", "20261127", 100), item("931155", "20261130", 102)]},
        instrument,
    )
    with patch("backend.main.load_market", return_value=history):
        response = TestClient(app).get("/api/market/csi931155?period=day")
    assert response.status_code == 200
    body = response.json()
    assert body["meta"]["data_kind"] == "close_only"
    assert [bar["close"] for bar in body["bars"]] == [100, 102]
    assert body["bars"][-1]["open"] is None
    assert body["quote"]["change"] == 2


def test_official_request_uses_index_code_and_incremental_date():
    instrument = get_instrument("csiH30199")
    with patch("backend.csindex.requests.get") as request:
        request.return_value.json.return_value = {
            "data": [item("H30199", "20261130", 100, 99, 101, 98)]
        }
        result = fetch_history(instrument, since="2026-11-20")
    assert result["rows"][-1]["close"] == 100
    assert request.call_args.kwargs["params"]["indexCode"] == "H30199"
    assert request.call_args.kwargs["params"]["startDate"] == "20261120"
