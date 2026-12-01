"""Isolated AKShare worker: parent bounds provider execution with a timeout."""

import contextlib
from datetime import datetime, timedelta
import json
import math
import sys
from zoneinfo import ZoneInfo
import pandas as pd
import akshare as ak
import requests
from .instruments import get_instrument


def api(current: str, legacy: str):
    return getattr(ak, current, None) or getattr(ak, legacy)


def merge_tencent_live_daily(result: dict, instrument: dict) -> dict:
    """Append Tencent's live quote when its history ends at yesterday's close.

    Tencent's historical daily endpoint is stable but commonly omits the
    still-forming candle. Its quote endpoint carries the current session OHLCV.
    Matching the quote's previous close to the last historical close prevents
    a stale weekend or holiday quote from being assigned to the current date.
    """
    symbol = instrument["symbol"]
    if not symbol.startswith(("sh", "sz")):
        return result
    try:
        response = requests.get(
            f"https://qt.gtimg.cn/q={symbol}",
            headers={"Referer": "https://finance.qq.com/", "User-Agent": "Mozilla/5.0"},
            timeout=10,
        )
        response.raise_for_status()
        text = response.content.decode("gbk")
        fields = text.split('="', 1)[1].rsplit('"', 1)[0].split("~")
        if len(fields) < 36 or fields[2] != instrument["code"]:
            return result
        time = datetime.strptime(fields[30], "%Y%m%d%H%M%S").strftime("%Y-%m-%d")
        close, previous, open_, high, low = (
            float(fields[index]) for index in (3, 4, 5, 33, 34)
        )
        quote_close, volume, amount = (
            float(value) for value in fields[35].split("/")
        )
        if not all(
            math.isfinite(value)
            for value in (close, previous, open_, high, low, volume, amount)
        ):
            return result
        if (
            close <= 0
            or quote_close != close
            or volume < 0
            or amount < 0
            or high < max(open_, close)
            or low <= 0
            or low > min(open_, close)
        ):
            return result
    except (IndexError, UnicodeError, ValueError, requests.RequestException):
        return result

    rows = list(result.get("rows") or [])
    if not rows:
        return result
    last = rows[-1]
    last_time = str(last.get("time", ""))[:10]
    try:
        last_close = float(last["close"])
    except (KeyError, TypeError, ValueError):
        return result
    live = {
        "time": time,
        "open": open_,
        "high": high,
        "low": low,
        "close": close,
        "volume": volume,
        "amount": amount,
    }
    if last_time == time:
        rows[-1] = live
    elif last_time < time and math.isclose(last_close, previous, abs_tol=0.011):
        rows.append(live)
    else:
        return result
    return {
        **result,
        "rows": rows,
        "live_daily_provider": "tencent_quote",
        "live_daily_time": fields[30],
    }


