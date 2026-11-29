"""Latest quote adapter for the S&P price index; never synthesize history."""

from datetime import datetime
import math
from urllib.parse import quote
from zoneinfo import ZoneInfo

import requests

SYMBOL = "^SPCLLHCP"
URL = "https://query1.finance.yahoo.com/v8/finance/chart/%5ESPCLLHCP"
SHANGHAI = ZoneInfo("Asia/Shanghai")


def positive(value):
    if (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(value)
        and value > 0
    ):
        return float(value)
    return None


def parse_snapshot(payload: dict) -> dict:
    chart = payload["chart"]
    if chart.get("error") or not chart.get("result"):
        raise ValueError("标普指数数据源未返回行情")
    result = chart["result"][0]
    meta = result["meta"]
    if (meta.get("symbol"), meta.get("instrumentType"), meta.get("currency")) != (
        SYMBOL,
        "INDEX",
        "CNY",
    ):
        raise ValueError("数据源返回的品种不是人民币 SPCLLHCP 价格指数")
    price = positive(meta.get("regularMarketPrice"))
    timestamp = positive(meta.get("regularMarketTime"))
    if price is None or timestamp is None:
        raise ValueError("指数点位或行情时间无效")
    at = datetime.fromtimestamp(timestamp, SHANGHAI)
    previous = positive(meta.get("previousClose")) or positive(
        meta.get("chartPreviousClose")
    )
    opening = None
    # Use today's opening only when the daily observation is for the quote date.
    timestamps = result.get("timestamp") or []
    quotes = result.get("indicators", {}).get("quote") or []
    if timestamps and quotes and positive(timestamps[-1]):
        opens = quotes[0].get("open") or []
        if (
            len(opens) == len(timestamps)
            and datetime.fromtimestamp(timestamps[-1], SHANGHAI).date() == at.date()
        ):
            opening = positive(opens[-1])
    high = positive(meta.get("regularMarketDayHigh"))
    low = positive(meta.get("regularMarketDayLow"))
    if high is not None and low is not None and high < low:
        raise ValueError("指数日内高低点无效")
    return {
        "rows": [],
        "data_kind": "snapshot",
        "provider": "yahoo",
        "source": "Yahoo Finance · 标普指数",
        "source_symbol": SYMBOL,
        "source_url": "https://finance.yahoo.com/quote/%5ESPCLLHCP/",
        "coverage_note": "当前数据源仅提供最新行情，尚未取得可用的历史序列，暂不显示 K 线及技术指标。",
        "quote": {
            "time": at.strftime("%Y-%m-%d %H:%M:%S"),
            "close": price,
            "open": opening,
            "high": high,
            "low": low,
            # Index volume is not supplied; Yahoo's zero is not observed turnover.
            "volume": None,
            "amount": None,
            "previous_close": previous,
            "change": round(price - previous, 8) if previous else None,
            "change_pct": (price / previous - 1) * 100 if previous else None,
        },
    }


def fetch_snapshot() -> dict:
    # chartPreviousClose is the prior close for this one-day request, not the
    # beginning of an arbitrary multi-year window.
    response = requests.get(
        URL,
        params={"range": "1d", "interval": "1d"},
        headers={"User-Agent": "MyTradingPolicy/0.1", "Accept": "application/json"},
        timeout=15,
    )
    response.raise_for_status()
    return parse_snapshot(response.json())


def parse_history(payload: dict, instrument: dict) -> dict:
    chart = payload['chart']
    if chart.get('error') or not chart.get('result'):
        raise ValueError('指数数据源未返回历史行情')
    result = chart['result'][0]
    meta = result['meta']
    symbol = instrument['yahoo_symbol']
    timezone = instrument['timezone']
    if (meta.get('symbol'), meta.get('instrumentType'), meta.get('currency')) != (symbol, 'INDEX', 'USD'):
        raise ValueError('数据源返回的品种不是所请求的美元指数')
    if meta.get('exchangeTimezoneName') != timezone:
        raise ValueError('指数行情时区不匹配')
    timestamps = result.get('timestamp') or []
    series = result['indicators']['quote'][0]
    rows = {}
    for i, timestamp in enumerate(timestamps):
        if positive(timestamp) is None:
            continue
        prices = {key: positive(series[key][i]) if i < len(series.get(key, [])) else None
                  for key in ('open', 'high', 'low', 'close')}
        if any(value is None for value in prices.values()):
            continue
        if prices['high'] < max(prices['open'], prices['close']) or prices['low'] > min(prices['open'], prices['close']):
            continue
        day = datetime.fromtimestamp(timestamp, ZoneInfo(timezone)).strftime('%Y-%m-%d')
        volumes = series.get('volume') or []
        rows[day] = {'time': day, **prices, 'volume': positive(volumes[i]) if i < len(volumes) else None, 'amount': None}
    if len(rows) < 2:
        raise ValueError('数据源未返回足够的有效历史 K 线')
    return {'rows': [rows[day] for day in sorted(rows)], 'provider': 'yahoo',
            'source': 'Yahoo Finance · 美国指数', 'source_symbol': symbol,
            'source_url': instrument['source_url'], 'timezone': timezone,
            'volume_unit': '股', 'amount_unit': '美元'}


def fetch_history(instrument: dict, since: str | None = None) -> dict:
    url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + quote(instrument['yahoo_symbol'], safe='')
    params = {'range': '10y', 'interval': '1d'}
    if since:
        start = datetime.strptime(since[:10], '%Y-%m-%d').replace(
            tzinfo=ZoneInfo(instrument['timezone'])
        )
        params = {
            'period1': int(start.timestamp()),
            'period2': int(datetime.now(ZoneInfo(instrument['timezone'])).timestamp()) + 86400,
            'interval': '1d',
        }
    response = requests.get(url, params=params,
                            headers={'User-Agent': 'MyTradingPolicy/0.1', 'Accept': 'application/json'}, timeout=15)
    response.raise_for_status()
    return parse_history(response.json(), instrument)
