import type { UnderwaterMacdParameters } from "./types";
import { historyStart } from "./historyWindow.ts";

type StrategyBar = {
  time: string;
  close: number;
  volume: number | null;
  dif: number;
  dea: number;
  macd: number;
};

export type StrategySignal = -2 | -1 | 0 | 1;
export type StrategyReturnSummary = {
  years: 1 | 5 | 10;
  completedRounds: number;
  profitableRounds: number;
  averageRoundReturn: number | null;
  winRate: number | null;
  status: "ready" | "no-completed-rounds" | "insufficient-history";
};

type ReturnBar = {
  time: string;
  close: number;
};

export const STRATEGY_RETURN_WINDOWS = [1, 5, 10] as const;
export const SHARES_PER_BUY_SIGNAL = 100;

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
): StrategySignal[] {
  const {
    volumePercentile,
    lightGreenDays,
    difPercentileEnabled,
    difPercentile,
    stopLossPercent,
  } = parameters;
  if (
    !Number.isSafeInteger(volumePercentile) || volumePercentile < 1 || volumePercentile > 100 ||
    !Number.isSafeInteger(lightGreenDays) || lightGreenDays < 1 || lightGreenDays > 30 ||
    typeof difPercentileEnabled !== "boolean" ||
    !Number.isSafeInteger(difPercentile) || difPercentile < 1 || difPercentile > 100 ||
    !Number.isSafeInteger(stopLossPercent) || stopLossPercent < 1 || stopLossPercent > 100
  ) {
    throw new Error("Strategy parameters are outside the supported range.");
  }

  const timestamps = bars.map((bar) => Date.parse(bar.time.slice(0, 10) + "T00:00:00Z"));
  const hasVolumeData = bars.some(
    (bar) => bar.volume != null && Number.isFinite(bar.volume),
  );
  const sellSignals = calculateMacdSellSignals(bars);
  let windowStart = 0;
  const baseSignals: Exclude<StrategySignal, -2>[] = bars.map((bar, index) => {
    if (sellSignals[index]) return -1;

    const cutoff = oneYearBefore(timestamps[index]);
    while (windowStart < index && timestamps[windowStart] < cutoff) windowStart += 1;

    // Do not evaluate until a complete calendar year of history is available.
    if (index === 0 || timestamps[0] > cutoff || (hasVolumeData && bar.volume == null)) return 0;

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
    const difPercentileQualified = !difPercentileEnabled ||
      percentileRank(underwaterDifValues, bar.dif) <= difPercentile;

    return volumeQualified && linesUnderwater && fastBelowSlow && sellerMomentumWeakening && difPercentileQualified ? 1 : 0;
  });
  return applyCloseStopLoss(bars, baseSignals, stopLossPercent);
}

export function applyCloseStopLoss(
  bars: readonly Pick<StrategyBar, "close">[],
  signals: readonly Exclude<StrategySignal, -2>[],
  stopLossPercent: number,
  sharesPerBuy = SHARES_PER_BUY_SIGNAL,
): StrategySignal[] {
  if (bars.length !== signals.length) {
    throw new Error("Bars and strategy signals must have the same length.");
  }
  if (!Number.isFinite(stopLossPercent) || stopLossPercent <= 0 || stopLossPercent > 100) {
    throw new Error("Stop loss percent must be between 0 and 100.");
  }
  if (!Number.isSafeInteger(sharesPerBuy) || sharesPerBuy <= 0) {
    throw new Error("Shares per buy signal must be a positive integer.");
  }

  let shares = 0;
  let cost = 0;
  return signals.map((signal, index) => {
    const close = bars[index].close;
    const averageCost = shares > 0 ? cost / shares : 0;
    if (
      shares > 0 &&
      Number.isFinite(close) &&
      close <= averageCost * (1 - stopLossPercent / 100)
    ) {
      shares = 0;
      cost = 0;
      return -2;
    }
    if (signal === -1) {
      if (shares > 0) {
        shares = 0;
        cost = 0;
      }
      return -1;
    }
    if (signal === 1 && Number.isFinite(close) && close > 0) {
      shares += sharesPerBuy;
      cost += sharesPerBuy * close;
    }
    return signal;
  });
}