def merge_intraday_live_daily(
    history: dict,
    intraday: dict,
    instrument: dict,
    *,
    today: str | None = None,
) -> dict:
    """Append a provisional daily candle built from the latest intraday session.

    Official CSI history deliberately contains finalized sessions only. Some
    CSI and Beijing indices nevertheless have current-session minute data from
    another provider. Keep the official history intact and append one observed
    daily candle so daily indicators and market-wide scans see the same session
    that is already visible in the time-sharing chart.
    """
    history_rows = list(history.get("rows") or [])
    intraday_rows = list(intraday.get("rows") or [])
    if not history_rows or not intraday_rows:
        return history

    last_history_day = str(history_rows[-1].get("time", ""))[:10]
    latest_intraday_day = str(intraday_rows[-1].get("time", ""))[:10]
    try:
        history_day = datetime.strptime(last_history_day, "%Y-%m-%d").date()
        session_day = datetime.strptime(latest_intraday_day, "%Y-%m-%d").date()
        timezone = ZoneInfo(instrument.get("timezone") or "Asia/Shanghai")
        current_day = (
            datetime.strptime(today, "%Y-%m-%d").date()
            if today
            else datetime.now(timezone).date()
        )
    except (TypeError, ValueError):
        return history
    if (
        session_day <= history_day
        or session_day > current_day
        or session_day < current_day - timedelta(days=14)
    ):
        return history

    session_rows = [
        row
        for row in intraday_rows
        if str(row.get("time", ""))[:10] == latest_intraday_day
    ]
    observed = []
    for row in session_rows:
        try:
            close = float(row["close"])
        except (KeyError, TypeError, ValueError):
            continue
        if not math.isfinite(close) or close <= 0:
            continue
        values = {}
        for key in ("open", "high", "low"):
            try:
                value = float(row.get(key))
            except (TypeError, ValueError):
                value = close
            values[key] = value if math.isfinite(value) and value > 0 else close
        if values["high"] < max(values["open"], close) or values["low"] > min(
            values["open"], close
        ):
            continue
        observed.append({**row, **values, "close": close})
    if not observed:
        return history

    def total(key: str) -> float | None:
        values = []
        for row in observed:
            try:
                value = float(row.get(key))
            except (TypeError, ValueError):
                continue
            if math.isfinite(value) and value >= 0:
                values.append(value)
        return sum(values) if values else None

    live = {
        "time": latest_intraday_day,
        "open": observed[0]["open"],
        "high": max(row["high"] for row in observed),
        "low": min(row["low"] for row in observed),
        "close": observed[-1]["close"],
        "volume": total("volume"),
        "amount": total("amount"),
    }
    return {
        **history,
        "rows": [*history_rows, live],
        "live_daily_provider": intraday.get("provider"),
        "live_daily_source": intraday.get("source"),
        "live_daily_time": str(observed[-1].get("time", "")),
        "live_daily_provisional": True,
    }


def fetch_eastmoney_minutes(
    instrument: dict, period: str, since: str | None = None
) -> pd.DataFrame:
    """Fetch one index directly without rebuilding AKShare's full code map.

    AKShare's index minute adapter first downloads a paginated mapping of every
    index code.  Market workers are short-lived subprocesses, so its in-process
    cache is lost after every refresh.  Our catalog already encodes the exchange
    in the symbol prefix, which is all Eastmoney's ``secid`` needs here.
    """
    market_id = {"sh": "1", "sz": "0"}.get(instrument["symbol"][:2])
    if market_id is None:
        raise ValueError("该指数暂不支持东方财富分钟行情")

    code = instrument["code"]
    if period == "1":
        url = "https://push2his.eastmoney.com/api/qt/stock/trends2/get"
        params = {
            "fields1": "f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13",
            "fields2": "f51,f52,f53,f54,f55,f56,f57,f58",
            "iscr": "0",
            "ndays": "5",
            "secid": f"{market_id}.{code}",
        }
        data_key = "trends"
        columns = [
            "时间",
            "开盘",
            "收盘",
            "最高",
            "最低",
            "成交量",
            "成交额",
            "均价",
        ]
    else:
        url = "https://push2his.eastmoney.com/api/qt/stock/kline/get"
        params = {
            "secid": f"{market_id}.{code}",
            "ut": "7eea3edcaed734bea9cbfc24409ed989",
            "fields1": "f1,f2,f3,f4,f5,f6",
            "fields2": "f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61",
            "klt": period,
            "fqt": "1",
            "beg": "0",
            "end": "20500000",
        }
        data_key = "klines"
        columns = [
            "时间",
            "开盘",
            "收盘",
            "最高",
            "最低",
            "成交量",
            "成交额",
            "振幅",
            "涨跌幅",
            "涨跌额",
            "换手率",
        ]

    response = requests.get(url, params=params, timeout=15)
    response.raise_for_status()
    payload = response.json().get("data")
    records = payload.get(data_key) if payload else None
    if not records:
        raise ValueError("数据源返回空行情")
    frame = pd.DataFrame([item.split(",") for item in records], columns=columns)
    if since:
        frame = frame.loc[
            pd.to_datetime(frame["时间"], errors="coerce") >= pd.to_datetime(since)
        ].copy()
    return frame


