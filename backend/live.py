"""Overlay observed current-session minutes without modifying historical caches."""
from datetime import datetime, time
from math import isfinite
from zoneinfo import ZoneInfo


def session_now(instrument: dict) -> datetime:
    return datetime.now(ZoneInfo(instrument.get("timezone") or "Asia/Shanghai"))


def in_refresh_session(instrument: dict) -> bool:
    current = session_now(instrument)
    if current.weekday() >= 5:
        return False
    # Include lunch and a small closing grace period to collect the final bar.
    end = time(16, 5) if instrument.get("market") == "美国市场" else time(15, 5)
    return time(9, 30) <= current.time().replace(tzinfo=None) <= end


def finite(value):
    return isinstance(value, (int, float)) and isfinite(value)


def overlay_daily(history: dict, minutes: dict, instrument: dict, today: str | None = None) -> dict:
    """Use only today's complete-from-open minute stream; never add totals twice.

    Missing minute OHLC cannot establish daily extrema. A price-only stream can
    update the close, but its daily OHLC remains unknown (and KDJ stays blank).
    """
    today = today or session_now(instrument).date().isoformat()
    original = history.get("rows") or []
    if not original or minutes.get("cache_status") == "stale" or history.get("data_kind") == "close_only":
        return history
    unique = {str(row.get("time", "")): row for row in minutes.get("rows", [])}
    rows = [unique[key] for key in sorted(unique) if key[:10] == today]
    if not rows or str(original[-1]["time"])[:10] > today:
        return history
    # Providers label the first minute at either its opening or closing time.
    if rows[0]["time"][11:16] not in ("09:30", "09:31"):
        return history
    if any(not finite(row.get("close")) or row["close"] <= 0 for row in rows):
        return history
    latest = str(rows[-1]["time"])
    previous_stamp = str(history.get("live_daily_time", ""))
    if len(previous_stamp) == 14 and previous_stamp.isdigit():
        previous_stamp = datetime.strptime(previous_stamp, "%Y%m%d%H%M%S").strftime("%Y-%m-%d %H:%M:%S")
    if previous_stamp and previous_stamp >= latest:
        return history
    existing = original[-1] if str(original[-1]["time"])[:10] == today else None
    # Don't overwrite an un-timestamped daily snapshot with older minute data.
    if existing and not previous_stamp:
        try:
            fetched = datetime.fromisoformat(history["fetched_at"]).astimezone(ZoneInfo(instrument.get("timezone") or "Asia/Shanghai"))
            if fetched.strftime("%Y-%m-%d %H:%M:%S") >= latest:
                return history
        except (KeyError, ValueError):
            pass
    known = all(all(finite(row.get(key)) and row[key] > 0 for key in ("open", "high", "low"))
                and row["high"] >= max(row["open"], row["close"])
                and row["low"] <= min(row["open"], row["close"]) for row in rows)
    def total(key, unit):
        source_unit, target_unit = minutes.get(unit), history.get(unit)
        factor = 1
        if source_unit != target_unit:
            if unit == "volume_unit" and {source_unit, target_unit} == {"股", "手"}:
                factor = 100 if source_unit == "手" else 0.01
            else:
                return None
        values = [row.get(key) for row in rows]
        return sum(values) * factor if all(finite(v) and v >= 0 for v in values) else None
    live = {
        "time": today,
        "open": rows[0]["open"] if known else None,
        "high": max(row["high"] for row in rows) if known else None,
        "low": min(row["low"] for row in rows) if known else None,
        "close": rows[-1]["close"],
        "volume": total("volume", "volume_unit"),
        "amount": total("amount", "amount_unit"),
    }
    if known and existing:
        for key, choose in (("high", max), ("low", min)):
            if finite(existing.get(key)):
                live[key] = choose(live[key], existing[key])
        if finite(existing.get("open")):
            live["open"] = existing["open"]
    return {
        **history, "rows": [*(original[:-1] if existing else original), live],
        "live_daily_provisional": True, "live_daily_time": latest,
        "live_daily_source": minutes.get("source"),
        "live_daily_provider": minutes.get("provider"),
        "live_daily_note": None if known else "分时仅含价格点，日K开高低及KDJ暂缺。",
    }
