export type SubIndicator = "VOL" | "MACD" | "KDJ" | "BIAS" | "DY";
export type Strategy = "UNDERWATER_MACD";
export type PaneKey = SubIndicator | Strategy;
export type Indicator = "BOLL" | "EMA" | SubIndicator;
export type DividendSource = "auto" | "csindex" | "jiucaishuo" | "ftse" | "disclosure" | "ft_derived" | "fred_derived";
export type DividendPoint = { time: string; value: number | null; approximate?: boolean; published_at?: string };
export type Dividends = {
  symbol: string;
  status: "available" | "stale" | "unavailable" | "error";
  rows: DividendPoint[];
  source: string | null;
  source_url: string | null;
  methodology: string | null;
  fetched_at: string | null;
  as_of: string | null;
  note: string;
  provider?: DividendSource;
  frequency?: "daily" | "monthly" | "disclosure";
  options?: { id: DividendSource; label: string }[];
  delayed?: boolean;
};
export type UnderwaterMacdParameters = {
  volumePercentile: number;
  lightGreenDays: number;
  difPercentileEnabled: boolean;
  difPercentile: number;
  stopLossPercent: number;
};
export type Period =
  | "day"
  | "week"
  | "month"
  | "quarter"
  | "year"
  | "1"
  | "60"
  | "30"
  | "15"
  | "5";
export type Bar = {
  time: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number;
  volume: number | null;
  amount: number | null;
  boll_mid: number | null;
  boll_upper: number | null;
  boll_lower: number | null;
  ema1: number;
  ema2: number;
  ema3: number;
  ema4: number;
  ema5: number;
  dif: number;
  dea: number;
  macd: number;
};
export type Settings = {
  enabled: Indicator[];
  strategies: Strategy[];
  paneOrder: PaneKey[];
  strategyParameters: {
    underwaterMacd: UnderwaterMacdParameters;
  };
  kdj: [number, number, number];
  bias: number[];
  boll: [number, number];
  ema: [number, number, number, number, number];
  macd: [number, number, number];
};
export type Market = {
  instrument: { name: string; symbol: string };
  period: Period;
  bars: Bar[];
  quote: {
    time: string;
    close: number;
    open: number | null;
    high: number | null;
    low: number | null;
    volume: number | null;
    amount: number | null;
    previous_close: number | null;
    change: number | null;
    change_pct: number | null;
  };
  meta: {
    source: string;
    fetched_at: string;
    cache_status: string;
    warning: string | null;
    data_kind?: "snapshot" | "history" | "close_only";
    coverage_note?: string;
    volume_unit?: string;
    amount_unit?: string;
    timezone?: string;
  };
  parameters: { boll: number[]; ema: number[]; macd: number[] };
};
export const DEFAULTS: Settings = {
  enabled: ["BOLL", "EMA", "VOL", "MACD", "KDJ", "DY"],
  strategies: [],
  paneOrder: ["VOL", "MACD", "KDJ", "BIAS", "UNDERWATER_MACD", "DY"],
  strategyParameters: {
    underwaterMacd: {
      volumePercentile: 20,
      lightGreenDays: 1,
      difPercentileEnabled: true,
      difPercentile: 10,
      stopLossPercent: 5,
    },
  },
  kdj: [9, 3, 3],
  bias: [5, 10, 20],
  boll: [20, 2],
  ema: [5, 10, 20, 50, 200],
  macd: [12, 26, 9],
};
export const PERIODS: [Period, string][] = [
  ["1", "分时"],
  ["day", "日K"],
  ["week", "周K"],
  ["month", "月K"],
  ["quarter", "季K"],
  ["year", "年K"],
  ["60", "60分"],
  ["30", "30分"],
  ["15", "15分"],
  ["5", "5分"],
];
export const number = (v: number | null | undefined, digits = 2) =>
  v == null || !Number.isFinite(v)
    ? "—"
    : v.toLocaleString("zh-CN", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });
export const compact = (v: number | null | undefined) =>
  v == null
    ? "—"
    : Math.abs(v) >= 1e8
      ? `${number(v / 1e8)}亿`
      : Math.abs(v) >= 1e4
        ? `${number(v / 1e4)}万`
        : number(v, 0);
export const signed = (v: number | null | undefined) =>
  v == null ? "—" : `${v > 0 ? "+" : ""}${number(v)}`;

export function validParameters(s: Settings): boolean {
  const integer = (v: number, min: number, max: number) =>
    Number.isInteger(v) && v >= min && v <= max;
  return (
    Array.isArray(s.paneOrder) &&
    s.paneOrder.length === DEFAULTS.paneOrder.length &&
    new Set(s.paneOrder).size === DEFAULTS.paneOrder.length &&
    s.paneOrder.every((key) => DEFAULTS.paneOrder.includes(key)) &&
    Array.isArray(s.strategies) &&
    s.strategies.every((key) => key === "UNDERWATER_MACD") &&
    new Set(s.strategies).size === s.strategies.length &&
    s.strategyParameters != null &&
    s.strategyParameters.underwaterMacd != null &&
    integer(s.strategyParameters.underwaterMacd.volumePercentile, 1, 100) &&
    integer(s.strategyParameters.underwaterMacd.lightGreenDays, 1, 30) &&
    typeof s.strategyParameters.underwaterMacd.difPercentileEnabled === "boolean" &&
    integer(s.strategyParameters.underwaterMacd.difPercentile, 1, 100) &&
    integer(s.strategyParameters.underwaterMacd.stopLossPercent, 1, 100) &&
    Array.isArray(s.kdj) && s.kdj.length === 3 &&
    s.kdj.every((v) => integer(v, 1, 250)) &&
    Array.isArray(s.bias) &&
    (!s.enabled.includes("BIAS") || s.bias.length > 0) &&
    s.bias.every((v) => Number.isSafeInteger(v) && v > 0) &&
    new Set(s.bias).size === s.bias.length &&
    integer(s.boll[0], 2, 250) &&
    Number.isFinite(s.boll[1]) &&
    s.boll[1] >= 0.1 &&
    s.boll[1] <= 10 &&
    s.ema.length === 5 &&
    s.ema.every((v) => integer(v, 1, 250)) &&
    integer(s.macd[0], 1, 100) &&
    integer(s.macd[1], 2, 250) &&
    integer(s.macd[2], 1, 100) &&
    s.macd[0] < s.macd[1]
  );
}