TENCENT_KLINE_URL = "https://ifzq.gtimg.cn/appstock/app/kline/mkline"
TENCENT_MINUTE_URL = "https://ifzq.gtimg.cn/appstock/app/minute/query"
TENCENT_HEADERS = {
    "Referer": "https://gu.qq.com/",
    "User-Agent": "Mozilla/5.0",
}


def _tencent_point_bucket(day: str, clock: str, width: int) -> str:
    hour, minute = int(clock[:2]), int(clock[2:])
    absolute = hour * 60 + minute
    session_start = 13 * 60 if absolute >= 13 * 60 else 9 * 60 + 30
    bucket = session_start + max(0, absolute - session_start) // width * width
    return f"{day} {bucket // 60:02d}:{bucket % 60:02d}:00"


def fetch_tencent_time_sharing(instrument: dict, period: str) -> pd.DataFrame:
    """Use observed Tencent time-sharing points when minute OHLC is unavailable.

    Beijing indices currently expose current-session price points and cumulative
    volume, but not minute OHLC.  One-minute rows therefore keep O/H/L unknown;
    wider bars use only the observed point extrema and are labelled accordingly.
    """
    symbol = instrument["symbol"]
    response = requests.get(
        TENCENT_MINUTE_URL,
        params={"code": symbol},
        headers=TENCENT_HEADERS,
        timeout=15,
    )
    response.raise_for_status()
    node = (response.json().get("data") or {}).get(symbol) or {}
    series = node.get("data") or {}
    day = str(series.get("date") or "")
    records = series.get("data") or []
    quote = (node.get("qt") or {}).get(symbol) or []
    if (
        len(day) != 8
        or not records
        or (len(quote) > 2 and quote[2] != instrument["code"])
    ):
        raise ValueError("腾讯分时未返回所请求的指数")

    points = []
    previous_volume = 0.0
    previous_amount = 0.0
    for raw in records:
        fields = str(raw).split()
        if len(fields) < 3 or len(fields[0]) != 4:
            continue
        try:
            price = float(fields[1])
            cumulative_volume = float(fields[2])
            cumulative_amount = float(fields[3]) if len(fields) > 3 else None
        except ValueError:
            continue
        if price <= 0 or cumulative_volume < previous_volume:
            continue
        volume = cumulative_volume - previous_volume
        amount = (
            cumulative_amount - previous_amount
            if cumulative_amount is not None and cumulative_amount >= previous_amount
            else None
        )
        previous_volume = cumulative_volume
        if cumulative_amount is not None:
            previous_amount = cumulative_amount
        points.append(
            {
                "clock": fields[0],
                "close": price,
                "volume": volume,
                "amount": amount,
            }
        )
    if not points:
        raise ValueError("腾讯分时未返回有效价格点")

    iso_day = f"{day[:4]}-{day[4:6]}-{day[6:]}"
    if period == "1":
        return pd.DataFrame(
            [
                {
                    "date": f"{iso_day} {point['clock'][:2]}:{point['clock'][2:]}:00",
                    "open": float("nan"),
                    "high": float("nan"),
                    "low": float("nan"),
                    "close": point["close"],
                    "volume": point["volume"],
                    "amount": point["amount"],
                }
                for point in points
            ]
        )

    width = int(period)
    grouped: dict[str, list[dict]] = {}
    for point in points:
        key = _tencent_point_bucket(iso_day, point["clock"], width)
        grouped.setdefault(key, []).append(point)
    return pd.DataFrame(
        [
            {
                "date": key,
                "open": values[0]["close"],
                "high": max(item["close"] for item in values),
                "low": min(item["close"] for item in values),
                "close": values[-1]["close"],
                "volume": sum(item["volume"] for item in values),
                "amount": (
                    sum(item["amount"] for item in values)
                    if all(item["amount"] is not None for item in values)
                    else None
                ),
            }
            for key, values in sorted(grouped.items())
        ]
    )


