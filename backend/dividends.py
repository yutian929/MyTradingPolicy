"""Index yields with independent caches for each source and methodology.

CSI uses D/P2 (index calculation shares) in percentage points. Vendor history,
monthly disclosures and labelled dividend-point estimates are never spliced.
Downloads accumulate locally; these are not point-in-time backtest data.
"""

from datetime import datetime
from io import BytesIO
import json
import logging
import os
from pathlib import Path
import threading
import time
from zoneinfo import ZoneInfo

import pandas as pd
import requests
from xlrd.biffh import XLRDError

from .csindex import numeric
from .instruments import INSTRUMENTS, get_instrument
from .dividend_sources import additional_sources

CACHE = Path(os.environ.get("DIVIDEND_CACHE_DIR", Path(__file__).resolve().parents[1] / ".cache/dividends"))
LOCKS = {symbol: threading.Lock() for symbol in INSTRUMENTS}
FAILURES: dict[str, float] = {}
TTL = 6 * 3600
METHOD = "中证官方股息率2（计算用股本），单位：%"
NOTE = "官方文件仅提供近期数据；本地逐次累积。空白日期表示缺少数据，不代表股息率为零。"
log = logging.getLogger(__name__)


def supported(instrument: dict) -> bool:
    return "中证指数" in instrument["publisher"]


def source_url(code: str) -> str:
    return f"https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/indicator/{code}indicator.xls"


def parse_frame(frame: pd.DataFrame, code: str) -> list[dict]:
    def column(marker):
        matches = [key for key in frame.columns if marker in str(key)]
        if len(matches) != 1:
            raise ValueError(f"官方估值文件缺少唯一的 {marker} 列")
        return matches[0]

    date_col, code_col, yield_col = column("日期"), column("指数代码"), column("D/P2")
    rows = {}
    today = datetime.now(ZoneInfo("Asia/Shanghai")).date()
    for _, item in frame.iterrows():
        raw_code = str(item[code_col]).removesuffix(".0").strip().upper()
        if raw_code.isdigit():
            raw_code = raw_code.zfill(6)
        if raw_code != code.upper():
            continue
        try:
            day = datetime.strptime(str(item[date_col]).removesuffix(".0"), "%Y%m%d").date()
        except ValueError:
            continue
        if day > today:
            continue
        value = numeric(item[yield_col])
        # Preserve published gaps as null, and genuine zero yields as zero.
        rows[day.isoformat()] = {"time": day.isoformat(), "value": value if value is not None and value >= 0 else None}
    result = [rows[key] for key in sorted(rows)]
    if not any(row["value"] is not None for row in result):
        raise ValueError("官方估值文件未返回该指数的有效股息率")
    return result


def fetch_rows(instrument: dict) -> list[dict]:
    response = requests.get(
        source_url(instrument["code"]),
        headers={"User-Agent": "MyTradingPolicy/0.1", "Referer": "https://www.csindex.com.cn/"},
        timeout=(5, 15),
    )
    response.raise_for_status()
    return parse_frame(pd.read_excel(BytesIO(response.content)), instrument["code"])


def sources_for(instrument: dict) -> list[dict]:
    sources = additional_sources(instrument)
    if supported(instrument):
        sources.append({
            "provider": "csindex", "source": "中证指数官网", "source_code": instrument["code"],
            "source_url": source_url(instrument["code"]), "methodology": METHOD,
            "frequency": "daily", "note": NOTE, "fetch": fetch_rows,
        })
    return sources


def with_freshness(result: dict) -> dict:
    as_of = result.get("as_of")
    age = (datetime.now(ZoneInfo("Asia/Shanghai")).date() - datetime.fromisoformat(as_of).date()).days if as_of else 0
    return {**result, "delayed": age > (14 if result.get("frequency") == "daily" else 100)}


def load_dividends(symbol: str, refresh: bool = False, source: str = "auto") -> dict:
    instrument = get_instrument(symbol)
    sources = sources_for(instrument)
    options = [{"id": item["provider"], "label": item["source"]} for item in sources]
    selected = sources if source == "auto" else [item for item in sources if item["provider"] == source]
    if not selected:
        return {
            "symbol": symbol, "rows": [], "status": "unavailable", "source": None,
            "source_url": None, "methodology": None, "fetched_at": None, "as_of": None,
            "note": "该指数未接入所选数据源。", "options": options, "delayed": False,
        }
    for index, config in enumerate(selected):
        result = load_source(instrument, config, refresh)
        if result["rows"]:
            if index:
                result["note"] = "首选来源暂不可用，已切换至下列来源。" + result["note"]
            return {**with_freshness(result), "options": options}
    return {**with_freshness(result), "options": options}


def load_source(instrument: dict, config: dict, refresh: bool) -> dict:
    symbol = instrument["symbol"]
    provider = config["provider"]
    metadata = {key: value for key, value in config.items() if key != "fetch"}
    base = {
        "symbol": symbol, "rows": [], "source": None, "source_url": None,
        "methodology": None, "fetched_at": None, "as_of": None, **metadata,
    }
    # Keep old official cache compatible, but never merge different providers.
    path = CACHE / (f"{symbol}.json" if provider == "csindex" else f"{symbol}-{provider}.json")
    failure_key = f"{symbol}:{provider}"
    requested_at = time.time()
    with LOCKS[symbol]:
        cached = None
        mtime = 0
        try:
            candidate = json.loads(path.read_text())
            if candidate.get("symbol") == symbol and candidate.get("methodology") == config["methodology"] and candidate.get("rows"):
                cached = {**candidate, **metadata}
                mtime = path.stat().st_mtime
        except (OSError, ValueError, AttributeError):
            pass
        if cached and failure_key not in FAILURES and ((not refresh and time.time() - mtime < TTL) or mtime >= requested_at):
            return {**cached, "status": "available"}
        try:
            # Brief backoff also coalesces failed requests from concurrent clients.
            if time.time() - FAILURES.get(failure_key, 0) < 60:
                raise RuntimeError("retry backoff")
            update = config["fetch"](instrument)
            if not any(row["value"] is not None for row in update):
                raise ValueError("数据源没有有效股息率")
            merged = {row["time"]: row for row in (cached or {}).get("rows", [])}
            merged.update({row["time"]: row for row in update})
            rows = [merged[key] for key in sorted(merged)]
            result = {
                **base, "rows": rows, "status": "available",
                "as_of": next(row["time"] for row in reversed(rows) if row["value"] is not None),
                "fetched_at": datetime.now(ZoneInfo("Asia/Shanghai")).isoformat(timespec="seconds"),
            }
            try:
                CACHE.mkdir(parents=True, exist_ok=True)
                temp = path.with_suffix(".tmp")
                temp.write_text(json.dumps(result, ensure_ascii=False, allow_nan=False))
                temp.replace(path)
            except OSError:
                result["note"] += " 本次数据未能保存到本地历史缓存。"
            FAILURES.pop(failure_key, None)
            return result
        except (requests.RequestException, ValueError, OSError, RuntimeError, ImportError, XLRDError) as exc:
            FAILURES[failure_key] = time.time()
            log.warning("Dividend source unavailable (%s): %s", failure_key, type(exc).__name__)
            if cached:
                return {**cached, "status": "stale", "note": "股息率更新失败，显示上次成功获取的数据。" + config["note"]}
            return {**base, "status": "error", "note": "股息率数据暂时获取失败，请稍后刷新重试。"}
