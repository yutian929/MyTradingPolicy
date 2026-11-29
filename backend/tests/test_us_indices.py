from datetime import datetime
import json
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient
import pytest

from backend import market as market_module
from backend.instruments import get_instrument
from backend.main import app
from backend.yahoo import fetch_history, parse_history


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
