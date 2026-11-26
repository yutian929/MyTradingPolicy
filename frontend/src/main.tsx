import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  BarChart3,
  ChevronRight,
  SlidersHorizontal,
  RefreshCw,
  Maximize2,
  Minimize2,
  Download,
  Crosshair,
  AlertCircle,
  ArrowUpRight,
  ArrowDownRight,
  RotateCcw,
  CandlestickChart,
} from "lucide-react";
import { Chart } from "./Chart";
import { Indicators } from "./Indicators";
import {
  DEFAULTS,
  PERIODS,
  type Market,
  type Period,
  type Settings,
  type Bar,
  number,
  compact,
  signed,
  validParameters,
} from "./types";
import "./style.css";
function initialSettings(): Settings {
  try {
    const s = JSON.parse(
      localStorage.getItem("index-studio-settings") || "null",
    );
    if (
      s &&
      Array.isArray(s.enabled) &&
      s.enabled.every((x: string) => DEFAULTS.enabled.includes(x as never)) &&
      ["boll", "ema", "macd"].every(
        (k) =>
          Array.isArray(s[k]) &&
          s[k].length === (k === "boll" ? 2 : 3) &&
          s[k].every(
            (v: unknown) => typeof v === "number" && v > 0 && v <= 250,
          ),
      ) &&
      validParameters(s)
    )
      return s;
  } catch {}
  return structuredClone(DEFAULTS);
}
function App() {
  const [settings, setSettings] = useState<Settings>(initialSettings);
  const [period, setPeriod] = useState<Period>("day");
  const [data, setData] = useState<Market | null>(null);
  const [daily, setDaily] = useState<Market | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [modal, setModal] = useState(false);
  const [hover, setHover] = useState<Bar | null>(null);
  const [range, setRange] = useState(240);
  const [reset, setReset] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const workspace = useRef<HTMLElement>(null);
  const refreshRef = useRef(false);
  const paramKey = JSON.stringify([settings.boll, settings.ema, settings.macd]);
  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    setLoading(true);
    setError("");
    setHover(null);
    const query = new URLSearchParams({
      period,
      boll_period: String(settings.boll[0]),
      boll_std: String(settings.boll[1]),
      ema1: String(settings.ema[0]),
      ema2: String(settings.ema[1]),
      ema3: String(settings.ema[2]),
      macd_fast: String(settings.macd[0]),
      macd_slow: String(settings.macd[1]),
      macd_signal: String(settings.macd[2]),
      refresh: String(refreshRef.current),
    });
    refreshRef.current = false;
    const timer = setTimeout(() => controller.abort(), 65000);
    fetch(`/api/market/sh000001?${query}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          const result = await response.json();
          throw new Error(
            typeof result.detail === "string"
              ? result.detail
              : "指标参数无效，请检查设置。",
          );
        }
        return response.json();
      })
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
        if (live) setLoading(false);
      });
    return () => {
      live = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [period, paramKey, revision]);
  useEffect(() => {
    const listener = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", listener);
    return () => document.removeEventListener("fullscreenchange", listener);
  }, []);
  const quote = daily?.quote;
  const change = quote?.change ?? 0;
  const isUp = change >= 0;
  const activeData = data?.period === period ? data : null;
  const current = hover ?? activeData?.bars.at(-1);
  const refresh = () => {
    refreshRef.current = true;
    setRevision((v) => v + 1);
  };
  const apply = (s: Settings) => {
    setSettings(s);
    try {
      localStorage.setItem("index-studio-settings", JSON.stringify(s));
    } catch {}
    setModal(false);
  };
  function exportCSV() {
    if (!activeData) return;
    const keys = [
      "time",
      "open",
      "high",
      "low",
      "close",
      "volume",
      "amount",
      "boll_mid",
      "boll_upper",
      "boll_lower",
      "ema1",
      "ema2",
      "ema3",
      "dif",
      "dea",
      "macd",
    ] as const;
    const csv =
      "\uFEFF" +
      keys.join(",") +
      "\n" +
      activeData.bars
        .map((b) => keys.map((k) => b[k] ?? "").join(","))
        .join("\n");
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `上证指数-${period}-${activeData.bars.at(-1)?.time.slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
  async function toggleFull() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await workspace.current?.requestFullscreen();
    } catch {
      setError("当前浏览器不支持全屏模式。");
    }
  }
  return (
    <div className="app-shell">
      <header className="app-header">
        <a href="/" className="brand">
          <span className="brand-mark">
            <Activity size={22} />
          </span>
          <span>
            指数研究台<small>INDEX STUDIO</small>
          </span>
        </a>
        <div className="header-divider" />
        <nav aria-label="主导航">
          <span className="nav-current">行情分析</span>
          <span className="scope-label">指数 & ETF</span>
        </nav>
        <div className="header-right">
          <span className="edition">个人研究工作台</span>
          <span className="avatar">YT</span>
        </div>
      </header>
      <main>
        <div className="breadcrumb">
          <span>市场概览</span>
          <ChevronRight size={13} />
          <span>中国市场</span>
          <ChevronRight size={13} />
          <strong>上证指数</strong>
          <span className="workspace-note">专注指数，看清趋势</span>
        </div>
        <section className="market-workspace" ref={workspace}>
          <div className="quote-panel">
            <div className="instrument">
              <div className="instrument-heading">
                <h1>上证指数</h1>
                <span className="market-tag">指数</span>
                <span className="symbol">000001.SH</span>
              </div>
              <div className={`price-line ${isUp ? "up" : "down"}`}>
                <strong>{number(quote?.close)}</strong>
                <div>
                  <span>{signed(quote?.change)}</span>
                  <span>
                    {signed(quote?.change_pct)}
                    {quote ? "%" : ""}
                  </span>
                </div>
                {quote &&
                  (isUp ? (
                    <ArrowUpRight size={24} />
                  ) : (
                    <ArrowDownRight size={24} />
                  ))}
              </div>
              <div className="quote-time">
                <span className="status-dot" />
                {quote
                  ? `${quote.time.slice(0, 10)} 日线行情`
                  : loading
                    ? "正在连接行情源"
                    : "切换日K加载行情摘要"}
                <span className="delayed-label">非实时推送</span>
              </div>
            </div>
            <div className="quote-metrics">
              {[
                [
                  "今开",
                  number(quote?.open),
                  quote && quote.open >= (quote.previous_close ?? quote.open)
                    ? "up"
                    : "down",
                ],
                ["最高", number(quote?.high), "up"],
                ["成交量", compact(quote?.volume) + " 手", ""],
                ["昨收", number(quote?.previous_close), ""],
                ["最低", number(quote?.low), "down"],
                [
                  "成交额",
                  quote?.amount == null ? "—" : compact(quote.amount) + " 元",
                  "",
                ],
              ].map(([label, value, color]) => (
                <div className="metric" key={label}>
                  <span>{label}</span>
                  <strong className={color}>{value}</strong>
                </div>
              ))}
            </div>
            <div className="quote-context">
              <div>
                <span className="exchange-icon">沪</span>上海证券交易所
              </div>
              <span>价格指数 · 人民币</span>
            </div>
          </div>
          <div className="chart-toolbar">
            <div className="period-tabs" role="tablist" aria-label="K线周期">
              {PERIODS.map(([key, label], i) => (
                <React.Fragment key={key}>
                  {i === 5 && <span className="toolbar-separator" />}
                  <button
                    role="tab"
                    aria-selected={period === key}
                    onClick={() => setPeriod(key)}
                    className={period === key ? "active" : ""}
                  >
                    {label}
                  </button>
                </React.Fragment>
              ))}
            </div>
            <div className="chart-tools">
              <button
                className="indicator-button"
                onClick={() => setModal(true)}
              >
                <SlidersHorizontal size={15} />
                指标<span>{settings.enabled.length}</span>
              </button>
              <span className="toolbar-separator" />
              <button
                className="icon-button"
                title="导出当前周期数据 CSV"
                aria-label="导出 CSV"
                disabled={!activeData || loading}
                onClick={exportCSV}
              >
                <Download size={17} />
              </button>
              <button
                className={`icon-button ${loading ? "is-loading" : ""}`}
                title="刷新行情"
                aria-label="刷新行情"
                disabled={loading}
                onClick={refresh}
              >
                <RefreshCw size={16} />
              </button>
              <button
                className="icon-button"
                title="全屏图表"
                aria-label={fullscreen ? "退出全屏" : "全屏图表"}
                onClick={toggleFull}
              >
                {fullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
              </button>
            </div>
          </div>
          <div className="candle-info">
            <CandlestickChart size={14} />
            <strong>{current?.time ?? "—"}</strong>
            <span>
              开{" "}
              <b
                className={
                  current && current.close >= current.open ? "up" : "down"
                }
              >
                {number(current?.open)}
              </b>
            </span>
            <span>
              高 <b>{number(current?.high)}</b>
            </span>
            <span>
              低 <b>{number(current?.low)}</b>
            </span>
            <span>
              收{" "}
              <b
                className={
                  current && current.close >= current.open ? "up" : "down"
                }
              >
                {number(current?.close)}
              </b>
            </span>
            <span className="hover-hint">
              <Crosshair size={12} />
              {hover ? "十字光标已联动" : "移动光标查看历史数据"}
            </span>
          </div>
          {(error || activeData?.meta.warning) && (
            <div className="notice" role="alert">
              <AlertCircle size={15} />
              <span>
                {error || activeData?.meta.warning}
                {error && activeData ? " 当前保留上次成功加载的数据。" : ""}
              </span>
              <button onClick={refresh} disabled={loading}>
                重试
              </button>
            </div>
          )}
          <div className="chart-stage">
            {activeData ? (
              <Chart
                data={activeData}
                settings={{
                  ...settings,
                  boll: activeData.parameters.boll as Settings["boll"],
                  ema: activeData.parameters.ema as Settings["ema"],
                  macd: activeData.parameters.macd as Settings["macd"],
                }}
                range={range}
                reset={reset}
                onHover={setHover}
              />
            ) : (
              <div className="chart-empty">
                <BarChart3 size={42} strokeWidth={1.2} />
                <h3>{loading ? "正在获取上证指数行情" : "暂时无法显示行情"}</h3>
                <p>
                  {loading
                    ? "正在加载历史 K 线并计算技术指标"
                    : "检查行情服务连接后，点击刷新重试。"}
                </p>
                {!loading && (
                  <button className="primary" onClick={refresh}>
                    重新加载
                  </button>
                )}
              </div>
            )}
            {loading && activeData && (
              <div className="loading-badge">
                <RefreshCw size={13} className="spin" />
                正在更新行情
              </div>
            )}
          </div>
          <div className="chart-bottom">
            <div className="ranges">
              <span>显示范围</span>
              {[
                [20, "20根"],
                [60, "60根"],
                [120, "120根"],
                [240, "240根"],
                [0, "全部"],
              ].map(([n, label]) => (
                <button
                  key={n}
                  className={range === n ? "selected" : ""}
                  onClick={() => setRange(n as number)}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              className="reset-view"
              onClick={() => setReset((v) => v + 1)}
            >
              <RotateCcw size={13} />
              重置视图
            </button>
            <span className="timezone">UTC+8</span>
          </div>
          <footer className="data-footer">
            <span className="source">
              <span
                className={`status-dot ${activeData?.meta.cache_status === "stale" ? "stale" : ""}`}
              />
              {activeData?.meta.source ?? "AKShare 行情服务"}
              {activeData?.meta.cache_status === "stale" && " · 历史缓存"}
            </span>
            <span>
              {activeData
                ? `获取时间 ${activeData.meta.fetched_at.slice(0, 19).replace("T", " ")} · ${activeData.bars.length.toLocaleString()} 根 K 线`
                : "等待行情数据"}
            </span>
            <span className="footer-hint">滚轮缩放 · 拖动平移</span>
          </footer>
        </section>
        <div className="page-footer">
          <span>数据用于个人研究 · 行情可能延迟</span>
          <span>
            图表由{" "}
            <a
              href="https://www.tradingview.com/"
              target="_blank"
              rel="noreferrer"
            >
              TradingView Lightweight Charts™
            </a>{" "}
            提供
          </span>
        </div>
      </main>
      {modal && (
        <Indicators
          settings={settings}
          onClose={() => setModal(false)}
          onApply={apply}
        />
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
