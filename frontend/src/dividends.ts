import type { DividendPoint, Period } from "./types";

function bucket(day: string, period: Period): string {
  if (period === "year") return day.slice(0, 4);
  if (period === "quarter") return `${day.slice(0, 4)}-${Math.floor((Number(day.slice(5, 7)) - 1) / 3)}`;
  if (period === "month") return day.slice(0, 7);
  if (period === "week") {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    return date.toISOString().slice(0, 10);
  }
  return day;
}

// Take the last observed value in the SAME period, never a future observation
// or a carried value from another period. Preserve its actual date for the UI.
export function alignDividends(bars: { time: string }[], points: DividendPoint[], period: Period, frequency = "daily"): (DividendPoint | null)[] {
  if (/^\d/.test(period)) return bars.map(() => null);
  const sorted = [...points].sort((a, b) => a.time.localeCompare(b.time));
  let cursor = 0;
  let latest: DividendPoint | null = null;
  return bars.map((bar, index) => {
    while (cursor < sorted.length && sorted[cursor].time <= bar.time) latest = sorted[cursor++];
    const inPeriod = latest && (frequency === "daily"
      ? bucket(latest.time, period) === bucket(bar.time, period)
      // A non-trading-day snapshot appears on the first following candle only.
      : latest.time > (bars[index - 1]?.time ?? bar.time.slice(0, 4) + "-01-01"));
    return latest && latest.value != null && Number.isFinite(latest.value) && latest.value >= 0 && inPeriod
      ? latest : null;
  });
}
