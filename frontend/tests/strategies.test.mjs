import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyCloseStopLoss,
  calculateAverageRoundReturn,
  calculateMacdSellSignals,
  calculateUnderwaterMacdStrategy,
  strategySignalLabel,
} from "../src/strategies.ts";
import { DEFAULTS } from "../src/types.ts";

const parameters = {
  volumePercentile: 20,
  lightGreenDays: 1,
  difPercentileEnabled: false,
  difPercentile: 25,
  stopLossPercent: 5,
};

test("uses the requested default strategy parameters", () => {
  assert.deepEqual(DEFAULTS.strategyParameters.underwaterMacd, {
    volumePercentile: 20,
    lightGreenDays: 1,
    difPercentileEnabled: true,
    difPercentile: 10,
    stopLossPercent: 5,
  });
});

function dailyBars() {
  const start = Date.UTC(2024, 0, 1);
  const bars = Array.from({ length: 400 }, (_, index) => ({
    time: new Date(start + index * 86400000).toISOString().slice(0, 10),
    close: 100,
    volume: 50 + index % 20,
    dif: -1 + index / 1000,
    dea: -0.5,
    macd: -1,
  }));
  bars[397].macd = -1;
  bars[398].macd = -2;
  bars[399] = { ...bars[399], volume: 100, dif: -10, dea: -5, macd: -1.5 };
  return bars;
}

test("marks the current daily bar only when all four buy rules pass", () => {
  const signals = calculateUnderwaterMacdStrategy(dailyBars(), parameters);
  assert.equal(signals.length, 400);
  assert.equal(signals[399], 1);
  assert.equal(signals.slice(0, 365).every((signal) => signal === 0), true);
});

test("rejects a bar when any major condition fails", () => {
  const lowVolume = dailyBars();
  lowVolume[399].volume = 1;
  assert.equal(calculateUnderwaterMacdStrategy(lowVolume, { ...parameters, volumePercentile: 50 })[399], 0);

  const linesAboveWater = dailyBars();
  linesAboveWater[399].dif = 1;
  linesAboveWater[399].dea = 2;
  assert.equal(calculateUnderwaterMacdStrategy(linesAboveWater, parameters)[399], 0);

  const fastAboveSlow = dailyBars();
  fastAboveSlow[399].dif = -4;
  fastAboveSlow[399].dea = -5;
  assert.equal(calculateUnderwaterMacdStrategy(fastAboveSlow, parameters)[399], 0);

  const noLightening = dailyBars();
  noLightening[399].macd = -2.2;
  assert.equal(calculateUnderwaterMacdStrategy(noLightening, parameters)[399], 0);
});

test("accepts any underwater DIF without a percentile restriction", () => {
  const bars = dailyBars();
  bars[399].dif = -0.1;
  bars[399].dea = -0.05;
  assert.equal(calculateUnderwaterMacdStrategy(bars, parameters)[399], 1);
});

test("restores the underwater DIF percentile rule when C is enabled", () => {
  const bars = dailyBars();
  bars[399].dif = -0.1;
  bars[399].dea = -0.05;
  assert.equal(calculateUnderwaterMacdStrategy(
    bars,
    { ...parameters, difPercentileEnabled: true },
  )[399], 0);

  bars[399].dif = -10;
  bars[399].dea = -5;
  assert.equal(calculateUnderwaterMacdStrategy(
    bars,
    { ...parameters, difPercentileEnabled: true },
  )[399], 1);
});

test("skips the volume rule when the index has no volume data", () => {
  const bars = dailyBars().map((bar) => ({ ...bar, volume: null }));
  assert.equal(calculateUnderwaterMacdStrategy(bars, parameters)[399], 1);
});

test("marks only the first light red bar after a green-to-red transition", () => {
  const bars = [-2, -1, 1, 2, 1.5, 1.2].map((macd, index) => ({
    time: `2025-01-${String(index + 1).padStart(2, "0")}`,
    close: 100,
    volume: null,
    dif: 0,
    dea: 0,
    macd,
  }));
  assert.deepEqual(calculateMacdSellSignals(bars), [false, false, false, false, true, false]);
  assert.deepEqual(calculateUnderwaterMacdStrategy(bars, parameters), [0, 0, 0, 0, -1, 0]);
});

