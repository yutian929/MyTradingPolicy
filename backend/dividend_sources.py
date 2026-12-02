"""Additional public index-yield sources; every series keeps its own methodology."""
from datetime import date, datetime
from io import BytesIO
import re
from zoneinfo import ZoneInfo

import requests

from .csindex import numeric
from .dividend_catalog import JIU_CODES
from .dividend_derived import derived_sources

JIU_URL = "https://ai2.jiucaishuo.com/api/index-valuation/history"
FTSE_URL = "https://research.ftserussell.com/Analytics/FactSheets/Home/DownloadSingleIssue?isManual=True&issueName=US2000USD"
DISCLOSURE_URL = "https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-08-31/515450_20260831_QI18.pdf#page=10"


def parse_jiu(payload: dict, code: str) -> list[dict]:
    if payload.get("code", "").upper() != code.upper() or payload.get("metric") != "xilv":
        raise ValueError("估值接口返回的指数或指标不匹配")
    today = datetime.now(ZoneInfo("Asia/Shanghai")).date()
    rows = {}
    for item in payload.get("series") or []:
        try:
            day = date.fromisoformat(str(item.get("date")))
        except ValueError:
            continue
        if day > today or day.year < 1990:
            continue
        value = numeric(item.get("value"))
        rows[day.isoformat()] = {"time": day.isoformat(), "value": value if value is not None and value >= 0 else None}
    result = [rows[key] for key in sorted(rows)]
    if not any(row["value"] is not None for row in result):
        raise ValueError("该指数未返回有效历史股息率")
    return result


def fetch_jiu(instrument: dict) -> list[dict]:
    code = JIU_CODES[instrument["symbol"]]
    response = requests.get(JIU_URL, params={"code": code, "metric": "xilv", "years2": 10}, timeout=(5, 15))
    response.raise_for_status()
    return parse_jiu(response.json(), code)


def parse_ftse(text: str) -> list[dict]:
    # First column MUST be the Russell 2000, not its Russell 3000 comparator.
    section = re.search(r"Index characteristics\s*\(As of (\d{1,2}/\d{1,2}/\d{4})\)(.*?)Market capitalization", text, re.S)
    if not section or not re.search(r"Russell 2000[^\n]*Russell 3000", section[2]):
        raise ValueError("富时罗素事实表结构或指数身份改变")
    match = re.search(r"Dividend Yield\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)", section[2])
    if not match:
        raise ValueError("事实表缺少股息率")
    day = datetime.strptime(section[1], "%m/%d/%Y").date()
    if day > datetime.now(ZoneInfo("America/New_York")).date():
        raise ValueError("事实表日期在未来")
    return [{"time": day.isoformat(), "value": float(match[1])}]


def fetch_ftse(_: dict) -> list[dict]:
    from pypdf import PdfReader
    response = requests.get(FTSE_URL, timeout=(5, 15))
    response.raise_for_status()
    if not response.content.startswith(b"%PDF"):
        raise ValueError("富时罗素未返回PDF")
    try:
        text = PdfReader(BytesIO(response.content)).pages[0].extract_text(extraction_mode="layout")
    except Exception as exc:
        raise ValueError("富时罗素PDF无法解析") from exc
    return parse_ftse(text)


def disclosure_rows(_: dict) -> list[dict]:
    # Human-verified primary disclosure, p.9 (PDF p.10), published 2026-08-31.
    # The source says “约5%”: retain approximate precision, never label it exact.
    return [{"time": "2026-06-30", "value": 5.0, "approximate": True, "published_at": "2026-08-31"}]


def additional_sources(instrument: dict) -> list[dict]:
    symbol = instrument["symbol"]
    sources = derived_sources(instrument)
    if symbol in JIU_CODES:
        sources.append({
            "provider": "jiucaishuo", "source": "韭圈 · 历史股息率", "source_code": JIU_CODES[symbol],
            "source_url": f"https://www.jiucaishuo.com/index/{JIU_CODES[symbol]}",
            "methodology": "第三方发布口径（xilv），单位：%；上游未明确静态/TTM算法",
            "frequency": "daily", "fetch": fetch_jiu,
            "note": "最多提供近10年历史，可能含指数发布前回溯数据。与官方口径可能不同，不跨来源拼接；不保证满足回测的当时可知条件。",
        })
    if symbol == "usrut":
        sources.append({
            "provider": "ftse", "source": "FTSE Russell · 官方月度快照", "source_code": "US2000USD",
            "source_url": FTSE_URL, "methodology": "官方事实表 Dividend Yield，单位：%",
            "frequency": "monthly", "fetch": fetch_ftse,
            "note": "月度披露快照，逐次累积；仅绘制披露点，不插值为每日股息率。非交易日数据映射至其后的首根K线。",
        })
    if symbol == "spcllhcp":
        sources.append({
            "provider": "disclosure", "source": "南方基金 · 指数股息率历史披露", "source_code": "SPCLLHCP",
            "source_url": DISCLOSURE_URL,
            "methodology": "管理人披露的指数近12个月股息率约值，非ETF分红率",
            "frequency": "disclosure", "fetch": disclosure_rows,
            "note": "仅收录2026年中期报告约值：截至2026-06-30约5%（2026-08-31发布）。不是当前股息率，尚无连续序列；仅作历史参考。",
        })
    return sources
