from pathlib import Path
from typing import Literal
import pandas as pd
from fastapi import FastAPI, HTTPException, Query
from fastapi.staticfiles import StaticFiles
from .indicators import aggregate, calculate
from .market import load_market
from .live import in_refresh_session, overlay_daily
from .instruments import ITEMS, get_instrument
from .dividends import load_dividends

app = FastAPI(title="指数研究台 API", version="0.1.0")
Period = Literal["day", "week", "month", "quarter", "year", "1", "5", "15", "30", "60"]


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/instruments")
def instruments():
    return {"items": ITEMS, "supported_types": ["index"]}


@app.get("/api/dividends/{symbol}")
def dividends(symbol: str, refresh: bool = False, source: Literal["auto", "csindex", "jiucaishuo", "ftse", "disclosure", "ft_derived", "fred_derived"] = "auto"):
    try:
        return load_dividends(symbol, refresh, source)
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc


@app.get("/api/market/{symbol}")
def market(
    symbol: str,
    period: Period = "day",
    refresh: bool = False,
    boll_period: int = Query(20, ge=2, le=250),
    boll_std: float = Query(2, ge=0.1, le=10),
    ema1: int = Query(5, ge=1, le=250),
    ema2: int = Query(10, ge=1, le=250),
    ema3: int = Query(20, ge=1, le=250),
    ema4: int = Query(50, ge=1, le=250),
    ema5: int = Query(200, ge=1, le=250),
    macd_fast: int = Query(12, ge=1, le=100),
    macd_slow: int = Query(26, ge=2, le=250),
    macd_signal: int = Query(9, ge=1, le=100),
):
    try:
        instrument = get_instrument(symbol)
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc
    if not instrument["available"]:
        raise HTTPException(503, instrument["unavailable_reason"])
    if instrument.get("history") is False and period != "day":
        raise HTTPException(422, "该指数当前仅提供最新行情，历史 K 线尚未接入。")
    if period.isdigit() and not instrument["minutes"]:
        raise HTTPException(422, "该指数当前仅支持日、周、月、季、年K线。")
    if macd_fast >= macd_slow:
        raise HTTPException(422, "MACD 快线周期必须小于慢线周期。")
    try:
        base_period = period if period.isdigit() else "day"
        data = load_market(base_period, refresh, symbol=symbol)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc
    if data.get("data_kind") == "snapshot":
        return {
            "instrument": instrument,
            "period": period,
            "bars": [],
            "quote": data["quote"],
            "meta": {k: v for k, v in data.items() if k not in ("rows", "quote")},
            "parameters": {"boll": [], "ema": [], "macd": []},
        }
    if not period.isdigit() and instrument.get("minutes") and in_refresh_session(instrument):
        try:
            minute_data = load_market("1", refresh, symbol=symbol)
            data = overlay_daily(data, minute_data, instrument)
        except RuntimeError:
            data = {**data, "live_daily_note": "分时更新暂不可用，指标基于最近成功获取的K线。"}
    raw = pd.DataFrame(data["rows"])
    if period == "1":
        # A time-sharing chart represents the latest trading session only.
        trading_dates = raw["time"].astype(str).str.slice(0, 10)
        raw = raw.loc[trading_dates == trading_dates.iloc[-1]].copy()
    for column in ["open", "high", "low", "close", "volume", "amount"]:
        raw[column] = pd.to_numeric(raw[column], errors="coerce")
    bars = aggregate(raw, period)
    if data.get("live_daily_provisional") and any(data["rows"][-1].get(key) is None for key in ("open", "high", "low")):
        bars.loc[bars.index[-1], ["open", "high", "low"]] = float("nan")
    rows = calculate(
        bars,
        boll_period,
        boll_std,
        (ema1, ema2, ema3, ema4, ema5),
        (macd_fast, macd_slow, macd_signal),
    )
    last = data["rows"][-1]
    previous = data["rows"][-2]["close"] if len(data["rows"]) > 1 else None
    # Quote follows the raw source frequency; the UI retains the daily response for its header.
    return {
        "instrument": instrument,
        "period": period,
        "bars": rows,
        "quote": {
            **last,
            "previous_close": previous,
            "change": last["close"] - previous if previous else None,
            "change_pct": (last["close"] / previous - 1) * 100 if previous else None,
        },
        "meta": {k: v for k, v in data.items() if k != "rows"},
        "parameters": {
            "boll": [boll_period, boll_std],
            "ema": [ema1, ema2, ema3, ema4, ema5],
            "macd": [macd_fast, macd_slow, macd_signal],
        },
    }


DIST = Path(__file__).resolve().parents[1] / "dist"
if DIST.is_dir():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="frontend")
