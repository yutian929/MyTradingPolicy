import type { Market, Period, Settings } from "./types";

export async function fetchMarket(
  symbol: string,
  period: Period,
  settings: Settings,
  refresh: boolean,
  signal: AbortSignal,
): Promise<Market> {
  const query = new URLSearchParams({
    period,
    boll_period: String(settings.boll[0]),
    boll_std: String(settings.boll[1]),
    ema1: String(settings.ema[0]),
    ema2: String(settings.ema[1]),
    ema3: String(settings.ema[2]),
    ema4: String(settings.ema[3]),
    ema5: String(settings.ema[4]),
    macd_fast: String(settings.macd[0]),
    macd_slow: String(settings.macd[1]),
    macd_signal: String(settings.macd[2]),
    refresh: String(refresh),
  });
  const response = await fetch(`/api/market/${symbol}?${query}`, { signal });
  if (!response.ok) {
    const result = await response.json();
    throw new Error(
      typeof result.detail === "string"
        ? result.detail
        : "指标参数无效，请检查设置。",
    );
  }
  return response.json();
}
