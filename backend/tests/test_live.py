from copy import deepcopy
from datetime import datetime
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from backend.live import overlay_daily, in_refresh_session
from backend.main import app
from backend.indicators import aggregate, calculate
import pandas as pd

INSTRUMENT = {"timezone": "Asia/Shanghai", "market": "中国市场"}
DAY = "2026-12-04"

def fixtures():
    history = {"rows": [
        {"time": "2026-12-02", "open": 90, "high": 102, "low": 89, "close": 100, "volume": 100, "amount": 1000},
        {"time": "2026-12-03", "open": 100, "high": 111, "low": 99, "close": 110, "volume": 200, "amount": 2000},
    ], "volume_unit": "手", "amount_unit": "元", "source": "history", "cache_status": "cached"}
    minutes = {"rows": [
        {"time": f"{DAY} 09:30:00", "open": 111, "high": 115, "low": 108, "close": 112, "volume": 10, "amount": 100},
        {"time": f"{DAY} 09:31:00", "open": 112, "high": 122, "low": 111, "close": 120, "volume": 20, "amount": 200},
    ], "volume_unit": "手", "amount_unit": "元", "source": "minutes"}
    return history, minutes


def test_live_append_replace_and_repeated_refresh_never_double_counts():
    history, minutes = fixtures()
    saved = deepcopy(history)
    first = overlay_daily(history, minutes, INSTRUMENT, DAY)
    assert first["rows"][-1] == {"time": DAY, "open": 111, "high": 122, "low": 108, "close": 120, "volume": 30, "amount": 300}
    assert history == saved
    minutes["rows"].append({**minutes["rows"][-1], "time": f"{DAY} 09:32:00", "close": 121, "volume": 5})
    second = overlay_daily(first, minutes, INSTRUMENT, DAY)
    assert len(second["rows"]) == 3
    assert second["rows"][-1]["volume"] == 35
    assert second["rows"][-1]["close"] == 121
    assert overlay_daily(second, minutes, INSTRUMENT, DAY) == second


@pytest.mark.parametrize("case", ["yesterday", "future", "stale", "partial", "newer_quote"])
def test_rejects_unusable_or_older_stream(case):
    history, minutes = fixtures()
    if case in ("yesterday", "future"):
        date = "2026-12-03" if case == "yesterday" else "2026-12-07"
        for row in minutes["rows"]: row["time"] = row["time"].replace(DAY, date)
    elif case == "stale": minutes["cache_status"] = "stale"
    elif case == "partial": minutes["rows"] = [{**minutes["rows"][-1], "time": f"{DAY} 11:00:00"}]
    else: history["live_daily_time"] = "20261204093200"
    assert overlay_daily(history, minutes, INSTRUMENT, DAY) is history


def test_units_missing_data_and_duplicate_points():
    history, minutes = fixtures()
    minutes["volume_unit"] = "股"
    minutes["rows"].append(deepcopy(minutes["rows"][-1]))
    minutes["rows"][0]["amount"] = None
    result = overlay_daily(history, minutes, INSTRUMENT, DAY)
    assert result["rows"][-1]["volume"] == pytest.approx(0.3)
    assert result["rows"][-1]["amount"] is None
    for row in minutes["rows"]:
        row.update(open=None, high=None, low=None)
    result = overlay_daily(history, minutes, INSTRUMENT, DAY)
    assert result["rows"][-1]["high"] is None
    assert result["rows"][-1]["close"] == 120
    assert result["live_daily_note"]


@pytest.mark.parametrize("period", ["day", "week", "month", "quarter", "year"])
def test_api_recalculates_indicators_after_live_overlay(period):
    history, minutes = fixtures()
    def load(frequency, *args, **kwargs): return deepcopy(minutes if frequency == "1" else history)
    with patch("backend.main.load_market", side_effect=load), patch("backend.main.in_refresh_session", return_value=True), patch("backend.live.session_now", return_value=datetime(2026, 12, 4, 10, tzinfo=ZoneInfo("Asia/Shanghai"))):
        response = TestClient(app).get(f"/api/market/sh000001?period={period}&boll_period=2")
    assert response.status_code == 200
    result = response.json()
    expected_daily = overlay_daily(history, minutes, INSTRUMENT, DAY)["rows"]
    expected = calculate(aggregate(pd.DataFrame(expected_daily), period), boll_period=2)
    assert result["bars"] == expected
    assert result["quote"]["close"] == 120
    assert result["quote"]["previous_close"] == 110
    assert result["meta"]["live_daily_time"].endswith("09:31:00")
    if period == "day":
        assert result["bars"][-1]["boll_mid"] == 115
        assert result["bars"][-1]["ema1"] > calculate(pd.DataFrame(history["rows"]))[-1]["ema1"]


def test_minute_failure_keeps_history_and_reports_note():
    history, _ = fixtures()
    with patch("backend.main.load_market", side_effect=[history, RuntimeError("offline")]), patch("backend.main.in_refresh_session", return_value=True):
        result = TestClient(app).get("/api/market/sh000001").json()
    assert result["bars"][-1]["close"] == 110
    assert "分时更新暂不可用" in result["meta"]["live_daily_note"]


def test_market_timezone_weekends_and_closing_grace():
    for date, expected in [("2026-12-04T15:03:00", True), ("2026-12-04T15:06:00", False), ("2026-12-05T10:00:00", False)]:
        with patch("backend.live.session_now", return_value=datetime.fromisoformat(date)):
            assert in_refresh_session(INSTRUMENT) is expected
