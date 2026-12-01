import { test } from "node:test";
import assert from "node:assert/strict";
import {
  currentTradingDate,
  evaluateStrategyMarket,
  strategyActionFromSignal,
} from "../src/strategyScan.ts";

const china = { symbol: "sh000001", name: "上证指数", market: "中国市场" };
const usa = { symbol: "usgspc", name: "标普500", market: "美国市场" };
const parameters = {
  volumePercentile: 20,
  lightGreenDays: 1,
  difPercentileEnabled: false,
  difPercentile: 10,
  stopLossPercent: 5,
};
const settings = { strategyParameters: { underwaterMacd: parameters } };

function dailyBars() {
  const end = Date.UTC(2026, 11, 1);
  const start = end - 399 * 86400000;
  const bars = Array.from({ length: 400 }, (_, index) => ({
    time: new Date(start + index * 86400000).toISOString().slice(0, 10),
    open: 100,
    high: 102,
    low: 98,
    close: 100,
    volume: 50 + index % 20,
    amount: null,
    boll_mid: null,
    boll_upper: null,
    boll_lower: null,
    ema1: 100,
    ema2: 100,
    ema3: 100,
    ema4: 100,
    ema5: 100,
    dif: -1 + index / 1000,
    dea: -0.5,
    macd: -1,
  }));
  bars[397].macd = -1;
  bars[398].macd = -2;
  bars[399] = {
    ...bars[399],
    volume: 100,
    dif: -10,
    dea: -5,
    macd: -1.5,
  };
  return bars;
}

function market(bars) {
  return {
    instrument: { name: china.name, symbol: china.symbol },
    period: "day",
    bars,
    quote: { change_pct: 1.25 },
  };
}

test("uses each exchange timezone to determine the required current daily bar", () => {
  const now = new Date("2026-12-01T02:00:00Z");
  assert.equal(currentTradingDate(china, now), "2026-12-01");
  assert.equal(currentTradingDate(usa, now), "2026-11-30");
});

test("skips an index whose latest daily bar is not the exchange current date", () => {
  const bars = dailyBars();
  bars[399] = { ...bars[399], time: "2026-11-30" };
  assert.deepEqual(
    evaluateStrategyMarket(
      china,
      market(bars),
      "UNDERWATER_MACD",
      settings,
      new Date("2026-12-01T04:00:00Z"),
    ),
    { status: "skipped", reason: "outdated", latestTime: "2026-11-30" },
  );
});

test("returns the latest buy signal for a current daily bar", () => {
  const result = evaluateStrategyMarket(
    china,
    market(dailyBars()),
    "UNDERWATER_MACD",
    settings,
    new Date("2026-12-01T04:00:00Z"),
  );
  assert.equal(result.status, "current");
  assert.equal(result.result.action, "buy");
  assert.equal(result.result.time, "2026-12-01");
  assert.equal(result.result.changePct, 1.25);
});

test("keeps a current index in the table when no signal is triggered", () => {
  const bars = dailyBars();
  bars[399] = { ...bars[399], dif: 1, dea: 2, macd: 1 };
  const result = evaluateStrategyMarket(
    china,
    market(bars),
    "UNDERWATER_MACD",
    settings,
    new Date("2026-12-01T04:00:00Z"),
  );
  assert.equal(result.status, "current");
  assert.equal(result.result.action, "wait");
});

test("normalizes strategy-specific sell reasons to one scanner action", () => {
  assert.equal(strategyActionFromSignal(-1), "sell");
  assert.equal(strategyActionFromSignal(-2), "sell");
  assert.equal(strategyActionFromSignal(1), "buy");
  assert.equal(strategyActionFromSignal(0), "wait");
});
