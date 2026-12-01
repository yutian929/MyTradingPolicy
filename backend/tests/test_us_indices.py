from datetime import datetime
import json
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient
import pytest

from backend import market as market_module
from backend.instruments import get_instrument
from backend.main import app
from backend.yahoo import fetch_history, fetch_intraday, parse_history


@pytest.fixture
def history():
    # UTC dates cross midnight, but both bars belong to the preceding US day.
    timestamps = [int(datetime.fromisoformat(t).timestamp()) for t in
                  ['2026-07-08T00:00:00+00:00', '2026-07-09T00:00:00+00:00']]
    return {'chart': {'error': None, 'result': [{
        'meta': {'symbol': '^GSPC', 'instrumentType': 'INDEX', 'currency': 'USD',
                 'exchangeTimezoneName': 'America/New_York', 'chartPreviousClose': 80},
        'timestamp': timestamps,
        'indicators': {'quote': [{'open': [100, 101], 'high': [102, 105],
                                  'low': [99, 100], 'close': [101, 104], 'volume': [0, None]}]},
    }]}}


@pytest.fixture
def intraday():
    timestamps = [int(datetime.fromisoformat(t).timestamp()) for t in [
        '2026-07-08T09:30:00-04:00',
        '2026-07-08T09:35:00-04:00',
        '2026-07-08T09:39:42-04:00',
    ]]
    return {'chart': {'error': None, 'result': [{
        'meta': {'symbol': '^GSPC', 'instrumentType': 'INDEX', 'currency': 'USD',
                 'exchangeTimezoneName': 'America/New_York', 'dataGranularity': '5m'},
        'timestamp': timestamps,
        'indicators': {'quote': [{'open': [100, 101, 104], 'high': [102, 105, 104],
                                  'low': [99, 100, 104], 'close': [101, 103, 104],
                                  'volume': [1000, 2000, 0]}]},
    }]}}


def test_us_dates_and_unknown_volume(history):
    data = parse_history(history, get_instrument('usgspc'))
    assert [row['time'] for row in data['rows']] == ['2026-07-07', '2026-07-08']
    assert all(row['volume'] is None and row['amount'] is None for row in data['rows'])
    assert data['volume_unit'] == '股' and data['timezone'] == 'America/New_York'


@pytest.mark.parametrize('field,value', [('symbol', 'SPY'), ('instrumentType', 'ETF'),
                                       ('currency', 'CNY'), ('exchangeTimezoneName', 'Asia/Shanghai')])
def test_rejects_wrong_us_instrument_or_timezone(history, field, value):
    history['chart']['result'][0]['meta'][field] = value
    with pytest.raises(ValueError):
        parse_history(history, get_instrument('usgspc'))


def test_filters_invalid_prices_and_rejects_snapshot_as_history(history):
    history['chart']['result'][0]['indicators']['quote'][0]['high'][1] = 100
    with pytest.raises(ValueError, match='有效历史'):
        parse_history(history, get_instrument('usgspc'))


def test_weekly_us_api_preserves_null_volume_and_uses_last_daily_close(history):
    data = parse_history(history, get_instrument('usgspc'))
    with patch('backend.main.load_market', return_value=data) as loader:
        response = TestClient(app).get('/api/market/usgspc?period=week')
        assert response.status_code == 200
        body = response.json()
        assert body['bars'][0]['volume'] is None
        assert body['bars'][0]['open'] == 100 and body['bars'][0]['close'] == 104
        assert body['quote']['previous_close'] == 101  # not the 10-year chart's starting price
        assert body['quote']['change'] == 3
        assert body['meta']['amount_unit'] == '美元'
        loader.assert_called_once_with('day', False, symbol='usgspc')


