import type { Instrument } from "./instruments";
import type { Market, Settings } from "./types";
import { STRATEGY_REGISTRY, type Strategy, type StrategySignal } from "./strategies.ts";

export const STRATEGY_SCAN_REGISTRY = STRATEGY_REGISTRY;
export const STRATEGY_SCAN_OPTIONS = (Object.keys(STRATEGY_REGISTRY) as Strategy[])
  .map(value => ({ value, label: STRATEGY_REGISTRY[value].label }));

export type StrategyScanResult = {
  symbol: string;
  name: string;
  market: string;
  action: StrategySignal | null;
  time: string;
  close: number;
  changePct: number | null;
};

export type StrategyScanEvaluation =
  | { status: "skipped"; reason: "no-data" | "outdated"; latestTime: string | null }
  | { status: "current"; result: StrategyScanResult };

export function currentTradingDate(instrument: Instrument, now = new Date()) {
  const timeZone = instrument.market === "美国市场"
    ? "America/New_York"
    : "Asia/Shanghai";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function evaluateStrategyMarket(
  instrument: Instrument,
  market: Market,
  strategy: Strategy,
  settings: Settings,
  now = new Date(),
): StrategyScanEvaluation {
  if (market.period !== "day" || market.bars.length === 0 || market.instrument.symbol !== instrument.symbol || !Number.isFinite(market.bars.at(-1)!.close) || market.bars.at(-1)!.close <= 0) {
    return { status: "skipped", reason: "no-data", latestTime: null };
  }
  const last = market.bars.at(-1)!;
  if (last.time.slice(0, 10) !== currentTradingDate(instrument, now)) {
    return { status: "skipped", reason: "outdated", latestTime: last.time.slice(0, 10) };
  }
  return {
    status: "current",
    result: {
      symbol: instrument.symbol,
      name: instrument.name,
      market: instrument.market,
      action: STRATEGY_SCAN_REGISTRY[strategy].evaluate(market, settings),
      time: last.time.slice(0, 10),
      close: last.close,
      changePct: market.quote.change_pct,
    },
  };
}
