import { useEffect, useRef, useState } from "react";
import { fetchMarket } from "./api";
import { INDEXES, type Instrument } from "./instruments";
import type { Bar, Market, Period, Settings } from "./types";

function isChinaTradingSession() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  if (["Sat", "Sun"].includes(value.weekday)) return false;
  const minute = Number(value.hour) * 60 + Number(value.minute);
  return (minute >= 570 && minute <= 690) || (minute >= 780 && minute <= 900);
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
  const [period, setPeriod] = useState<Period>("day");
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
  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    const automaticRefresh = automaticRefreshRef.current;
    automaticRefreshRef.current = false;
    if (!automaticRefresh) setLoading(true);
    loadingRef.current = true;
    setError("");
    setHover(null);
    if (!selected.available) {
      setLoading(false);
      loadingRef.current = false;
      return;
    }
    const forceRefresh = refreshRef.current;
    refreshRef.current = false;
    const timer = setTimeout(() => controller.abort(), 65000);
    fetchMarket(
      selected.symbol,
      period,
      settings,
      forceRefresh,
      controller.signal,
    )
      .then((result: Market) => {
        if (live) {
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
    if (period !== "1" || !selected.available || !selected.minutes) return;
    const timer = window.setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        !loadingRef.current &&
        isChinaTradingSession()
      ) {
        automaticRefreshRef.current = true;
        setRevision((value) => value + 1);
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [period, selected.available, selected.minutes, selected.symbol]);
  const quote =
    daily?.instrument.symbol === selected.symbol ? daily.quote : undefined;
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
  const selectIndex = (item: Instrument) => {
    if (item.symbol === selected.symbol) return;
    setSelected(item);
    marketSelections.current[item.market] = item;
    setData(null);
    setDaily(null);
    setHover(null);
    setError("");
    setLoading(item.available);
    // Start with a daily summary for every newly selected index.
    setPeriod("day");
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
