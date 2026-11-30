"""Official China Securities Index daily-history adapter."""

from datetime import datetime
import math

import requests


URL = "https://www.csindex.com.cn/csindex-home/perf/index-perf"


def numeric(value):
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None


def parse_history(payload: dict, instrument: dict) -> dict:
    rows = []
    for item in payload.get("data") or []:
        if str(item.get("indexCode")) != instrument["code"]:
            continue
        close = numeric(item.get("close"))
        if close is None or close <= 0:
            continue
        open_, high, low = (numeric(item.get(key)) for key in ("open", "high", "low"))
        valid_ohlc = (
            open_ is not None
            and high is not None
            and low is not None
            and low > 0
            and high >= max(open_, close)
            and low <= min(open_, close)
        )
        volume = numeric(item.get("tradingVol"))
        amount = numeric(item.get("tradingValue"))
        rows.append(
            {
                "time": datetime.strptime(str(item["tradeDate"]), "%Y%m%d").strftime(
                    "%Y-%m-%d"
                ),
                "open": open_ if valid_ohlc else None,
                "high": high if valid_ohlc else None,
                "low": low if valid_ohlc else None,
                "close": close,
                # Official volume is shares; the application displays A-share lots.
                "volume": volume / 100 if volume is not None and volume >= 0 else None,
                # Official turnover is published in CNY 100 millions.
                "amount": amount * 100_000_000 if amount is not None and amount >= 0 else None,
            }
        )
    rows.sort(key=lambda row: row["time"])
    rows = list({row["time"]: row for row in rows}.values())
    if not rows:
        raise ValueError("中证官网未返回该指数的日线数据")

    close_only = rows[-1]["open"] is None
    if not close_only:
        # Some indices have close-only history before official OHLC publication.
        # Keep genuine candles and never manufacture old open/high/low values.
        rows = [row for row in rows if row["open"] is not None]
    return {
        "rows": rows,
        "provider": "csindex",
        "source": "中证指数官网",
        "data_kind": "close_only" if close_only else "history",
        "coverage_note": (
            "官方仅发布每日收盘点位，因此以收盘价日线展示。"
            if close_only
            else "中证指数官网日线。"
        ),
        "volume_unit": "手",
        "amount_unit": "元",
    }


def fetch_history(instrument: dict, since: str | None = None) -> dict:
    start = since[:10].replace("-", "") if since else "20150101"
    response = requests.get(
        URL,
        params={
            "indexCode": instrument["code"],
            "startDate": start,
            "endDate": datetime.now().strftime("%Y%m%d"),
        },
        headers={"Referer": "https://www.csindex.com.cn/", "User-Agent": "Mozilla/5.0"},
        timeout=35,
    )
    response.raise_for_status()
    return parse_history(response.json(), instrument)
