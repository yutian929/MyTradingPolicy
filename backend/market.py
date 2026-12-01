import json
import logging
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from .instruments import INSTRUMENTS, get_instrument

ROOT = Path(__file__).resolve().parents[1]
CACHE = Path(os.environ.get("MARKET_CACHE_DIR", ROOT / ".cache" / "market"))
LOCKS = {
    (s, p): threading.Lock()
    for s in INSTRUMENTS
    for p in ["day", "1", "5", "15", "30", "60"]
}
log = logging.getLogger(__name__)


def now():
    return datetime.now(ZoneInfo("Asia/Shanghai")).isoformat(timespec="seconds")


def incremental_start(cached: dict | None, period: str) -> str | None:
    """Return a safe overlap window so providers can correct their latest bars."""
    if not cached or not cached.get("rows"):
        return None
    try:
        latest = datetime.fromisoformat(str(cached["rows"][-1]["time"]))
    except (KeyError, TypeError, ValueError):
        return None
    overlap = timedelta(days=10)
    start = latest - overlap
    return (
        start.strftime("%Y-%m-%d")
        if period == "day"
        else start.strftime("%Y-%m-%d %H:%M:%S")
    )


def merge_rows(cached: dict | None, update: dict, period: str) -> dict:
    if not cached or not cached.get("rows") or not update.get("rows"):
        return update
    rows = {str(row["time"]): row for row in cached["rows"]}
    rows.update({str(row["time"]): row for row in update["rows"]})
    merged = [rows[key] for key in sorted(rows)]
    if period == "1":
        # One-minute time sharing only retains the latest trading session.
        latest_day = str(merged[-1]["time"])[:10]
        merged = [row for row in merged if str(row["time"]).startswith(latest_day)]
    return {**update, "rows": merged, "update_mode": "incremental"}


def validate_intraday_freshness(update: dict, instrument: dict, period: str) -> None:
    """Reject syntactically valid but abandoned intraday series."""
    if period == "day" or not update.get("rows"):
        return
    try:
        latest = datetime.fromisoformat(str(update["rows"][-1]["time"]))
    except (KeyError, TypeError, ValueError):
        raise ValueError("分钟行情缺少有效时间") from None
    timezone = ZoneInfo(instrument.get("timezone", "Asia/Shanghai"))
    if (datetime.now(timezone).date() - latest.date()).days > 14:
        raise ValueError("分钟行情已过期")


def load_market(period: str, refresh: bool = False, symbol: str = "sh000001") -> dict:
    instrument = get_instrument(symbol)
    if not instrument["available"]:
        raise RuntimeError(instrument["unavailable_reason"])
    path = CACHE / f"{symbol}-{period}.json"
    requested_at = time.time()
    with LOCKS[(symbol, period)]:
        cached = None
        try:
            cached = json.loads(path.read_text())
        except (OSError, ValueError):
            pass
        age = time.time() - path.stat().st_mtime if cached else float("inf")
        ttl = 300 if period == "day" else 15 if period == "1" else 60
        # Concurrent refreshes share the first completed request.
        needs_history_backfill = bool(
            cached
            and period == "day"
            and instrument.get("market") == "美国市场"
            and instrument.get("yahoo_symbol")
            and cached.get("history_window") != "11y-warmup"
        )
        if cached and not needs_history_backfill and (
            (not refresh and age < ttl) or path.stat().st_mtime >= requested_at
        ):
            return {**cached, "cache_status": "cached", "warning": None}
        if period == "day":
            providers = ["tencent", "eastmoney", "csindex"]
            if symbol.startswith(("csi", "bj")):
                providers = ["csindex", "eastmoney"]
            if symbol == "spcllhcp":
                providers = ["ftmarkets", "yahoo"]
            elif instrument.get("market") == "美国市场":
                providers = ["yahoo"]
        elif instrument.get("market") == "美国市场":
            providers = ["yahoo"]
        elif symbol.startswith(("sh", "sz", "bj")):
            providers = ["tencent", "eastmoney", "sina"]
        elif instrument.get("yahoo_symbol"):
            providers = ["yahoo", "eastmoney"]
        else:
            providers = ["eastmoney"]
        since = None if needs_history_backfill else incremental_start(cached, period)
        # If an upstream rejects a range or a cache cannot be merged, rebuild once.
        for request_since in ([since, None] if since else [None]):
            for provider in providers:
                try:
                    command = [
                        sys.executable,
                        "-m",
                        "backend.fetch",
                        provider,
                        period,
                        symbol,
                    ]
                    if request_since:
                        command.append(request_since)
                    result = subprocess.run(
                        command,
                        cwd=ROOT,
                        capture_output=True,
                        text=True,
                        timeout=45 if provider == "csindex" else 25,
                        check=True,
                    )
                    update = json.loads(result.stdout)
                    validate_intraday_freshness(update, instrument, period)
                    # Never replace a usable historical series with a
                    # snapshot-only fallback during a transient outage.
                    if cached and cached.get("rows") and not update.get("rows"):
                        raise ValueError("snapshot fallback cannot replace history")
                    refreshed = (
                        merge_rows(cached, update, period)
                        if request_since
                        else update
                    )
                    data = {**refreshed, "fetched_at": now()}
                    CACHE.mkdir(parents=True, exist_ok=True)
                    temp = path.with_suffix(".tmp")
                    temp.write_text(json.dumps(data, ensure_ascii=False))
                    temp.replace(path)
                    return {**data, "cache_status": "fresh", "warning": None}
                except (
                    subprocess.SubprocessError,
                    KeyError,
                    TypeError,
                    ValueError,
                    OSError,
                ) as exc:
                    log.warning(
                        "Market source %s (%s, %s) unavailable: %s",
                        provider,
                        period,
                        "incremental" if request_since else "full",
                        type(exc).__name__,
                    )
        if cached:
            return {
                **cached,
                "cache_status": "stale",
                "warning": "行情源暂时不可用，当前显示上次成功获取的缓存数据。",
            }
        raise RuntimeError("行情源暂时不可用，请稍后重试。首次加载需要连接行情服务。")
