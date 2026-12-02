"""Dividend-point estimates from matching price / gross-total-return indices.

This is realized dividends for the changing historical basket, NOT the usual
dividend yield of today's constituents. Keep it a separately labelled source.
TR[t] = TR[t-1] * (P[t] + D[t]) / P[t-1].
"""
from collections import deque
import csv
from datetime import date, datetime, timedelta
from io import BytesIO, StringIO
from zipfile import ZipFile, BadZipFile
from zoneinfo import ZoneInfo

import requests

from .csindex import numeric

FT_URL = "https://markets.ft.com/data/chartapi/series"
FRED_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv"
METHOD = "近365日分红点数收益率（价格/全收益指数推算），单位：%"
NOTE = "依据价格指数与全收益指数推算近一年实际分红，反映历史成分组合，与当前成分股的标准股息率不同。满一年后才绘制；缺失或异常窗口留空。"


def derive_yields(prices: dict, totals: dict) -> list[dict]:
    today = datetime.now(ZoneInfo("Asia/Shanghai")).date()
    dates = sorted(set(prices) | set(totals))
    window = deque()
    previous = None
    first = None
    rows = []
    for stamp in dates:
        day = date.fromisoformat(stamp)
        if day > today:
            continue
        price, total = numeric(prices.get(stamp)), numeric(totals.get(stamp))
        if price is None and total is None:
            continue  # Common exchange holidays are not observations.
        valid = price is not None and total is not None and price > 0 and total > 0
        if first is None:
            if not valid:
                continue
            first = day
        dividend = None
        if previous and valid:
            prior_day, prior_price, prior_total = previous
            if prior_price and prior_total and (day - prior_day).days <= 14:
                dividend = prior_price * total / prior_total - price
                # Both sources quote to .01. Keep signed residuals (clipping each
                # negative day to zero would bias the annual dividend upward).
                error = .005 * (1 + total / prior_total + prior_price / prior_total
                                + prior_price * total / prior_total ** 2) * 1.01 + 1e-8
                if dividend < -error:
                    dividend = None
        if previous:
            window.append((day, dividend))
        previous = (day, price if valid else None, total if valid else None)
        cutoff = day - timedelta(days=365)
        while window and window[0][0] <= cutoff:
            window.popleft()
        if (day - first).days < 365:
            continue
        complete = valid and len(window) >= 200 and all(value is not None for _, value in window)
        value = max(0, sum(value for _, value in window)) / price * 100 if complete else None
        rows.append({"time": stamp, "value": round(value, 6) if value is not None else None, "approximate": True})
    if not any(row["value"] is not None for row in rows):
        raise ValueError("缺少可用于完整365日推算的匹配价格/全收益序列")
    return rows


def parse_ft_pair(payload: dict) -> list[dict]:
    dates = [str(stamp)[:10] for stamp in payload.get("Dates", [])]
    if not dates or dates != sorted(set(dates)):
        raise ValueError("FT日期序列为空、重复或乱序")
    series = []
    for issue, symbol in [("595992379", "SPCLLHCP"), ("596018877", "SPCLLHCT")]:
        elements = [item for item in payload.get("Elements", [])
                    if str(item.get("Symbol")) == issue and item.get("DisplaySymbol") == symbol
                    and item.get("Currency") == "CNY" and item.get("Status") == 1]
        if len(elements) != 1:
            raise ValueError("FT价格/全收益指数身份不匹配")
        closes = [item.get("Values", []) for item in elements[0].get("ComponentSeries", []) if item.get("Type") == "Close"]
        if len(closes) != 1 or len(closes[0]) != len(dates):
            raise ValueError("FT两条指数未严格按日期对齐")
        series.append(dict(zip(dates, closes[0])))
    return derive_yields(*series)


def fetch_ft_derived(_: dict) -> list[dict]:
    body = {
        "days": 10000, "dataNormalized": False, "dataPeriod": "Day", "dataInterval": 1,
        "realtime": False, "yFormat": "0.########", "timeServiceFormat": "JSON", "returnDateType": "ISO8601",
        "elements": [{"Label": label, "Type": "price", "Symbol": issue, "OverlayIndicators": [], "Params": {}}
                     for label, issue in [("price", "595992379"), ("total", "596018877")]],
    }
    response = requests.post(FT_URL, json=body, timeout=(5, 20), headers={
        "User-Agent": "MyTradingPolicy/0.1", "Referer": "https://markets.ft.com/data/indices/tearsheet/summary?s=SPCLLHCT:IOM",
    })
    response.raise_for_status()
    return parse_ft_pair(response.json())


def parse_fred_pair(content: bytes) -> list[dict]:
    # FRED returns CSV for matching frequencies, ZIP for separately labelled
    # Daily / Daily Close. Read in memory, never extract downloaded paths.
    try:
        if content.startswith(b"PK"):
            with ZipFile(BytesIO(content)) as archive:
                if sum(info.file_size for info in archive.infolist()) > 10_000_000:
                    raise ValueError("FRED数据包过大")
                texts = [archive.read(name).decode("utf-8-sig") for name in archive.namelist() if name.endswith(".csv")]
        else:
            texts = [content.decode("utf-8-sig")]
    except (BadZipFile, UnicodeError) as exc:
        raise ValueError("FRED数据包格式错误") from exc
    series = {"NASDAQCOM": {}, "NASDAQXCMP": {}}
    found = set()
    for text in texts:
        reader = csv.DictReader(StringIO(text))
        columns = set(reader.fieldnames or [])
        if "observation_date" not in columns:
            raise ValueError("FRED缺少日期列")
        codes = set(series) & columns
        found.update(codes)
        for row in reader:
            day = date.fromisoformat(row["observation_date"]).isoformat()
            for code in codes:
                series[code][day] = numeric(row[code])
    if found != set(series):
        raise ValueError("FRED未返回配套的NASDAQCOM和NASDAQXCMP")
    return derive_yields(series["NASDAQCOM"], series["NASDAQXCMP"])


def fetch_fred_derived(_: dict) -> list[dict]:
    response = requests.get(FRED_URL, params={"id": "NASDAQCOM,NASDAQXCMP", "cosd": "2015-01-01"}, timeout=(5, 20))
    response.raise_for_status()
    return parse_fred_pair(response.content)


def derived_sources(instrument: dict) -> list[dict]:
    if instrument["symbol"] == "spcllhcp":
        return [{"provider": "ft_derived", "source": "FT · 分红点数收益率（推算）", "source_code": "SPCLLHCP/SPCLLHCT",
                 "source_url": "https://markets.ft.com/data/indices/tearsheet/summary?s=SPCLLHCT:IOM",
                 "methodology": METHOD, "note": NOTE, "frequency": "daily", "fetch": fetch_ft_derived}]
    if instrument["symbol"] == "usixic":
        return [{"provider": "fred_derived", "source": "Nasdaq/FRED · 分红点数收益率（推算）", "source_code": "NASDAQCOM/NASDAQXCMP",
                 "source_url": "https://fred.stlouisfed.org/series/NASDAQXCMP",
                 "methodology": METHOD, "note": NOTE + " 原始数据：Nasdaq，经FRED发布。", "frequency": "daily", "fetch": fetch_fred_derived}]
    return []
