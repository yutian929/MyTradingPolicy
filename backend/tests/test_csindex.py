from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.csindex import fetch_history, parse_history
from backend.fetch import fetch, merge_intraday_live_daily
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


def test_intraday_session_appends_provisional_daily_candle():
    instrument = get_instrument("csi932000")
    history = {
        "rows": [{
            "time": "2026-11-30", "open": 100, "high": 104, "low": 99,
            "close": 103, "volume": 1000, "amount": 2000,
        }],
        "provider": "csindex",
        "source": "中证指数官网",
    }
    intraday = {
        "rows": [
            {"time": "2026-12-01 09:30:00", "open": 104, "high": 105,
             "low": 103, "close": 104.5, "volume": 10, "amount": None},
            {"time": "2026-12-01 09:31:00", "open": 104.5, "high": 106,
             "low": 104, "close": 105.5, "volume": 20, "amount": None},
        ],
        "provider": "yahoo",
        "source": "Yahoo Finance · 中证指数",
    }

    result = merge_intraday_live_daily(
        history, intraday, instrument, today="2026-12-01"
    )

    assert result["rows"][-1] == {
        "time": "2026-12-01", "open": 104, "high": 106, "low": 103,
        "close": 105.5, "volume": 30, "amount": None,
    }
    assert result["provider"] == "csindex"
    assert result["live_daily_provider"] == "yahoo"
    assert result["live_daily_provisional"] is True


def test_beijing_price_points_form_an_honest_observed_daily_candle():
    instrument = get_instrument("bj899050")
    history = {"rows": [{"time": "2026-11-30", "close": 1200}]}
    intraday = {
        "rows": [
            {"time": "2026-12-01 09:30:00", "open": None, "high": None,
             "low": None, "close": 1201, "volume": 3, "amount": None},
            {"time": "2026-12-01 09:31:00", "open": None, "high": None,
             "low": None, "close": 1199, "volume": 4, "amount": None},
        ],
        "provider": "tencent",
        "source": "腾讯财经",
    }

    result = merge_intraday_live_daily(
        history, intraday, instrument, today="2026-12-01"
    )

    assert result["rows"][-1] == {
        "time": "2026-12-01", "open": 1201, "high": 1201, "low": 1199,
        "close": 1199, "volume": 7, "amount": None,
    }


def test_intraday_daily_merge_rejects_same_day_future_and_stale_sessions():
    instrument = get_instrument("csi932000")
    history = {"rows": [{"time": "2026-11-30", "close": 100}]}

    for day in ("2026-11-30", "2026-12-02", "2026-11-01"):
        intraday = {"rows": [{
            "time": f"{day} 10:00:00", "open": 101, "high": 101,
            "low": 101, "close": 101, "volume": 1, "amount": None,
        }]}
        assert merge_intraday_live_daily(
            history, intraday, instrument, today="2026-12-01"
        ) is history


def test_csindex_daily_fetch_enriches_history_from_yahoo_intraday():
    instrument = get_instrument("csi932000")
    history = {"rows": [{"time": "2026-11-30", "close": 100}]}
    intraday = {"rows": [{
        "time": "2026-12-01 10:00:00", "open": 101, "high": 102,
        "low": 100, "close": 101.5, "volume": 8, "amount": None,
    }], "provider": "yahoo", "source": "Yahoo Finance · 中证指数"}

    with patch("backend.csindex.fetch_history", return_value=history), patch(
        "backend.yahoo.fetch_intraday", return_value=intraday
    ) as live:
        result = fetch("csindex", "day", "csi932000")

    live.assert_called_once_with(instrument, "1", since=None)
    assert result["rows"][-1]["time"] == "2026-12-01"
    assert result["live_daily_provider"] == "yahoo"