def fetch_tencent_minutes(
    instrument: dict, period: str, since: str | None = None
) -> tuple[pd.DataFrame, str | None]:
    symbol = instrument["symbol"]
    if not symbol.startswith(("sh", "sz", "bj")):
        raise ValueError("该指数暂不支持腾讯分钟行情")
    response = requests.get(
        TENCENT_KLINE_URL,
        params={"param": f"{symbol},m{period},,640"},
        headers=TENCENT_HEADERS,
        timeout=15,
    )
    response.raise_for_status()
    node = (response.json().get("data") or {}).get(symbol) or {}
    quote = (node.get("qt") or {}).get(symbol) or []
    records = node.get(f"m{period}") or []
    if len(quote) > 2 and quote[2] != instrument["code"]:
        raise ValueError("腾讯分钟行情品种不匹配")
    if records:
        frame = pd.DataFrame(
            [
                item[:6]
                for item in records
                if isinstance(item, list) and len(item) >= 6
            ],
            columns=["date", "open", "close", "high", "low", "volume"],
        )
        frame["amount"] = float("nan")
        frame["date"] = pd.to_datetime(
            frame["date"], format="%Y%m%d%H%M", errors="coerce"
        )
        coverage_note = None
    elif symbol.startswith("bj"):
        frame = fetch_tencent_time_sharing(instrument, period)
        coverage_note = (
            "腾讯仅提供北证指数当日分时价格点；1分钟开高低留空，"
            "更大分钟周期的开高低由已观测价格点聚合。"
        )
    else:
        raise ValueError("腾讯未返回该指数的分钟 K 线")
    if since:
        frame = frame.loc[
            pd.to_datetime(frame["date"], errors="coerce") >= pd.to_datetime(since)
        ].copy()
    return frame, coverage_note


