import type { Market, Settings } from "./types";

// A strategy emits only entry/exit points. null means no point was triggered.
export type StrategySignal = "buy" | "sell";
export type Strategy = "PLACEHOLDER";
export type StrategyDefinition = {
  label: string;
  parameterSummary: (settings: Settings) => string;
  // bars includes the latest, possibly unfinished daily candle and its indicators.
  // Use only observations available at this moment; no position or stop-loss state.
  evaluate: (market: Market, settings: Settings) => StrategySignal | null;
};

export const STRATEGY_REGISTRY: Record<Strategy, StrategyDefinition> = {
  PLACEHOLDER: {
    label: "占位策略（待定义）",
    parameterSummary: () => "规则尚未定义 · 暂不产生买入点或卖出点",
    evaluate: () => null,
  },
};
