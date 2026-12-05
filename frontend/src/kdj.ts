import type { Bar } from "./types";

export const KDJ_LINES = [
  { key: "k", color: "#557aff" },
  { key: "d", color: "#ffab00" },
  { key: "j", color: "#ff68c2" },
] as const;
export type KdjPoint = { k: number; d: number; j: number };

// Expanding windows at the start; Chinese SMA(X, M, 1), seeded with K=D=50.
// Missing OHLC breaks the calculation; a flat range uses neutral RSV=50.
export function calculateKdj(
  bars: readonly Pick<Bar, "high" | "low" | "close">[],
  parameters: readonly number[] = [9, 3, 3],
): (KdjPoint | null)[] {
  if (parameters.length !== 3 || parameters.some((v) => !Number.isInteger(v) || v < 1 || v > 250)) {
    throw new RangeError("Invalid KDJ parameters");
  }
  const [period, kPeriod, dPeriod] = parameters;
  let k = 50, d = 50;
  const window: { high: number; low: number }[] = [];
  return bars.map((bar) => {
    if (bar.high == null || bar.low == null || !Number.isFinite(bar.high) ||
        !Number.isFinite(bar.low) || !Number.isFinite(bar.close) || bar.high < bar.low) {
      window.length = 0;
      k = d = 50;
      return null;
    }
    window.push({ high: bar.high, low: bar.low });
    if (window.length > period) window.shift();
    const high = Math.max(...window.map((v) => v.high));
    const low = Math.min(...window.map((v) => v.low));
    const rsv = high === low ? 50 : (bar.close - low) / (high - low) * 100;
    k += (rsv - k) / kPeriod;
    d += (k - d) / dPeriod;
    return { k, d, j: 3 * k - 2 * d };
  });
}
