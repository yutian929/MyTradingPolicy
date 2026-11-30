"""Isolated AKShare worker: parent bounds provider execution with a timeout."""

import contextlib
from datetime import datetime
import json
import sys
import pandas as pd
import akshare as ak
from .instruments import get_instrument


def api(current: str, legacy: str):
    return getattr(ak, current, None) or getattr(ak, legacy)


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
        if provider != "yahoo" or period != "day":
            raise ValueError("标普指数当前仅支持最新行情")
        from .yahoo import fetch_snapshot

        return fetch_snapshot()
    with contextlib.redirect_stdout(sys.stderr):
        if period != "day" and provider == "sina":
            frame = ak.stock_zh_a_minute(symbol=symbol, period=period, adjust="")
            frame = frame.rename(columns={"day": "date"})
            if "amount" not in frame:
                frame["amount"] = float("nan")
            volume_unit = "股"
        elif period != "day":
            parameters = {"symbol": instrument["code"], "period": period}
            if since:
                parameters.update(
                    start_date=since,
                    end_date=datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                )
            frame = api("index_zh_hist_min_em", "index_zh_a_hist_min_em")(**parameters)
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
    return {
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
