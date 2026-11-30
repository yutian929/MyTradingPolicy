"""Financial Times Markets daily-history adapter for SPCLLHCP.

FT's public summary chart identifies the price-return index with issue ID
595992379.  Its chart endpoint exposes daily OHLC values from 2020-05-14.
"""

from datetime import datetime
import math
from zoneinfo import ZoneInfo

import requests

ISSUE_ID = "595992379"
SYMBOL = "SPCLLHCP:IOM"
URL = "https://markets.ft.com/data/chartapi/series"
SOURCE_URL = (
    "https://markets.ft.com/data/indices/tearsheet/summary?s=SPCLLHCP:IOM"
)
SHANGHAI = ZoneInfo("Asia/Shanghai")


def _positive(value):
    if (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(value)
        and value > 0
    ):
        return float(value)
    return None


def parse_history(payload: dict, since: str | None = None) -> dict:
    elements = payload.get("Elements") or []
    element = next(
        (
            item
            for item in elements
            if str(item.get("Symbol")) == ISSUE_ID and item.get("Type") == "price"
        ),
        None,
    )
    if (
        not element
        or element.get("Status") != 1
        or element.get("Currency") != "CNY"
        or "China" not in str(element.get("CompanyName", ""))
    ):
        raise ValueError("数据源返回的品种不是人民币 SPCLLHCP 价格指数")

    dates = payload.get("Dates") or []
    components = {
        str(item.get("Type", "")).lower(): item.get("Values") or []
        for item in element.get("ComponentSeries") or []
    }
    required = ("open", "high", "low", "close")
    if not dates or any(len(components.get(key, [])) != len(dates) for key in required):
        raise ValueError("数据源未返回完整日 K 序列")

    since_date = datetime.fromisoformat(since[:10]).date() if since else None
    rows = []
    for index, raw_date in enumerate(dates):
        try:
            day = datetime.fromisoformat(str(raw_date).replace("Z", "+00:00")).date()
        except ValueError:
            continue
        if since_date and day < since_date:
            continue
        prices = {key: _positive(components[key][index]) for key in required}
        if any(value is None for value in prices.values()):
            continue
        if prices["high"] < max(prices["open"], prices["close"]):
            continue
        if prices["low"] > min(prices["open"], prices["close"]):
            continue
        rows.append(
            {
                "time": day.isoformat(),
                **prices,
                # An index level has no directly traded volume or turnover.
                "volume": None,
                "amount": None,
            }
        )
    rows = list({row["time"]: row for row in rows}.values())
    rows.sort(key=lambda row: row["time"])
    if not rows:
        raise ValueError("数据源未返回有效日 K")
    return {
        "rows": rows,
        "data_kind": "history",
        "provider": "ftmarkets",
        "source": "Financial Times Markets · 标普指数",
        "source_symbol": SYMBOL,
        "source_url": SOURCE_URL,
        "timezone": "Asia/Shanghai",
        "volume_unit": None,
        "amount_unit": None,
        "coverage_note": "当前公开接口可提供 2020-05-14 起的完整日 K；更早历史需通过标普 DJI 或授权数据终端取得。",
    }


def fetch_history(since: str | None = None) -> dict:
    days = 10_000
    if since:
        start = datetime.fromisoformat(since[:10]).date()
        days = max(14, (datetime.now(SHANGHAI).date() - start).days + 3)
    body = {
        "days": days,
        "dataNormalized": False,
        "dataPeriod": "Day",
        "dataInterval": 1,
        "realtime": False,
        "yFormat": "0.##",
        "timeServiceFormat": "JSON",
        "returnDateType": "ISO8601",
        "elements": [
            {
                "Label": "price",
                "Type": "price",
                "Symbol": ISSUE_ID,
                "OverlayIndicators": [],
                "Params": {},
            }
        ],
    }
    response = requests.post(
        URL,
        json=body,
        headers={
            "User-Agent": "MyTradingPolicy/0.1",
            "Accept": "application/json",
            "Referer": SOURCE_URL,
        },
        timeout=20,
    )
    response.raise_for_status()
    return parse_history(response.json(), since=since)
