import json
import subprocess
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend import market as market_module
from backend.fetch import fetch
from backend.tests.test_market import prices, sample


def test_catalog_is_indices_only_and_includes_both_markets():
    data = TestClient(app).get('/api/instruments').json()
    items = data['items']
    assert data['supported_types'] == ['index']
    assert len(items) == len({i['symbol'] for i in items}) == 46
    assert sum(i['market'] == '中国市场' for i in items) == 40
    assert sum(i['market'] == '美国市场' for i in items) == 6
    assert {i['market'] for i in items} == {'中国市场', '美国市场'}
    assert {i['code'] for i in items if i['market'] == '美国市场'} == {'^GSPC', '^DJI', '^IXIC', '^NDX', '^RUT', '^SOX'}
    assert all(i['minutes'] for i in items if i['market'] == '美国市场')
    assert {i['type'] for i in items} == {'index'}
    assert len({i['category'] for i in items}) == 5
    sp = next(i for i in items if i['code'] == 'SPCLLHCP')
    assert sp['total_return_code'] == 'SPCLLHCT'
    assert sp['history'] is True
    assert not any(i['code'] == '515450' for i in items)


def test_market_selection_routes_symbol_and_rejects_stock_or_fund():
    client = TestClient(app)
    with patch('backend.main.load_market', return_value=sample()) as loader:
        result = client.get('/api/market/sz399986?period=week')
        assert result.status_code == 200
        assert result.json()['instrument']['name'] == '中证银行'
        loader.assert_called_once_with('day', False, symbol='sz399986')
        for symbol in ['sz000001', 'sh515450', 'unknown']:
            assert client.get(f'/api/market/{symbol}').status_code == 404
        assert loader.call_count == 1


def test_newly_connected_indices_enable_minutes_while_uncovered_indices_stay_disabled():
    with patch('backend.main.load_market', return_value=sample()) as loader:
        client = TestClient(app)
        for period in ['week', 'month', 'quarter', 'year', '1', '5', '60']:
            sp = client.get(f'/api/market/spcllhcp?period={period}')
            if period in ['week', 'month', 'quarter', 'year']:
                assert sp.status_code == 200
            else:
                assert sp.status_code == 422
        for symbol in ['bj899050', 'csi932000', 'csi931865', 'csiH30199',
                       'csi930713', 'csiH30269', 'csi930955', 'csi932315']:
            assert client.get(f'/api/market/{symbol}?period=1').status_code == 200
        for symbol in ['csi930847', 'csi931155']:
            assert client.get(f'/api/market/{symbol}?period=1').status_code == 422
        assert loader.call_count == 12


def test_beijing_source_failure_does_not_fall_back_to_shenzhen(tmp_path, monkeypatch):
    monkeypatch.setattr(market_module, 'CACHE', tmp_path)
    with patch.object(
        market_module.subprocess, 'run', side_effect=subprocess.SubprocessError('offline')
    ) as worker:
        with pytest.raises(RuntimeError, match='行情源暂时不可用'):
            market_module.load_market('day', symbol='bj899050')
    assert worker.call_count == 2
    assert worker.call_args_list[0].args[0][3:] == ['csindex', 'day', 'bj899050']
    assert worker.call_args_list[1].args[0][3:] == ['eastmoney', 'day', 'bj899050']


def test_intraday_uses_one_minute_source_and_latest_session_only():
    data = sample()
    data['rows'] = [
        {**data['rows'][0], 'time': '2025-02-24 15:00:00'},
        {**data['rows'][1], 'time': '2025-02-25 09:30:00'},
        {**data['rows'][2], 'time': '2025-02-25 09:31:00'},
    ]
    with patch('backend.main.load_market', return_value=data) as loader:
        result = TestClient(app).get('/api/market/sh000001?period=1')
        assert result.status_code == 200
        assert [bar['time'] for bar in result.json()['bars']] == [
            '2025-02-25 09:30:00',
            '2025-02-25 09:31:00',
        ]
        loader.assert_called_once_with('1', False, symbol='sh000001')


def test_index_caches_are_isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(market_module, 'CACHE', tmp_path)
    shanghai = sample()
    bank = sample()
    bank['rows'][-1]['close'] = 1500
    (tmp_path / 'sh000001-day.json').write_text(json.dumps(shanghai))
    (tmp_path / 'sz399986-day.json').write_text(json.dumps(bank))
    with patch.object(market_module.subprocess, 'run') as worker:
        assert market_module.load_market('day')['rows'][-1]['close'] == 139
        assert market_module.load_market('day', symbol='sz399986')['rows'][-1]['close'] == 1500
        worker.assert_not_called()