export function calculateMacdSellSignals(bars: StrategyBar[]): boolean[] {
  let redRunCameFromGreen = false;
  return bars.map((bar, index) => {
    const previous = bars[index - 1];
    if (bar.macd <= 0) {
      redRunCameFromGreen = false;
      return false;
    }
    if (previous?.macd < 0) {
      redRunCameFromGreen = true;
      return false;
    }
    if (!previous || previous.macd <= 0) return false;

    const firstLightRed = redRunCameFromGreen && bar.macd < previous.macd;
    if (firstLightRed) redRunCameFromGreen = false;
    return firstLightRed;
  });
}

export const strategySignalLabel = (signal: StrategySignal) =>
  signal === 1 ? "值得买入" : signal === -2 ? "止损卖出" : signal === -1 ? "趋势卖出" : "等待";

function calendarYearsBefore(timestamp: number, years: number) {
  const date = new Date(timestamp);
  const month = date.getUTCMonth();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  if (date.getUTCMonth() !== month) date.setUTCDate(0);
  return date.getTime();
}

export function calculateAverageRoundReturn(
  bars: readonly ReturnBar[],
  signals: readonly StrategySignal[],
  years: 1 | 5 | 10,
  sharesPerBuy = SHARES_PER_BUY_SIGNAL,
): StrategyReturnSummary {
  if (bars.length !== signals.length) {
    throw new Error("Bars and strategy signals must have the same length.");
  }
  if (!Number.isSafeInteger(sharesPerBuy) || sharesPerBuy <= 0) {
    throw new Error("Shares per buy signal must be a positive integer.");
  }
  const first = bars[0];
  const last = bars.at(-1);
  if (!first || !last) {
    return { years, completedRounds: 0, profitableRounds: 0, averageRoundReturn: null, winRate: null, status: "insufficient-history" };
  }

  const firstTimestamp = Date.parse(`${first.time.slice(0, 10)}T00:00:00Z`);
  const lastTimestamp = Date.parse(`${last.time.slice(0, 10)}T00:00:00Z`);
  const cutoff = calendarYearsBefore(lastTimestamp, years);
  // The buy rule itself needs one calendar year of history at the window boundary.
  const requiredHistoryStart = calendarYearsBefore(cutoff, 1);
  if (!Number.isFinite(firstTimestamp) || !Number.isFinite(lastTimestamp) || firstTimestamp > requiredHistoryStart) {
    return { years, completedRounds: 0, profitableRounds: 0, averageRoundReturn: null, winRate: null, status: "insufficient-history" };
  }

  const windowStart = historyStart(bars, years);
  const roundReturns: number[] = [];
  let shares = 0;
  let cost = 0;
  let roundStartedInsideWindow = false;

  for (let index = 0; index < bars.length; index += 1) {
    const price = bars[index].close;
    if (!Number.isFinite(price) || price <= 0) continue;
    if (signals[index] === 1) {
      if (shares === 0) {
        cost = 0;
        roundStartedInsideWindow = index >= windowStart;
      }
      shares += sharesPerBuy;
      cost += sharesPerBuy * price;
      continue;
    }
    if (signals[index] < 0 && shares > 0) {
      if (roundStartedInsideWindow && index >= windowStart && cost > 0) {
        roundReturns.push((shares * price - cost) / cost);
      }
      shares = 0;
      cost = 0;
      roundStartedInsideWindow = false;
    }
  }

  if (roundReturns.length === 0) {
    return { years, completedRounds: 0, profitableRounds: 0, averageRoundReturn: null, winRate: null, status: "no-completed-rounds" };
  }
  const profitableRounds = roundReturns.filter((value) => value > 0).length;
  return {
    years,
    completedRounds: roundReturns.length,
    profitableRounds,
    averageRoundReturn: roundReturns.reduce((sum, value) => sum + value, 0) / roundReturns.length,
    winRate: profitableRounds / roundReturns.length,
    status: "ready",
  };
}

export function calculateStrategyReturnSummaries(
  bars: readonly ReturnBar[],
  signals: readonly StrategySignal[],
) {
  return STRATEGY_RETURN_WINDOWS.map((years) =>
    calculateAverageRoundReturn(bars, signals, years),
  );
}
