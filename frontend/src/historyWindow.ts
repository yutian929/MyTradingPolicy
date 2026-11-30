/** Inclusive calendar-year window, anchored to the latest available bar. */
export function historyStart(bars: readonly { time: string }[], years: number): number {
  const last = bars.at(-1);
  if (!last) return 0;
  const cutoff = new Date(`${last.time.slice(0, 10)}T00:00:00Z`);
  const month = cutoff.getUTCMonth();
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - years);
  // Clamp leap day to the last day of February in a non-leap target year.
  if (cutoff.getUTCMonth() !== month) cutoff.setUTCDate(0);
  const day = cutoff.toISOString().slice(0, 10);
  return Math.max(0, bars.findIndex((bar) => bar.time.slice(0, 10) >= day));
}
