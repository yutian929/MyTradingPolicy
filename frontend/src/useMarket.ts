import { useEffect, useRef, useState } from "react";
import { fetchMarket } from "./api";
import { INDEXES, type Instrument } from "./instruments";
import type { Bar, Market, Period, Settings } from "./types";

type CachedMarket = { data: Market; storedAt: number };
const FRONTEND_CACHE_LIMIT = 30;

function cacheLifetime(period: Period) {
  if (period === "1") return 15_000;
  if (/^\d/.test(period)) return 60_000;
  return 300_000;
}

function isTradingSession(market: string) {
  const usMarket = market === "美国市场";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: usMarket ? "America/New_York" : "Asia/Shanghai",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  if (["Sat", "Sun"].includes(value.weekday)) return false;
  const minute = Number(value.hour) * 60 + Number(value.minute);
  if (usMarket) return minute >= 570 && minute <= 965;
  return minute >= 570 && minute <= 905;
}

export function useMarket(settings: Settings) {
  const [selected, setSelected] = useState<Instrument>(() => {
    try {
      return (
        INDEXES.find(
          (item) => item.symbol === localStorage.getItem("index-studio-symbol"),
        ) ?? INDEXES[0]
      );
    } catch {
      return INDEXES[0];
    }
  });
  const [period, setPeriodState] = useState<Period>("day");
  const [data, setData] = useState<Market | null>(null);
  const [daily, setDaily] = useState<Market | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [hover, setHover] = useState<Bar | null>(null);
  const refreshRef = useRef(false);
  const automaticRefreshRef = useRef(false);
  const loadingRef = useRef(true);
  const marketSelections = useRef<Record<string, Instrument>>({
    [selected.market]: selected,
  });
  const paramKey = JSON.stringify([settings.boll, settings.ema, settings.macd]);
  const responseCache = useRef(new Map<string, CachedMarket>());
  const cacheKey = (symbol: string, nextPeriod: Period) =>
    `${symbol}:${nextPeriod}:${paramKey}`;
  const remember = (key: string, result: Market) => {
    responseCache.current.delete(key);
    responseCache.current.set(key, { data: result, storedAt: Date.now() });
    while (responseCache.current.size > FRONTEND_CACHE_LIMIT) {
      const oldest = responseCache.current.keys().next().value;
      if (oldest == null) break;
      responseCache.current.delete(oldest);
    }
  };
  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    const automaticRefresh = automaticRefreshRef.current;
    automaticRefreshRef.current = false;
    const forceRefresh = refreshRef.current;
    refreshRef.current = false;
    const key = cacheKey(selected.symbol, period);
    const cached = responseCache.current.get(key);
    if (cached) {
      setData(cached.data);
      if (!/^\d/.test(period)) setDaily(cached.data);
      responseCache.current.delete(key);
      responseCache.current.set(key, cached);
    }
    if (!automaticRefresh && !cached) setLoading(true);
    setError("");
    setHover(null);
    if (!selected.available) {
      setLoading(false);
      loadingRef.current = false;
      return;
    }
    if (
      cached &&
      !forceRefresh &&
      !automaticRefresh &&
      Date.now() - cached.storedAt < cacheLifetime(period)
    ) {
      setLoading(false);
      loadingRef.current = false;
      return () => controller.abort();
    }
    loadingRef.current = true;
    const timer = setTimeout(() => controller.abort(), 65000);
    fetchMarket(
      selected.symbol,
      period,
      settings,
      forceRefresh || (automaticRefresh && (/^\d/.test(period) || !selected.minutes)),
      controller.signal,
    )
      .then((result: Market) => {
        if (live) {
          remember(key, result);
          setData(result);
          if (!/^\d/.test(period)) setDaily(result);
        }
      })
      .catch((e) => {
        if (live)
          setError(
            e.name === "AbortError"
              ? "行情请求超时，请重试。"
              : e.message || "无法连接行情服务。",
          );
      })
      .finally(() => {
        clearTimeout(timer);
        if (live) {
          setLoading(false);
          loadingRef.current = false;
        }
      });
    return () => {
      live = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [selected.symbol, period, paramKey, revision]);
  useEffect(() => {
    if (!selected.available || (/^\d/.test(period) && !selected.minutes)) return;
    const update = () => {
      if (
        document.visibilityState === "visible" &&
        !loadingRef.current &&
        isTradingSession(selected.market)
      ) {
        automaticRefreshRef.current = true;
        setRevision((value) => value + 1);
      }
    };
    const timer = window.setInterval(update, selected.minutes ? 15_000 : 60_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [period, selected.available, selected.market, selected.minutes, selected.symbol]);
  const quote =
    daily?.instrument.symbol === selected.symbol ? daily.quote : undefined;
  const dailyData =
    daily?.instrument.symbol === selected.symbol ? daily : null;
  const activeData =
    data?.period === period && data.instrument.symbol === selected.symbol
      ? data
      : null;
  const snapshotOnly =
    selected.history === false || activeData?.meta.data_kind === "snapshot";
  const current = hover ?? activeData?.bars.at(-1);
  const refresh = () => {
    refreshRef.current = true;
    setRevision((v) => v + 1);
  };
  const setPeriod = (nextPeriod: Period) => {
    if (nextPeriod === period) return;
    const cached = responseCache.current.get(cacheKey(selected.symbol, nextPeriod));
    if (cached) setData(cached.data);
    setLoading(!cached && selected.available);
    setPeriodState(nextPeriod);
  };
  const selectIndex = (item: Instrument) => {
    if (item.symbol === selected.symbol) return;
    setSelected(item);
    marketSelections.current[item.market] = item;
    const cached = responseCache.current.get(cacheKey(item.symbol, "day"));
    setData(cached?.data ?? null);
    setDaily(cached?.data ?? null);
    setHover(null);
    setError("");
    setLoading(item.available && !cached);
    // Start with a daily summary for every newly selected index.
    setPeriodState("day");
    refreshRef.current = false;
    try {
      localStorage.setItem("index-studio-symbol", item.symbol);
    } catch {}
  };
  return {
    selected,
    selectIndex,
    marketSelections,
    period,
    setPeriod,
    activeData,
    dailyData,
    quote,
    snapshotOnly,
    current,
    hover,
    setHover,
    loading,
    error,
    setError,
    refresh,
  };
}