test("does not sell when the visible red run did not come from green", () => {
  const bars = [1, 2, 1.5, 1].map((macd, index) => ({
    time: `2025-01-${String(index + 1).padStart(2, "0")}`,
    close: 100,
    volume: null,
    dif: 0,
    dea: 0,
    macd,
  }));
  assert.deepEqual(calculateMacdSellSignals(bars), [false, false, false, false]);
});

test("close stop loss uses the average cost of all fixed-share buys", () => {
  const bars = [100, 98, 94.5, 94, 90].map((close) => ({ close }));
  const signals = [1, 1, 0, 0, -1];
  // Average cost is 99. A 5% loss triggers at 94.05 or below, then clears the position.
  assert.deepEqual(applyCloseStopLoss(bars, signals, 5), [1, 1, 0, -2, -1]);
});

test("close stop loss takes precedence over another buy signal", () => {
  const bars = [100, 95].map((close) => ({ close }));
  assert.deepEqual(applyCloseStopLoss(bars, [1, 1], 5), [1, -2]);
});

test("averages complete fixed-share rounds and excludes partial boundary rounds", () => {
  const observations = [
    ["2024-12-30", 90, 0],
    ["2025-12-01", 70, 1],  // Round began before the one-year window.
    ["2026-01-05", 80, 1],
    ["2026-02-01", 100, -1], // Exclude the whole starting-boundary round.
    ["2026-03-01", 100, 1],
    ["2026-04-01", 80, 1],
    ["2026-05-01", 120, -1], // (24000 - 18000) / 18000 = 1/3.
    ["2026-06-01", 100, 1],
    ["2026-07-01", 90, -2],  // -10%, closed by stop loss.
    ["2026-12-01", 110, 1],  // Open ending-boundary round: exclude.
    ["2026-12-31", 115, 0],
  ];
  const bars = observations.map(([time, close]) => ({ time, close }));
  const signals = observations.map(([, , signal]) => signal);
  const summary = calculateAverageRoundReturn(bars, signals, 1);

  assert.equal(summary.status, "ready");
  assert.equal(summary.completedRounds, 2);
  assert.equal(summary.profitableRounds, 1);
  assert.equal(summary.winRate, 0.5);
  assert.equal(summary.averageRoundReturn, (1 / 3 - 0.1) / 2);
});

test("requires a full strategy warm-up before a return window", () => {
  const bars = [
    { time: "2025-01-02", close: 100 },
    { time: "2026-01-02", close: 110 },
    { time: "2026-12-31", close: 120 },
  ];
  const summary = calculateAverageRoundReturn(bars, [0, 1, -1], 1);
  assert.equal(summary.status, "insufficient-history");
  assert.equal(summary.averageRoundReturn, null);
  assert.equal(summary.winRate, null);
});

test("reports no completed rounds when only an open ending round exists", () => {
  const bars = [
    { time: "2024-12-30", close: 90 },
    { time: "2026-01-02", close: 100 },
    { time: "2026-12-31", close: 120 },
  ];
  const summary = calculateAverageRoundReturn(bars, [0, 1, 0], 1);
  assert.equal(summary.status, "no-completed-rounds");
  assert.equal(summary.completedRounds, 0);
  assert.equal(summary.profitableRounds, 0);
  assert.equal(summary.winRate, null);
});

test("validates parameters and labels the signal", () => {
  assert.throws(() => calculateUnderwaterMacdStrategy([], { ...parameters, lightGreenDays: 0 }));
  assert.equal(strategySignalLabel(1), "值得买入");
  assert.equal(strategySignalLabel(-1), "趋势卖出");
  assert.equal(strategySignalLabel(-2), "止损卖出");
  assert.equal(strategySignalLabel(0), "等待");
});
