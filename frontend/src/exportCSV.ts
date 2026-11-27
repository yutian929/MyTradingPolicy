import type { Instrument } from "./instruments";
import type { Market, Period } from "./types";

export function exportMarketCSV(
  activeData: Market,
  selected: Instrument,
  period: Period,
) {
  const keys = [
    "time",
    "open",
    "high",
    "low",
    "close",
    "volume",
    "amount",
    "boll_mid",
    "boll_upper",
    "boll_lower",
    "ema1",
    "ema2",
    "ema3",
    "ema4",
    "ema5",
    "dif",
    "dea",
    "macd",
  ] as const;
  const csv =
    "\uFEFF" +
    keys.join(",") +
    "\n" +
    activeData.bars
      .map((b) => keys.map((k) => b[k] ?? "").join(","))
      .join("\n");
  const url = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${selected.name}-${selected.code}-${period}-${activeData.bars.at(-1)?.time.slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
