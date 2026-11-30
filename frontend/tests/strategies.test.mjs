import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateUnderwaterMacdStrategy, strategySignalLabel } from "../src/strategies.ts";

const parameters = {
  volumePercentile: 10,
  lightGreenDays: 2,
  difPercentile: 20,
};

function dailyBars() {
  const start = Date.UTC(2024, 0, 1);
  const bars = Array.from({ length: 400 }, (_, index) => ({
    time: new Date(start + index * 86400000).toISOString().slice(0, 10),
    volume: 50 + index % 20,
    dif: -1 + index / 1000,
    dea: -0.5,
    macd: -1,
  }));
  bars[396].macd = -1;
  bars[397].macd = -2;
  bars[398].macd = -1.5;
  bars[399] = { ...bars[399], volume: 100, dif: -10, dea: -5, macd: -1 };
  return bars;
}

test("marks the current daily bar only when all five rules pass", () => {
  const signals = calculateUnderwaterMacdStrategy(dailyBars(), parameters);
  assert.equal(signals.length, 400);
  assert.equal(signals[399], true);
  assert.equal(signals.slice(0, 365).every((signal) => signal === false), true);
});

test("rejects a bar when any major condition fails", () => {
  const lowVolume = dailyBars();
  lowVolume[399].volume = 1;
  assert.equal(calculateUnderwaterMacdStrategy(lowVolume, { ...parameters, volumePercentile: 50 })[399], false);

  const linesAboveWater = dailyBars();
  linesAboveWater[399].dif = 1;
  linesAboveWater[399].dea = 2;
  assert.equal(calculateUnderwaterMacdStrategy(linesAboveWater, parameters)[399], false);

  const fastAboveSlow = dailyBars();
  fastAboveSlow[399].dif = -4;
  fastAboveSlow[399].dea = -5;
  assert.equal(calculateUnderwaterMacdStrategy(fastAboveSlow, parameters)[399], false);

  const noLightening = dailyBars();
  noLightening[399].macd = -1.8;
  assert.equal(calculateUnderwaterMacdStrategy(noLightening, parameters)[399], false);
});

test("C percentile uses only underwater DIF values", () => {
  const bars = dailyBars();
  for (let index = 34; index < bars.length; index += 1) bars[index].dif = 1;
  for (let index = 390; index < 399; index += 1) bars[index].dif = index - 400;
  bars[399].dif = -1;
  bars[399].dea = -0.5;

  // -1 would be in the bottom 20% if the many above-water values were included,
  // but it is the highest of the ten underwater DIF values and must not qualify.
  assert.equal(calculateUnderwaterMacdStrategy(bars, parameters)[399], false);
});

test("skips the volume rule when the index has no volume data", () => {
  const bars = dailyBars().map((bar) => ({ ...bar, volume: null }));
  assert.equal(calculateUnderwaterMacdStrategy(bars, parameters)[399], true);
});

test("validates parameters and labels the signal", () => {
  assert.throws(() => calculateUnderwaterMacdStrategy([], { ...parameters, lightGreenDays: 0 }));
  assert.equal(strategySignalLabel(true), "值得买入");
  assert.equal(strategySignalLabel(false), "等待");
});
