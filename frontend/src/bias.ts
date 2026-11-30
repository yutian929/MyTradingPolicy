import type { Period } from "./types";

export const BIAS_PRESETS = [5, 10, 20, 30, 60, 120, 250];
export const BIAS_COLORS = ["#557aff", "#f3a734", "#e67db4", "#169b9b", "#9061c2", "#cb6945", "#708b36"];
export function periodLabel(value: number, period: Period): string {
  const unit = { day: "日", week: "周", month: "月", quarter: "季", year: "年" };
  return period in unit ? `${value}${unit[period as keyof typeof unit]}` : `${value}根（${period}分钟）`;
}

// Full-window SMA only: missing closes and zero averages produce whitespace.
export function calculateBias(closes: readonly number[], period: number): (number | null)[] {
  if (!Number.isSafeInteger(period) || period < 1) throw new RangeError("Invalid BIAS period");
  let sum = 0, missing = 0;
  return closes.map((close, index) => {
    if (Number.isFinite(close)) sum += close;
    else missing++;
    if (index >= period) {
      const previous = closes[index - period];
      if (Number.isFinite(previous)) sum -= previous;
      else missing--;
    }
    if (index + 1 < period || missing || sum === 0) return null;
    const value = (close / (sum / period) - 1) * 100;
    return Number.isFinite(value) ? value : null;
  });
}
