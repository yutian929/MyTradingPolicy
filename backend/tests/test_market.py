import json
import os
import subprocess
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from backend.indicators import aggregate, calculate
from backend.main import app
from backend import market as market_module
from backend.fetch import fetch


def prices(values=None):
    values = values if values is not None else list(range(100, 140))
    return pd.DataFrame({"time": pd.bdate_range("2025-01-01", periods=len(values)).strftime("%Y-%m-%d"),
                         "open": values, "close": values, "high": np.array(values)+2,
                         "low": np.array(values)-2, "volume": 100., "amount": float("nan")})


def test_boll_population_standard_deviation_and_warmup():
    rows = calculate(prices(list(range(1, 31))))
    assert rows[18]["boll_mid"] is None
    assert rows[19]["boll_mid"] == 10.5
    assert rows[19]["boll_upper"] == pytest.approx(10.5+2*np.std(range(1,21)), abs=1e-6)
    assert rows[19]["boll_lower"] == pytest.approx(10.5-2*np.std(range(1,21)), abs=1e-6)
    assert all(row["amount"] is None for row in rows)


def test_flat_price_has_zero_macd_and_constant_ema():
    for row in calculate(prices([100]*80)):
        assert row["dif"] == row["dea"] == row["macd"] == 0
        assert all(row[f"ema{i}"] == 100 for i in range(1, 6))


def test_long_ema_recurrence():
    rows = calculate(prices([100, 110, 120]))
    for key, period in [("ema4", 50), ("ema5", 200)]:
        alpha = 2 / (period + 1)
        second = 100 + 10 * alpha
        assert rows[0][key] == 100
        assert rows[1][key] == pytest.approx(second, abs=1e-6)
        assert rows[2][key] == pytest.approx(second + (120-second)*alpha, abs=1e-6)


def test_api_long_ema_defaults_and_custom_parameters():
    with patch('backend.main.load_market', return_value=sample()):
        client = TestClient(app)
        data = client.get('/api/market/sh000001').json()
        assert data['parameters']['ema'] == [5, 10, 20, 50, 200]
        custom = client.get('/api/market/sh000001?ema4=60&ema5=250').json()
        assert custom['parameters']['ema'] == [5, 10, 20, 60, 250]
        assert custom['bars'][1]['ema4'] == pytest.approx(100+2/61, abs=1e-6)
        assert custom['bars'][1]['ema5'] == pytest.approx(100+2/251, abs=1e-6)
        assert client.get('/api/market/sh000001?ema4=0').status_code == 422
        assert client.get('/api/market/sh000001?ema5=251').status_code == 422


def test_macd_recurrence_and_double_histogram():
    rows = calculate(prices([100, 110, 120]))
    expected_dif = (100+10*2/13) - (100+10*2/27)
    assert rows[1]["dif"] == pytest.approx(expected_dif, abs=1e-6)
    assert rows[1]["dea"] == pytest.approx(expected_dif*.2, abs=1e-6)
    assert rows[1]["macd"] == pytest.approx(expected_dif*.8*2, abs=1e-6)


@pytest.mark.parametrize("period", ["week", "month", "quarter", "year"])
def test_aggregation_preserves_ohlcv_and_actual_trading_dates(period):
    daily=prices(); result=aggregate(daily,period)
    assert result.iloc[0].open == daily.iloc[0].open
    assert result.iloc[-1].close == daily.iloc[-1].close
    assert result.high.max() == daily.high.max()
    assert result.low.min() == daily.low.min()
    assert result.volume.sum() == daily.volume.sum()
    assert result.amount.isna().all()
    assert set(result.time).issubset(set(daily.time))
    assert result.iloc[-1].time == daily.iloc[-1].time


def sample():
    return {"rows":json.loads(prices().to_json(orient="records")),"source":"AKShare · 测试夹具", "provider":"test", "fetched_at":"2025-02-25T16:00:00+08:00", "cache_status":"fresh", "warning":None}


def test_api_validation_and_recomputed_weekly_indicators():
    with patch('backend.main.load_market',return_value=sample()):
        client=TestClient(app)
        result=client.get('/api/market/sh000001?period=week&boll_period=2')
        assert result.status_code==200
        data=result.json()
        assert len(data['bars'])<40
        assert data['bars'][1]['boll_mid']==pytest.approx((data['bars'][0]['close']+data['bars'][1]['close'])/2)
        assert data['quote']['previous_close']==138
        assert data['quote']['close']==139
        assert client.get('/api/market/sh000001?period=bad').status_code==422
        assert client.get('/api/market/sh000001?macd_fast=30&macd_slow=20').status_code==422
        assert client.get('/api/market/sh000001?boll_period=1').status_code==422
        assert client.get('/api/market/sz000001').status_code==404


def test_failed_fetch_uses_stale_cache_without_fabricating_data(tmp_path,monkeypatch):
    monkeypatch.setattr(market_module,'CACHE',tmp_path)
    path=tmp_path/'sh000001-day.json';path.write_text(json.dumps(sample()));os.utime(path,(1,1))
    def fail(*args,**kwargs):raise subprocess.TimeoutExpired('fetch',25)
    monkeypatch.setattr(market_module.subprocess,'run',fail)
    result=market_module.load_market('day')
    assert result['cache_status']=='stale'
    assert result['rows']==sample()['rows']
    assert result['fetched_at']==sample()['fetched_at']
    path.unlink()
    with pytest.raises(RuntimeError):market_module.load_market('day')


def test_fresh_cache_skips_network(tmp_path,monkeypatch):
    monkeypatch.setattr(market_module,'CACHE',tmp_path)
    (tmp_path/'sh000001-day.json').write_text(json.dumps(sample()))
    with patch.object(market_module.subprocess,'run') as call:
        assert market_module.load_market('day')['cache_status']=='cached'
        call.assert_not_called()


def test_legacy_tencent_amount_is_volume_not_turnover():
    frame=prices([100,110]).rename(columns={'time':'date'}).drop(columns='volume')
    frame['amount']=[12345,67890]
    with patch('backend.fetch.api',return_value=lambda **kwargs:frame):
        result=fetch('tencent','day')
    assert result['rows'][0]['volume']==12345
    assert result['rows'][0]['amount'] is None


def test_new_tencent_share_volume_converts_to_lots():
    frame=prices([100]).rename(columns={'time':'date'})
    frame['volume']=10000;frame['amount']=900000
    with patch('backend.fetch.api',return_value=lambda **kwargs:frame):
        result=fetch('tencent','day')
    assert result['rows'][0]['volume']==100
    assert result['rows'][0]['amount']==900000


def test_sina_minutes_numeric_strings_and_share_conversion():
    frame=pd.DataFrame([{'day':'2026-11-25 15:00:00','open':'3474.676','high':'3492.786','low':'3472.914','close':'3476.470','volume':'5001306000','amount':'71325712384.0000'}])
    with patch('backend.fetch.ak.stock_zh_a_minute',return_value=frame):
        result=fetch('sina','15')
    assert result['rows'][0]['time']=='2026-11-25 15:00:00'
    assert result['rows'][0]['volume']==50013060
    assert result['rows'][0]['amount']==71325712384
    assert result['source']=='AKShare · 新浪财经'
