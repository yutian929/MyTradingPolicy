"""Yahoo adapters for the S&P China snapshot and US index price history."""

from datetime import datetime, timedelta
import math
from urllib.parse import quote
from zoneinfo import ZoneInfo

import requests

SYMBOL = "^SPCLLHCP"
URL = "https://query1.finance.yahoo.com/v8/finance/chart/%5ESPCLLHCP"
SHANGHAI = ZoneInfo("Asia/Shanghai")
INTRADAY_INTERVALS = {
    "1": "1m",
    "5": "5m",
    "15": "15m",
    "30": "30m",
    "60": "60m",
}
INTRADAY_GRANULARITIES = {**INTRADAY_INTERVALS, "60": "1h"}
INTRADAY_RANGES = {
    "1": "5d",
    "5": "1mo",
    "15": "1mo",
    "30": "1mo",
    "60": "3mo",
}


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


def _bar_time(timestamp: float, timezone: str, period: str) -> str:
    at = datetime.fromtimestamp(timestamp, ZoneInfo(timezone))
    if period == "day":
        return at.strftime("%Y-%m-%d")
    # Yahoo appends a live quote using the current second. Put it into the
    # exchange-aligned bar that starts at 09:30, so it updates rather than
    # creating a duplicate point beside the current candle.
    width = int(period)
    session_start = 9 * 60 + 30
    minute = at.hour * 60 + at.minute
    if minute >= session_start:
        minute = session_start + ((minute - session_start) // width) * width
        at = at.replace(hour=minute // 60, minute=minute % 60)
    return at.replace(second=0, microsecond=0).strftime("%Y-%m-%d %H:%M:%S")


def parse_history(payload: dict, instrument: dict, period: str = "day") -> dict:
    chart = payload['chart']
    if chart.get('error') or not chart.get('result'):
        raise ValueError('指数数据源未返回历史行情')
    result = chart['result'][0]
    meta = result['meta']
    symbol = instrument['yahoo_symbol']
    timezone = instrument['timezone']
    currency = instrument.get('yahoo_currency') or (
        'USD' if instrument.get('market') == '美国市场' else 'CNY'
    )
    if (meta.get('symbol'), meta.get('instrumentType'), meta.get('currency')) != (
        symbol,
        'INDEX',
        currency,
    ):
        raise ValueError('数据源返回的品种、资产类型或币种不匹配')
    if meta.get('exchangeTimezoneName') != timezone:
        raise ValueError('指数行情时区不匹配')
    if period != "day" and meta.get("dataGranularity") != INTRADAY_GRANULARITIES.get(period):
        raise ValueError("数据源返回的分钟周期不匹配")
    timestamps = result.get('timestamp') or []
    quotes = result.get('indicators', {}).get('quote') or []
    if not quotes:
        raise ValueError('数据源未返回有效历史 K 线')
    series = quotes[0]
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
        volumes = series.get('volume') or []
        bar_time = _bar_time(timestamp, timezone, period)
        volume = positive(volumes[i]) if i < len(volumes) else None
        if volume is not None and currency == 'CNY':
            volume /= 100
        row = {
            'time': bar_time,
            **prices,
            'volume': volume,
            'amount': None,
        }
        previous = rows.get(bar_time)
        if previous:
            # Preserve the candle accumulated by Yahoo and fold its trailing
            # real-time point into the close/high/low of that candle.
            row['open'] = previous['open']
            row['high'] = max(previous['high'], row['high'])
            row['low'] = min(previous['low'], row['low'])
            if previous['volume'] is not None:
                row['volume'] = max(previous['volume'], row['volume'] or 0)
        rows[bar_time] = row
    if len(rows) < 2:
        raise ValueError('数据源未返回足够的有效历史 K 线')
    source_market = '美国指数' if currency == 'USD' else '中证指数'
    return {'rows': [rows[key] for key in sorted(rows)], 'provider': 'yahoo',
            'source': f'Yahoo Finance · {source_market}', 'source_symbol': symbol,
            'source_url': instrument['source_url'], 'timezone': timezone,
            'volume_unit': '股' if currency == 'USD' else '手',
            'amount_unit': '美元' if currency == 'USD' else None}


def fetch_history(instrument: dict, since: str | None = None) -> dict:
    url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + quote(instrument['yahoo_symbol'], safe='')
    timezone = ZoneInfo(instrument['timezone'])
    end = datetime.now(timezone)
    try:
        start = end.replace(year=end.year - 11)
    except ValueError:
        start = end.replace(year=end.year - 11, day=28)
    # A small buffer covers weekends around the one-year strategy warm-up boundary.
    start -= timedelta(days=7)
    params = {
        'period1': int(start.timestamp()),
        'period2': int(end.timestamp()) + 86400,
        'interval': '1d',
    }
    if since:
        start = datetime.strptime(since[:10], '%Y-%m-%d').replace(
            tzinfo=timezone
        )
        params = {
            'period1': int(start.timestamp()),
            'period2': int(end.timestamp()) + 86400,
            'interval': '1d',
        }
    response = requests.get(url, params=params,
                            headers={'User-Agent': 'MyTradingPolicy/0.1', 'Accept': 'application/json'}, timeout=15)
    response.raise_for_status()
    return {**parse_history(response.json(), instrument), 'history_window': '11y-warmup'}


def fetch_intraday(instrument: dict, period: str, since: str | None = None) -> dict:
    interval = INTRADAY_INTERVALS.get(period)
    if interval is None:
        raise ValueError("美国指数不支持所请求的分钟周期")
    timezone = ZoneInfo(instrument['timezone'])
    url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + quote(instrument['yahoo_symbol'], safe='')
    params: dict[str, str | int] = {
        'range': INTRADAY_RANGES[period],
        'interval': interval,
        'includePrePost': 'false',
    }
    if since:
        start = datetime.strptime(since[:19], '%Y-%m-%d %H:%M:%S').replace(tzinfo=timezone)
        now = datetime.now(timezone)
        # Yahoo accepts at most eight days per 1-minute request. Seven days
        # still spans a normal weekend and avoids a failing refresh/rebuild.
        if period == "1":
            start = max(start, now - timedelta(days=7))
        params = {
            'period1': int(start.timestamp()),
            'period2': int(now.timestamp()) + 60,
            'interval': interval,
            'includePrePost': 'false',
        }
    response = requests.get(
        url,
        params=params,
        headers={'User-Agent': 'MyTradingPolicy/0.1', 'Accept': 'application/json'},
        timeout=15,
    )
    response.raise_for_status()
    return parse_history(response.json(), instrument, period=period)
