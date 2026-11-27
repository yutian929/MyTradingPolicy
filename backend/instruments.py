"""The shared, index-only China market catalog is also consumed by the UI."""

import json
from pathlib import Path

ITEMS = json.loads(
    (Path(__file__).resolve().parents[1] / "shared/instruments.json").read_text()
)
INSTRUMENTS = {item["symbol"]: item for item in ITEMS}


def get_instrument(symbol: str) -> dict:
    try:
        return INSTRUMENTS[symbol]
    except KeyError:
        raise ValueError("未收录该指数，请从中国市场指数列表中选择。") from None
