import json
import logging
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
from datetime import datetime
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
        if cached and (
            (not refresh and age < ttl) or path.stat().st_mtime >= requested_at
        ):
            return {**cached, "cache_status": "cached", "warning": None}
        providers = (
            ["eastmoney", "tencent"] if period == "day" else ["eastmoney", "sina"]
        )
        if symbol.startswith("csi"):
            providers = ["eastmoney"]
        if symbol == "spcllhcp" or instrument.get("yahoo_symbol"):
            providers = ["yahoo"]
        for provider in providers:
            try:
                result = subprocess.run(
                    [sys.executable, "-m", "backend.fetch", provider, period, symbol],
                    cwd=ROOT,
                    capture_output=True,
                    text=True,
                    timeout=25,
                    check=True,
                )
                data = {**json.loads(result.stdout), "fetched_at": now()}
                CACHE.mkdir(parents=True, exist_ok=True)
                temp = path.with_suffix(".tmp")
                temp.write_text(json.dumps(data, ensure_ascii=False))
                temp.replace(path)
                return {**data, "cache_status": "fresh", "warning": None}
            except (subprocess.SubprocessError, ValueError, OSError) as exc:
                log.warning(
                    "Market source %s (%s) unavailable: %s",
                    provider,
                    period,
                    type(exc).__name__,
                )
        if cached:
            return {
                **cached,
                "cache_status": "stale",
                "warning": "行情源暂时不可用，当前显示上次成功获取的缓存数据。",
            }
        raise RuntimeError("行情源暂时不可用，请稍后重试。首次加载需要连接行情服务。")
