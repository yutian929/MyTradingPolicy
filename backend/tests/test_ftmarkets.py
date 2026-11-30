import json
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from backend import market as market_module
from backend.ftmarkets import fetch_history, parse_history


def history_payload():
    return {
        "Dates": [
            "2020-05-14T00:00:00",
            "2020-05-15T00:00:00",
            "2026-11-30T00:00:00",
        ],
        "Elements": [
            {
                "Type": "price",
                "Symbol": "595992379",
                "Status": 1,
                "Currency": "CNY",
                "CompanyName": "S&P China A-Sh LrgCp LV HgDv50 Indx(CNY)",
                "ComponentSeries": [
                    {"Type": "Open", "Values": [2490.67, 2466.65, 3969.05]},
                    {"Type": "High", "Values": [2490.67, 2479.89, 3977.59]},
                    {"Type": "Low", "Values": [2464.98, 2455.12, 3914.28]},
                    {"Type": "Close", "Values": [2465.79, 2472.34, 3940.05]},
                ],
            }
        ],
    }


def test_ft_history_is_exact_ohlc_without_fabricated_volume():
    result = parse_history(history_payload())
    assert [row["time"] for row in result["rows"]] == [
        "2020-05-14",
        "2020-05-15",
        "2026-11-30",
    ]
    assert result["rows"][0] == {
        "time": "2020-05-14",
        "open": 2490.67,
        "high": 2490.67,
        "low": 2464.98,
        "close": 2465.79,
        "volume": None,
        "amount": None,
    }
    assert result["data_kind"] == "history"
    assert result["provider"] == "ftmarkets"
    assert "2020-05-14" in result["coverage_note"]


@pytest.mark.parametrize(
    "field,value",
    [("Symbol", "596018877"), ("Status", 0), ("Currency", "USD")],
)
def test_ft_history_rejects_wrong_instrument(field, value):
    payload = history_payload()
    payload["Elements"][0][field] = value
    with pytest.raises(ValueError):
        parse_history(payload)


def test_ft_history_filters_incremental_window_and_invalid_candle():
    payload = history_payload()
    payload["Elements"][0]["ComponentSeries"][1]["Values"][1] = 2400
    result = parse_history(payload, since="2020-05-15")
    assert [row["time"] for row in result["rows"]] == ["2026-11-30"]


def test_ft_request_uses_issue_id_and_bounded_incremental_days():
    with patch("backend.ftmarkets.requests.post") as post:
        post.return_value.json.return_value = history_payload()
        result = fetch_history(since="2026-11-20")
    assert result["rows"][-1]["close"] == 3940.05
    body = post.call_args.kwargs["json"]
    assert 14 <= body["days"] < 30
    assert body["dataPeriod"] == "Day"
    assert body["elements"][0]["Symbol"] == "595992379"
    post.return_value.raise_for_status.assert_called_once()


def test_sp_provider_prefers_ft_and_preserves_history_over_snapshot(tmp_path, monkeypatch):
    monkeypatch.setattr(market_module, "CACHE", tmp_path)
    historical = parse_history(history_payload())
    snapshot = {"rows": [], "data_kind": "snapshot", "quote": {"close": 4000}}
    with patch.object(
        market_module.subprocess,
        "run",
        return_value=SimpleNamespace(stdout=json.dumps(historical)),
    ) as worker:
        fresh = market_module.load_market("day", symbol="spcllhcp")
    assert worker.call_args.args[0][-3:] == ["ftmarkets", "day", "spcllhcp"]
    assert len(fresh["rows"]) == 3

    with patch.object(
        market_module.subprocess,
        "run",
        side_effect=[
            SimpleNamespace(stdout=json.dumps(snapshot)),
            SimpleNamespace(stdout=json.dumps(snapshot)),
            SimpleNamespace(stdout=json.dumps(snapshot)),
            SimpleNamespace(stdout=json.dumps(snapshot)),
        ],
    ):
        stale = market_module.load_market("day", refresh=True, symbol="spcllhcp")
    assert stale["cache_status"] == "stale"
    assert stale["rows"] == fresh["rows"]
