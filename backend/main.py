from pathlib import Path
from typing import Literal
import pandas as pd
from fastapi import FastAPI, HTTPException, Query
from fastapi.staticfiles import StaticFiles
from .indicators import aggregate, calculate
from .market import load_market

app = FastAPI(title="指数研究台 API", version="0.1.0")
Period = Literal["day", "week", "month", "quarter", "year", "5", "15", "30", "60"]


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/instruments")
def instruments():
    return {"items": [{"symbol": "sh000001", "name": "上证指数", "type": "index", "exchange": "SSE"}],
            "supported_types": ["index", "etf"]}


@app.get("/api/market/{symbol}")
def market(symbol: str, period: Period = "day", refresh: bool = False,
           boll_period: int = Query(20, ge=2, le=250), boll_std: float = Query(2, ge=0.1, le=10),
           ema1: int = Query(5, ge=1, le=250), ema2: int = Query(10, ge=1, le=250), ema3: int = Query(20, ge=1, le=250),
           macd_fast: int = Query(12, ge=1, le=100), macd_slow: int = Query(26, ge=2, le=250), macd_signal: int = Query(9, ge=1, le=100)):
    if symbol != "sh000001":
        raise HTTPException(404, "当前版本仅开放上证指数（sh000001）。")
    if macd_fast >= macd_slow:
        raise HTTPException(422, "MACD 快线周期必须小于慢线周期。")
    try:
        base_period = period if period.isdigit() else "day"
        data = load_market(base_period, refresh)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc
    raw = pd.DataFrame(data["rows"])
    raw["amount"] = pd.to_numeric(raw["amount"], errors="coerce")
    bars = aggregate(raw, period)
    rows = calculate(bars, boll_period, boll_std, (ema1, ema2, ema3), (macd_fast, macd_slow, macd_signal))
    last = data["rows"][-1]
    previous = data["rows"][-2]["close"] if len(data["rows"]) > 1 else None
    # Quote follows the raw source frequency; the UI retains the daily response for its header.
    return {"instrument": {"symbol": symbol, "name": "上证指数", "type": "index", "exchange": "上海证券交易所"},
            "period": period, "bars": rows, "quote": {**last, "previous_close": previous,
            "change": last["close"] - previous if previous else None,
            "change_pct": (last["close"] / previous - 1) * 100 if previous else None},
            "meta": {k: v for k, v in data.items() if k != "rows"},
            "parameters": {"boll": [boll_period, boll_std], "ema": [ema1, ema2, ema3], "macd": [macd_fast, macd_slow, macd_signal]}}


DIST = Path(__file__).resolve().parents[1] / "dist"
if DIST.is_dir():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="frontend")
