import json
import subprocess
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient
import pytest

from backend import market as market_module
from backend.main import app
from backend.yahoo import fetch_snapshot, parse_snapshot


@pytest.fixture
def payload():
    return {"chart": {"error": None, "result": [{
        "meta": {"symbol": "^SPCLLHCP", "instrumentType": "INDEX", "currency": "CNY",
                 "regularMarketTime": 1795679350, "regularMarketPrice": 4008.24,
                 "chartPreviousClose": 3983.83, "regularMarketDayHigh": 4013.7,
                 "regularMarketDayLow": 3979.95, "regularMarketVolume": 0},
        "timestamp": [1795679350],
        "indicators": {"quote": [{"open": [3996.12], "volume": [0]}]},
    }]}}


def test_snapshot_preserves_quote_without_fabricating_history_or_volume(payload):
    data = parse_snapshot(payload)
    quote = data['quote']
    assert quote['time'] == '2026-11-26 15:49:10'
    assert quote['close'] == 4008.24 and quote['open'] == 3996.12
    assert quote['change'] == 24.41
    assert quote['change_pct'] == pytest.approx(0.6127270521)
    assert quote['volume'] is None and quote['amount'] is None
    assert data['rows'] == [] and data['data_kind'] == 'snapshot'


@pytest.mark.parametrize('field,value', [
    ('symbol', '^SPCLLHCT'), ('symbol', '515450.SS'), ('instrumentType', 'ETF'),
    ('currency', 'USD'), ('regularMarketPrice', None), ('regularMarketPrice', float('nan')),
    ('regularMarketPrice', -1), ('regularMarketTime', None),
])
def test_rejects_wrong_instrument_and_invalid_quotes(payload, field, value):
    payload['chart']['result'][0]['meta'][field] = value
    with pytest.raises(ValueError):
        parse_snapshot(payload)


def test_missing_previous_close_and_old_open_are_not_filled(payload):
    result = payload['chart']['result'][0]
    del result['meta']['chartPreviousClose']
    result['timestamp'][0] -= 86400
    quote = parse_snapshot(payload)['quote']
    assert quote['previous_close'] is None
    assert quote['change'] is None and quote['change_pct'] is None
    assert quote['open'] is None


def test_fetch_uses_one_day_window_for_previous_close(payload):
    with patch('backend.yahoo.requests.get') as get:
        get.return_value.json.return_value = payload
        assert fetch_snapshot()['quote']['close'] == 4008.24
        assert get.call_args.kwargs['params'] == {'range': '1d', 'interval': '1d'}
        get.return_value.raise_for_status.assert_called_once()


def test_snapshot_api_skips_indicator_calculation(payload):
    data = {**parse_snapshot(payload), 'fetched_at': '2026-11-26T16:00:00+08:00',
            'cache_status': 'fresh', 'warning': None}
    with patch('backend.main.load_market', return_value=data) as loader, patch('backend.main.calculate') as calculate:
        response = TestClient(app).get('/api/market/spcllhcp')
        assert response.status_code == 200
        body = response.json()
        assert body['instrument']['code'] == 'SPCLLHCP'
        assert body['bars'] == [] and body['parameters']['ema'] == []
        assert body['quote']['previous_close'] == 3983.83
        calculate.assert_not_called()
        loader.assert_called_once_with('day', False, symbol='spcllhcp')


def test_snapshot_provider_and_failure_keep_separate_stale_quote(payload, tmp_path, monkeypatch):
    monkeypatch.setattr(market_module, 'CACHE', tmp_path)
    data = parse_snapshot(payload)
    with patch.object(
        market_module.subprocess,
        'run',
        side_effect=[subprocess.SubprocessError(), SimpleNamespace(stdout=json.dumps(data))],
    ) as worker:
        fresh = market_module.load_market('day', symbol='spcllhcp')
        assert worker.call_args_list[0].args[0][-3:] == ['ftmarkets', 'day', 'spcllhcp']
        assert worker.call_args_list[1].args[0][-3:] == ['yahoo', 'day', 'spcllhcp']
        assert fresh['cache_status'] == 'fresh'
    with patch.object(market_module.subprocess, 'run', side_effect=subprocess.SubprocessError):
        stale = market_module.load_market('day', refresh=True, symbol='spcllhcp')
        assert stale['quote'] == fresh['quote']
        assert stale['cache_status'] == 'stale' and stale['warning']
        assert stale['coverage_note'] == fresh['coverage_note']