def test_worker_receives_selected_index_code():
    frame = prices().rename(columns={'time': 'date'})
    with patch('backend.fetch.api', return_value=lambda **kwargs: frame) as resolver:
        fetch('eastmoney', 'day', 'csiH30269')
        resolver.assert_called_once_with('index_zh_daily_em', 'stock_zh_index_daily_em')
    with patch('backend.fetch.api') as resolver, patch(
        'backend.fetch.merge_tencent_live_daily', side_effect=lambda result, _: result
    ):
        resolver.return_value.return_value = frame
        fetch('tencent', 'day', 'sz399986')
        parameters = resolver.return_value.call_args.kwargs
        assert parameters['symbol'] == 'sz399986'
        assert parameters['start_date'] == '20150101'
        assert len(parameters['end_date']) == 8


def test_incremental_worker_requests_only_overlap_window():
    frame = prices().rename(columns={'time': 'date'})
    with patch('backend.fetch.api') as resolver:
        resolver.return_value.return_value = frame
        fetch('eastmoney', 'day', 'sh000001', '2025-02-15')
        parameters = resolver.return_value.call_args.kwargs
        assert parameters['start_date'] == '20250215'
    with patch('backend.fetch.requests.get') as request:
        request.return_value.json.return_value = {'data': {'klines': [
            '2025-02-20 09:25:00,100,101,102,99,1000,10000,0,0,0,0',
            '2025-02-20 09:30:00,101,102,103,100,1100,12000,0,0,0,0',
        ]}}
        result = fetch('eastmoney', '5', 'sh000001', '2025-02-20 09:30:00')
    assert [row['time'] for row in result['rows']] == ['2025-02-20 09:30:00']
    assert request.call_args.kwargs['params']['klt'] == '5'


@pytest.mark.parametrize('symbol,secid', [
    ('sh000001', '1.000001'),
    ('sz399001', '0.399001'),
])
def test_eastmoney_minutes_uses_catalog_exchange_without_code_map(symbol, secid):
    with patch('backend.fetch.requests.get') as request:
        request.return_value.json.return_value = {'data': {'trends': [
            '2026-11-30 09:30:00,100,101,102,99,1000,10000,100.5',
        ]}}
        result = fetch('eastmoney', '1', symbol)
    assert len(result['rows']) == 1
    assert request.call_count == 1
    assert request.call_args.kwargs['params']['secid'] == secid


def test_tencent_minute_kline_is_a_fresh_ohlcv_fallback():
    payload = {'data': {'sh000985': {
        'qt': {'sh000985': ['1', '中证全指', '000985']},
        'm1': [
            ['202612010930', '5048.29', '5049.10', '5050.00', '5047.80', '1234'],
            ['202612010931', '5049.10', '5051.20', '5051.50', '5048.90', '1500'],
        ],
    }}}
    with patch('backend.fetch.requests.get') as request:
        request.return_value.json.return_value = payload
        result = fetch('tencent', '1', 'sh000985')
    assert result['provider'] == 'tencent'
    assert result['rows'][-1]['time'] == '2026-12-01 09:31:00'
    assert result['rows'][-1]['close'] == 5051.2
    assert result['rows'][-1]['amount'] is None
    assert request.call_args.kwargs['params']['param'] == 'sh000985,m1,,640'


def test_tencent_beijing_time_sharing_keeps_unknown_ohl_without_fabrication():
    empty_kline = SimpleNamespace(
        json=lambda: {'data': {'bj899050': {
            'qt': {'bj899050': ['62', '北证50', '899050']}, 'm1': [],
        }}},
        raise_for_status=lambda: None,
    )
    points = SimpleNamespace(
        json=lambda: {'data': {'bj899050': {
            'data': {'date': '20261201', 'data': [
                '0930 881.85 100', '0931 877.84 250',
            ]},
            'qt': {'bj899050': ['62', '北证50', '899050']},
        }}},
        raise_for_status=lambda: None,
    )
    with patch('backend.fetch.requests.get', side_effect=[empty_kline, points]):
        result = fetch('tencent', '1', 'bj899050')
    assert result['rows'] == [
        {'time': '2026-12-01 09:30:00', 'open': None, 'high': None,
         'low': None, 'close': 881.85, 'volume': 100.0, 'amount': None},
        {'time': '2026-12-01 09:31:00', 'open': None, 'high': None,
         'low': None, 'close': 877.84, 'volume': 150.0, 'amount': None},
    ]
    assert '开高低留空' in result['coverage_note']
