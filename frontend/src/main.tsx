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
import { INDEXES, IndexSelector, type Instrument } from "./IndexSelector";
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
    // Preserve saved short-period settings when upgrading from three EMA lines.
    if (s && Array.isArray(s.ema) && s.ema.length === 3) {
      s.ema = [...s.ema, 50, 200];
    }
    if (
      s &&
      Array.isArray(s.enabled) &&
      s.enabled.every((x: string) => DEFAULTS.enabled.includes(x as never)) &&
      ["boll", "ema", "macd"].every(
        (k) =>
          Array.isArray(s[k]) &&
          s[k].length === (k === "boll" ? 2 : k === "ema" ? 5 : 3) &&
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
  const [selected, setSelected] = useState<Instrument>(() => {
    try { return INDEXES.find((item) => item.symbol === localStorage.getItem("index-studio-symbol")) ?? INDEXES[0]; }
    catch { return INDEXES[0]; }
  });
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
  useEffect(() => { document.title = `${selected.name} · 指数研究台`; }, [selected.name]);
  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    setLoading(true);
    setError("");
    setHover(null);
    if (!selected.available) {
      setLoading(false);
      return;
    }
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
      refresh: String(refreshRef.current),
    });
    refreshRef.current = false;
    const timer = setTimeout(() => controller.abort(), 65000);
    fetch(`/api/market/${selected.symbol}?${query}`, { signal: controller.signal })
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
  }, [selected.symbol, period, paramKey, revision]);
  useEffect(() => {
    const listener = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", listener);
    return () => document.removeEventListener("fullscreenchange", listener);
  }, []);
  const quote = daily?.instrument.symbol === selected.symbol ? daily.quote : undefined;
  const change = quote?.change ?? 0;
  const isUp = change >= 0;
  const activeData = data?.period === period && data.instrument.symbol === selected.symbol ? data : null;
  const snapshotOnly = selected.history === false || activeData?.meta.data_kind === "snapshot";
  const current = hover ?? activeData?.bars.at(-1);
  const refresh = () => {
    refreshRef.current = true;
    setRevision((v) => v + 1);
  };
  const selectIndex = (item: Instrument) => {
    if (item.symbol === selected.symbol) return;
    setSelected(item);
    setData(null);
    setDaily(null);
    setHover(null);
    setError("");
    setLoading(item.available);
    // Start with a daily summary for every newly selected index.
    setPeriod("day");
    refreshRef.current = false;
    setReset((value) => value + 1);
    try { localStorage.setItem("index-studio-symbol", item.symbol); } catch {}
  };
  const apply = (s: Settings) => {
    setSettings(s);
    try {
      localStorage.setItem("index-studio-settings", JSON.stringify(s));
    } catch {}
    setModal(false);
  };
  function exportCSV() {
    if (!activeData || snapshotOnly) return;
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
      "ema4",
      "ema5",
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
    link.download = `${selected.name}-${selected.code}-${period}-${activeData.bars.at(-1)?.time.slice(0, 10)}.csv`;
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
          <span className="scope-label">中国市场 · 指数</span>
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
          <IndexSelector selected={selected} onSelect={selectIndex} />
          <span className="workspace-note">专注指数，看清趋势</span>
        </div>
        <section className="market-workspace" ref={workspace}>
          <div className="quote-panel">
            <div className="instrument">
              <div className="instrument-heading">
                <h1>{selected.name}</h1>
                <span className="market-tag">指数</span>
                <span className="symbol">{selected.code}</span>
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
                  ? snapshotOnly ? `${quote.time} 最新行情 · UTC+8` : `${quote.time.slice(0, 10)} 日线行情`
                  : !selected.available
                    ? "指数已收录 · 行情待接入"
                    : loading
                    ? "正在连接行情源"
                    : "行情暂不可用"}
                <span className="delayed-label">非实时推送</span>
              </div>
            </div>
            <div className="quote-metrics">
              {[
                [
                  "今开",
                  number(quote?.open),
                  quote?.open != null && quote.open >= (quote.previous_close ?? quote.open)
                    ? "up"
                    : "down",
                ],
                ["最高", number(quote?.high), "up"],
                ["成交量", quote?.volume == null ? "—" : compact(quote.volume) + " 手", ""],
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
                {selected.publisher}
              </div>
              <span>{selected.category} · 价格指数 · 人民币</span>
            </div>
          </div>
          <div className="chart-toolbar">
            <div className="period-tabs" role="tablist" aria-label={snapshotOnly ? "行情" : "K线周期"}>
              {snapshotOnly ? <button role="tab" aria-selected="true" className="active">最新行情</button> : PERIODS.map(([key, label], i) => (
                <React.Fragment key={key}>
                  {i === 5 && <span className="toolbar-separator" />}
                  <button
                    role="tab"
                    aria-selected={period === key}
                    disabled={!selected.available || (i >= 5 && !selected.minutes)}
                    title={i >= 5 && !selected.minutes ? "该指数当前仅提供日线及以上周期" : undefined}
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
                disabled={snapshotOnly}
                title={snapshotOnly ? "历史数据不足，暂不计算技术指标" : undefined}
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
                disabled={!activeData || loading || snapshotOnly}
                onClick={exportCSV}
              >
                <Download size={17} />
              </button>
              <button
                className={`icon-button ${loading ? "is-loading" : ""}`}
                title="刷新行情"
                aria-label="刷新行情"
                disabled={loading || !selected.available}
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
          {!snapshotOnly && <div className="candle-info">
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
          </div>}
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
            {activeData?.meta.data_kind === "snapshot" ? (
              <div className="chart-empty">
                <Activity size={42} strokeWidth={1.2} />
                <h3>最新指数行情已接入</h3>
                <p>{activeData.meta.coverage_note}</p>
                <p>价格指数 {selected.code} · 全收益指数 {selected.total_return_code}</p>
                <a className="primary" href={selected.source_url} target="_blank" rel="noreferrer">查看官方指数</a>
              </div>
            ) : activeData ? (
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
                <h3>{!selected.available ? "标普红利低波50 · 行情待接入" : loading ? `正在获取${selected.name}行情` : "暂时无法显示行情"}</h3>
                <p>
                  {!selected.available ? selected.unavailable_reason : loading
                    ? snapshotOnly ? "正在获取指数最新点位与涨跌幅" : "正在加载历史 K 线并计算技术指标"
                    : "检查行情服务连接后，点击刷新重试。"}
                </p>
                {!selected.available && <><p>价格指数 {selected.code} · 全收益指数 {selected.total_return_code}</p>
                  <a className="primary" href={selected.source_url} target="_blank" rel="noreferrer">查看官方指数</a></>}
                {!loading && selected.available && (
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
          {!snapshotOnly && <div className="chart-bottom">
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
          </div>}
          <footer className="data-footer">
            <span className="source">
              <span
                className={`status-dot ${activeData?.meta.cache_status === "stale" ? "stale" : ""}`}
              />
              {activeData?.meta.source ?? (snapshotOnly ? "Yahoo Finance · 标普指数" : selected.available ? "AKShare 行情服务" : selected.publisher)}
              {activeData?.meta.cache_status === "stale" && " · 历史缓存"}
            </span>
            <span>
              {activeData
                ? `获取时间 ${activeData.meta.fetched_at.slice(0, 19).replace("T", " ")} · ${snapshotOnly ? "仅最新行情" : `${activeData.bars.length.toLocaleString()} 根 K 线`}`
                : selected.available ? "等待行情数据" : "该指数尚未接入行情数据"}
            </span>
            {!snapshotOnly && <span className="footer-hint">滚轮缩放 · 拖动平移</span>}
          </footer>
        </section>
        <div className="page-footer">
          <span>数据用于个人研究 · 行情可能延迟</span>
          <a href="/credits.html">开源声明</a>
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
