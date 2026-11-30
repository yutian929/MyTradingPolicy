import type { UnderwaterMacdParameters } from "./types";

type StrategyBar = {
  time: string;
  volume: number | null;
  dif: number;
  dea: number;
  macd: number;
};

function percentileRank(values: number[], current: number) {
  if (values.length === 0) return 0;
  return values.filter((value) => value <= current).length / values.length * 100;
}

function oneYearBefore(timestamp: number) {
  const date = new Date(timestamp);
  date.setUTCFullYear(date.getUTCFullYear() - 1);
  return date.getTime();
}

export function calculateUnderwaterMacdStrategy(
  bars: StrategyBar[],
  parameters: UnderwaterMacdParameters,
): boolean[] {
  const { volumePercentile, lightGreenDays, difPercentile } = parameters;
  if (
    !Number.isSafeInteger(volumePercentile) || volumePercentile < 1 || volumePercentile > 100 ||
    !Number.isSafeInteger(lightGreenDays) || lightGreenDays < 1 || lightGreenDays > 30 ||
    !Number.isSafeInteger(difPercentile) || difPercentile < 1 || difPercentile > 100
  ) {
    throw new Error("Strategy parameters are outside the supported range.");
  }

  const timestamps = bars.map((bar) => Date.parse(bar.time.slice(0, 10) + "T00:00:00Z"));
  const hasVolumeData = bars.some(
    (bar) => bar.volume != null && Number.isFinite(bar.volume),
  );
  let windowStart = 0;
  return bars.map((bar, index) => {
    const cutoff = oneYearBefore(timestamps[index]);
    while (windowStart < index && timestamps[windowStart] < cutoff) windowStart += 1;

    // Do not evaluate until a complete calendar year of history is available.
    if (index === 0 || timestamps[0] > cutoff || (hasVolumeData && bar.volume == null)) return false;

    const window = bars.slice(windowStart, index + 1);
    const volumes = window
      .map((item) => item.volume == null ? null : Math.abs(item.volume))
      .filter((value): value is number => value != null && Number.isFinite(value));
    const volumeQualified = !hasVolumeData || (
      bar.volume != null && percentileRank(volumes, Math.abs(bar.volume)) >= volumePercentile
    );

    const linesUnderwater = bar.dif < 0 && bar.dea < 0;
    const fastBelowSlow = bar.dif < bar.dea;

    const deepGreenIndex = index - lightGreenDays;
    let sellerMomentumWeakening = deepGreenIndex > 0;
    if (sellerMomentumWeakening) {
      const deepGreen = bars[deepGreenIndex];
      sellerMomentumWeakening =
        deepGreen.macd < 0 && deepGreen.macd <= bars[deepGreenIndex - 1].macd;
      for (let cursor = deepGreenIndex + 1; sellerMomentumWeakening && cursor <= index; cursor += 1) {
        sellerMomentumWeakening =
          bars[cursor].macd < 0 && bars[cursor].macd > bars[cursor - 1].macd;
      }
    }

    const underwaterDifValues = window
      .map((item) => item.dif)
      .filter((value) => Number.isFinite(value) && value < 0);
    const fastLineLowEnough = percentileRank(underwaterDifValues, bar.dif) <= difPercentile;

    return volumeQualified && linesUnderwater && fastBelowSlow && sellerMomentumWeakening && fastLineLowEnough;
  });
}

export const strategySignalLabel = (signal: boolean) => signal ? "值得买入" : "等待";
