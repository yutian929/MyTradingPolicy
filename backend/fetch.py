"""Isolated AKShare worker: parent bounds provider execution with a timeout."""

import contextlib
from datetime import datetime
import json
import math
import sys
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


def fetch(
    provider: str,
    period: str,
    symbol: str = "sh000001",
    since: str | None = None,
) -> dict:
    instrument = get_instrument(symbol)
    if not instrument["available"] or (period != "day" and not instrument["minutes"]):
        raise ValueError("该指数暂不支持所请求的行情频率")
    if instrument.get("yahoo_symbol"):
        if provider != "yahoo":
            raise ValueError("该指数当前仅支持 Yahoo 行情")
        from .yahoo import fetch_history, fetch_intraday
        if period == "day":
            return fetch_history(instrument, since=since)
        return fetch_intraday(instrument, period, since=since)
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

        return fetch_history(instrument, since=since)
    with contextlib.redirect_stdout(sys.stderr):
        if period != "day" and provider == "sina":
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
    frame = frame.dropna(subset=["open", "high", "low", "close", "volume"])
    frame = frame[
        (frame.low > 0)
        & (frame.volume >= 0)
        & (frame.high >= frame[["open", "close"]].max(axis=1))
        & (frame.low <= frame[["open", "close"]].min(axis=1))
    ]
    frame = frame.sort_values("time").drop_duplicates("time", keep="last")
    if frame.empty:
        raise ValueError("数据源未返回有效 K 线")
    result = {
        "rows": json.loads(frame[columns].to_json(orient="records")),
        "provider": provider,
        "source": "AKShare · "
        + {"eastmoney": "东方财富", "tencent": "腾讯财经", "sina": "新浪财经"}[
            provider
        ],
        "akshare_version": ak.__version__,
        "volume_unit": "手",
        "amount_unit": "元",
    }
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