def fetch(
    provider: str,
    period: str,
    symbol: str = "sh000001",
    since: str | None = None,
) -> dict:
    instrument = get_instrument(symbol)
    if not instrument["available"] or (period != "day" and not instrument["minutes"]):
        raise ValueError("该指数暂不支持所请求的行情频率")
    if provider == "yahoo" and instrument.get("yahoo_symbol"):
        from .yahoo import fetch_history, fetch_intraday
        if period == "day":
            return fetch_history(instrument, since=since)
        return fetch_intraday(instrument, period, since=since)
    if instrument.get("market") == "美国市场":
        raise ValueError("美国指数当前仅支持 Yahoo 行情")
    if symbol == "spcllhcp":
        if period != "day":
            raise ValueError("标普指数当前仅支持日线行情")
        if provider == "ftmarkets":
            from .ftmarkets import fetch_history

            return fetch_history(since=since)
        if provider == "yahoo":
            from .yahoo import fetch_snapshot

            return fetch_snapshot()
        raise ValueError("标普指数不支持所请求的数据源")
    if provider == "csindex":
        if period != "day":
            raise ValueError("中证官网当前仅用于日线行情")
        from .csindex import fetch_history

        history = fetch_history(instrument, since=since)
        if not instrument.get("minutes"):
            return history
        live_provider = "yahoo" if instrument.get("yahoo_symbol") else "tencent"
        try:
            intraday = fetch(live_provider, "1", symbol)
        except (ValueError, requests.RequestException):
            # A live-session supplement must never hide finalized official
            # history when the secondary minute provider is temporarily down.
            return history
        return merge_intraday_live_daily(history, intraday, instrument)
    coverage_note = None
    with contextlib.redirect_stdout(sys.stderr):
        if period != "day" and provider == "tencent":
            frame, coverage_note = fetch_tencent_minutes(instrument, period, since)
            volume_unit = "手"
        elif period != "day" and provider == "sina":
            frame = ak.stock_zh_a_minute(symbol=symbol, period=period, adjust="")
            frame = frame.rename(columns={"day": "date"})
            if "amount" not in frame:
                frame["amount"] = float("nan")
            volume_unit = "股"
        elif period != "day":
            frame = fetch_eastmoney_minutes(instrument, period, since)
            frame = frame.rename(
                columns={
                    "时间": "date",
                    "开盘": "open",
                    "最高": "high",
                    "最低": "low",
                    "收盘": "close",
                    "成交量": "volume",
                    "成交额": "amount",
                }
            )
            volume_unit = "手"
        elif provider == "eastmoney":
            start_date = since[:10].replace("-", "") if since else "20150101"
            frame = api("index_zh_daily_em", "stock_zh_index_daily_em")(
                symbol=symbol,
                start_date=start_date,
                end_date=datetime.now().strftime("%Y%m%d"),
            )
            volume_unit = "手"
        elif provider == "tencent":
            start_date = since[:10].replace("-", "") if since else "20150101"
            frame = api("index_zh_daily_tx", "stock_zh_index_daily_tx")(
                symbol=symbol,
                start_date=start_date,
                end_date=datetime.now().strftime("%Y%m%d"),
            )
            if "volume" not in frame:
                # AKShare 1.18 names Tencent volume in lots 'amount'. It is NOT turnover.
                frame = frame.rename(columns={"amount": "volume"})
                frame["amount"] = float("nan")
                volume_unit = "手"
            else:
                volume_unit = "股"
        else:
            raise ValueError("Unknown provider")
    if frame.empty:
        raise ValueError("数据源返回空行情")
    if volume_unit == "股":
        frame["volume"] = pd.to_numeric(frame.volume, errors="coerce") / 100
    dates = pd.to_datetime(frame.date)
    frame["time"] = (
        dates.dt.strftime("%Y-%m-%d")
        if period == "day"
        else dates.dt.strftime("%Y-%m-%d %H:%M:%S")
    )
    columns = ["time", "open", "high", "low", "close", "volume", "amount"]
    for col in columns[1:]:
        frame[col] = pd.to_numeric(frame[col], errors="coerce")
    frame = frame.dropna(subset=["close", "volume"])
    known_ohlc = frame[["open", "high", "low"]].notna().all(axis=1)
    valid_ohlc = (
        (frame.low > 0)
        & (frame.high >= frame[["open", "close"]].max(axis=1))
        & (frame.low <= frame[["open", "close"]].min(axis=1))
    )
    frame = frame[
        (frame.close > 0) & (frame.volume >= 0) & (~known_ohlc | valid_ohlc)
    ]
    frame = frame.sort_values("time").drop_duplicates("time", keep="last")
    if frame.empty:
        raise ValueError("数据源未返回有效 K 线")
    source = (
        {"eastmoney": "东方财富", "tencent": "腾讯财经"}[provider]
        if period != "day" and provider in {"eastmoney", "tencent"}
        else "AKShare · "
        + {"eastmoney": "东方财富", "tencent": "腾讯财经", "sina": "新浪财经"}[
            provider
        ]
    )
    result = {
        "rows": json.loads(frame[columns].to_json(orient="records")),
        "provider": provider,
        "source": source,
        "akshare_version": ak.__version__,
        "volume_unit": "手",
        "amount_unit": "元" if frame["amount"].notna().any() else None,
    }
    if coverage_note:
        result["coverage_note"] = coverage_note
    return (
        merge_tencent_live_daily(result, instrument)
        if period == "day" and provider == "tencent"
        else result
    )


if __name__ == "__main__":
    print(
        json.dumps(
            fetch(
                sys.argv[1],
                sys.argv[2],
                sys.argv[3] if len(sys.argv) > 3 else "sh000001",
                sys.argv[4] if len(sys.argv) > 4 else None,
            ),
            ensure_ascii=False,
            allow_nan=False,
        )
    )