def test_us_provider_and_caches_are_separate(history, tmp_path, monkeypatch):
    monkeypatch.setattr(market_module, 'CACHE', tmp_path)
    data = parse_history(history, get_instrument('usgspc'))
    with patch.object(market_module.subprocess, 'run', return_value=SimpleNamespace(stdout=json.dumps(data))) as worker:
        market_module.load_market('day', symbol='usgspc')
        assert worker.call_args.args[0][-3:] == ['yahoo', 'day', 'usgspc']
        assert (tmp_path / 'usgspc-day.json').exists()
        assert not (tmp_path / 'sh000001-day.json').exists()


def test_us_incremental_history_uses_timestamp_window(history):
    instrument = get_instrument('usgspc')
    with patch('backend.yahoo.requests.get') as get:
        get.return_value.json.return_value = history
        fetch_history(instrument, since='2026-07-01')
        parameters = get.call_args.kwargs['params']
        assert parameters['interval'] == '1d'
        assert parameters['period2'] > parameters['period1']
        assert 'range' not in parameters


def test_us_full_history_includes_ten_year_window_plus_strategy_warmup(history):
    instrument = get_instrument('usgspc')
    with patch('backend.yahoo.requests.get') as get:
        get.return_value.json.return_value = history
        data = fetch_history(instrument)
        parameters = get.call_args.kwargs['params']
        covered_days = (parameters['period2'] - parameters['period1']) / 86400
        assert covered_days > 11 * 365
        assert parameters['interval'] == '1d'
        assert data['history_window'] == '11y-warmup'


def test_us_intraday_keeps_exchange_time_and_merges_live_quote(intraday):
    data = parse_history(intraday, get_instrument('usgspc'), period='5')
    assert [row['time'] for row in data['rows']] == [
        '2026-07-08 09:30:00',
        '2026-07-08 09:35:00',
    ]
    current = data['rows'][-1]
    assert current['open'] == 101 and current['high'] == 105
    assert current['low'] == 100 and current['close'] == 104
    assert current['volume'] == 2000


def test_yahoo_csi_intraday_accepts_cny_and_converts_shares_to_lots(intraday):
    domestic = json.loads(json.dumps(intraday))
    result = domestic['chart']['result'][0]
    result['meta'].update({
        'symbol': '932000.SS',
        'currency': 'CNY',
        'exchangeTimezoneName': 'Asia/Shanghai',
    })
    result['indicators']['quote'][0]['volume'] = [10000, 20000, 0]
    data = parse_history(domestic, get_instrument('csi932000'), period='5')
    assert data['source'] == 'Yahoo Finance · 中证指数'
    assert data['volume_unit'] == '手'
    assert data['rows'][0]['volume'] == 100
    assert data['amount_unit'] is None


def test_us_hourly_accepts_yahoo_one_hour_granularity(intraday):
    hourly = json.loads(json.dumps(intraday))
    result = hourly['chart']['result'][0]
    result['meta']['dataGranularity'] = '1h'
    result['timestamp'][1:] = [int(datetime.fromisoformat(t).timestamp()) for t in [
        '2026-07-08T10:30:00-04:00',
        '2026-07-08T10:39:42-04:00',
    ]]
    data = parse_history(hourly, get_instrument('usgspc'), period='60')
    assert [row['time'] for row in data['rows']] == [
        '2026-07-08 09:30:00',
        '2026-07-08 10:30:00',
    ]


def test_us_intraday_fetch_and_api_route_minutes(intraday):
    instrument = get_instrument('usgspc')
    with patch('backend.yahoo.requests.get') as get:
        get.return_value.json.return_value = intraday
        data = fetch_intraday(instrument, '5')
        assert get.call_args.kwargs['params'] == {
            'range': '1mo',
            'interval': '5m',
            'includePrePost': 'false',
        }
        get.return_value.raise_for_status.assert_called_once()
    with patch('backend.main.load_market', return_value=data) as loader:
        response = TestClient(app).get('/api/market/usgspc?period=5')
        assert response.status_code == 200
        assert response.json()['bars'][-1]['time'] == '2026-07-08 09:35:00'
        loader.assert_called_once_with('5', False, symbol='usgspc')
