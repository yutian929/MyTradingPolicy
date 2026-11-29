"""Price aggregation and conventional Chinese-market technical indicators."""

import json
import pandas as pd

PERIODS = {"day": None, "week": "W-FRI", "month": "M", "quarter": "Q", "year": "Y"}


def aggregate(frame: pd.DataFrame, period: str) -> pd.DataFrame:
    frame = frame.copy().sort_values("time").drop_duplicates("time", keep="last")
    if period not in PERIODS or period == "day":
        return frame.reset_index(drop=True)
    dates = pd.to_datetime(frame.time)
    # Use the actual last trading date, never a future calendar period-end.
    groups = dates.dt.to_period(PERIODS[period])
    return (
        frame.groupby(groups, sort=True)
        .agg(
            time=("time", "last"),
            open=("open", "first"),
            high=("high", "max"),
            low=("low", "min"),
            close=("close", "last"),
            volume=("volume", lambda x: x.sum(min_count=1)),
            amount=("amount", lambda x: x.sum(min_count=1)),
        )
        .reset_index(drop=True)
    )


def calculate(
    frame: pd.DataFrame,
    boll_period: int = 20,
    boll_std: float = 2,
    ema_periods: tuple[int, ...] = (5, 10, 20, 50, 200),
    macd_periods: tuple[int, int, int] = (12, 26, 9),
) -> list[dict]:
    frame = frame.copy()
    close = frame.close
    mid = close.rolling(boll_period, min_periods=boll_period).mean()
    std = close.rolling(boll_period, min_periods=boll_period).std(ddof=0)
    frame["boll_mid"] = mid
    frame["boll_upper"] = mid + boll_std * std
    frame["boll_lower"] = mid - boll_std * std
    for i, period in enumerate(ema_periods, 1):
        frame[f"ema{i}"] = close.ewm(span=period, adjust=False).mean()
    fast, slow, signal = macd_periods
    frame["dif"] = (
        close.ewm(span=fast, adjust=False).mean()
        - close.ewm(span=slow, adjust=False).mean()
    )
    frame["dea"] = frame.dif.ewm(span=signal, adjust=False).mean()
    frame["macd"] = 2 * (frame.dif - frame.dea)
    # pandas maps NaN to JSON null, including BOLL warm-up rows.
    return json.loads(frame.to_json(orient="records", double_precision=6))
