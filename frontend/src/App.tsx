import { useMarket } from "./useMarket";
import { useDividends } from "./useDividends";
import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  ChevronDown,
  SlidersHorizontal,
  RefreshCw,
  Maximize2,
  Minimize2,
  Download,
  Crosshair,
  AlertCircle,
  RotateCcw,
  CandlestickChart,
  Route,
  ScanSearch,
  Layers3,
} from "lucide-react";
import { Chart } from "./Chart";
import { Indicators } from "./Indicators";
import { Strategies } from "./StrategySettings";
import { StrategyScanner } from "./StrategyScanner";
import { ChartLayout } from "./ChartLayout";
import { IndexSelector } from "./IndexSelector";
import { INDEXES, MARKETS, type Instrument } from "./instruments";
import { QuotePanel } from "./QuotePanel";
import { initialSettings } from "./settings";
import { exportMarketCSV } from "./exportCSV";
import { PERIODS, type Settings, number } from "./types";
export function App() {
  const [settings, setSettings] = useState<Settings>(initialSettings);
  const {
    selected,
    selectIndex: selectMarketIndex,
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
    refresh: refreshMarket,
  } = useMarket(settings);
  const [dividendRevision, setDividendRevision] = useState(0);
  const { dividends, dividendLoading } = useDividends(selected.symbol, settings.enabled.includes("DY"), dividendRevision);
  const refresh = () => {
    refreshMarket();
    setDividendRevision((value) => value + 1);
  };
  const [modal, setModal] = useState<"indicators" | "strategies" | "scanner" | "layout" | null>(null);
  const [reset, setReset] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const workspace = useRef<HTMLElement>(null);
  useEffect(() => {
    document.title = `${selected.name} · 指数研究台`;
  }, [selected.name]);
  useEffect(() => {
    const listener = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", listener);
    return () => document.removeEventListener("fullscreenchange", listener);
  }, []);
  const selectIndex = (item: Instrument) => {
    if (item.symbol === selected.symbol) return;
    selectMarketIndex(item);
    setReset((value) => value + 1);
  };
  const usMarket = selected.market === "美国市场";
  const volumeUnit = activeData?.meta.volume_unit ?? (usMarket ? "股" : "手");
  const amountUnit = activeData?.meta.amount_unit ?? (usMarket ? "美元" : "元");
  const apply = (s: Settings) => {
    setSettings(s);
    try {
      localStorage.setItem("index-studio-settings", JSON.stringify(s));
    } catch {}
    setModal(null);
  };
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
            指数研究台
          </span>
        </a>
        <div className="header-divider" />
        <div className="market-controls" role="group" aria-label="市场与指数选择">
          <label className="market-selector">
            <select
              aria-label="选择市场"
              value={selected.market}
              onChange={(event) => {
                const market = event.target.value;
                const item =
                  marketSelections.current[market] ??
                  INDEXES.find((index) => index.market === market);
                if (item) selectIndex(item);
              }}
            >
              {MARKETS.map((market) => (
                <option key={market} value={market}>
                  {market}
                </option>
              ))}
            </select>
            <ChevronDown size={13} aria-hidden="true" />
          </label>
          <IndexSelector
            key={selected.market}
            selected={selected}
            onSelect={selectIndex}
          />
        </div>
        <button
          className="header-scan-button"
          title="扫描全部指数的最新日 K 策略信号"
          onClick={() => setModal("scanner")}
        >
          <ScanSearch size={15} />
          全市场扫描
        </button>
      </header>
      <main>
        <section className="market-workspace" ref={workspace}>
          <QuotePanel
            selected={selected}
            quote={quote}
            snapshotOnly={snapshotOnly}
            loading={loading}
            usMarket={usMarket}
            volumeUnit={volumeUnit}
            amountUnit={amountUnit}
          />
          <div className="chart-toolbar">
            <div
              className="period-tabs"
              role="tablist"
              aria-label={snapshotOnly ? "行情" : "K线周期"}
            >
              {snapshotOnly ? (
                <button role="tab" aria-selected="true" className="active">
                  最新行情
                </button>
              ) : (
                PERIODS.map(([key, label]) => (
                  <React.Fragment key={key}>
                    {key === "60" && <span className="toolbar-separator" />}
                    <button
                      role="tab"
                      aria-selected={period === key}
                      disabled={
                        !selected.available ||
                        (/^\d/.test(key) && !selected.minutes)
                      }
                      title={
                        /^\d/.test(key) && !selected.minutes
                          ? "该指数当前仅提供日线及以上周期"
                          : undefined
                      }
                      onClick={() => setPeriod(key)}
                      className={period === key ? "active" : ""}
                    >
                      {label}
                    </button>
                  </React.Fragment>
                ))
              )}
            </div>
            <div className="chart-tools">
              <button
                className="indicator-button"
                disabled={snapshotOnly || period === "1"}
                title={
                  snapshotOnly
                    ? "历史数据不足，暂不计算技术指标"
                    : period === "1"
                      ? "分时图仅显示价格与成交量"
                      : undefined
                }
                onClick={() => setModal("indicators")}
              >
                <SlidersHorizontal size={15} />
                指标<span>{settings.enabled.length}</span>
              </button>
              <button
                className="indicator-button strategy-button"
                disabled={snapshotOnly || period === "1"}
                title={
                  snapshotOnly
                    ? "历史数据不足，暂不运行交易策略"
                    : period === "1"
                      ? "分时图暂不运行交易策略"
                      : "选择并配置买卖策略"
                }
                onClick={() => setModal("strategies")}
              >
                <Route size={15} />
                策略<span>{settings.strategies.length}</span>
              </button>
              <button
                className="indicator-button layout-button"
                disabled={snapshotOnly || period === "1"}
                title="管理主图内容与副图顺序"
                onClick={() => setModal("layout")}
              >
                <Layers3 size={15} />
                图表布局
              </button>
              <span className="toolbar-separator" />
              <button
                className="icon-button"
                title="导出当前周期数据 CSV"
                aria-label="导出 CSV"
                disabled={!activeData || loading || snapshotOnly}
                onClick={() => {
                  if (activeData && !snapshotOnly)
                    exportMarketCSV(activeData, selected, period);
                }}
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
          {!snapshotOnly && (
            <div className="candle-info">
              <CandlestickChart size={14} />
              <strong>{current?.time ?? "—"}</strong>
              <span>
                开{" "}
                <b
                  className={
                    current?.open == null
                      ? ""
                      : current.close >= current.open
                        ? "up"
                        : "down"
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
                  {period === "1" ? "价" : "收"}{" "}
                <b
                  className={
                    current?.open == null
                      ? ""
                      : current.close >= current.open
                        ? "up"
                        : "down"
                  }
                >
                  {number(current?.close)}
                </b>
              </span>
              <span className="hover-hint">
                <Crosshair size={12} />
                {hover ? "十字光标已联动" : "最多查看近10年 · 图内滚轮缩放 · 图外滚轮滚动"}
              </span>
            </div>
          )}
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
                <p>
                  价格指数 {selected.code} · 全收益指数{" "}
                  {selected.total_return_code}
                </p>
                <a
                  className="primary"
                  href={selected.source_url}
                  target="_blank"
                  rel="noreferrer"
                >
                  查看官方指数
                </a>
              </div>
            ) : activeData ? (
              <Chart
                data={activeData}
                dividends={dividends}
                dividendLoading={dividendLoading}
                settings={{
                  ...settings,
                  boll: activeData.parameters.boll as Settings["boll"],
                  ema: activeData.parameters.ema as Settings["ema"],
                  macd: activeData.parameters.macd as Settings["macd"],
                }}
                reset={reset}
                onHover={setHover}
              />
            ) : (
              <div className="chart-empty">
                <BarChart3 size={42} strokeWidth={1.2} />
                <h3>
                  {!selected.available
                    ? "标普红利低波50 · 行情待接入"
                    : loading
                      ? `正在获取${selected.name}行情`
                      : "暂时无法显示行情"}
                </h3>
                <p>
                  {!selected.available
                    ? selected.unavailable_reason
                    : loading
                      ? snapshotOnly
                        ? "正在获取指数最新点位与涨跌幅"
                        : "正在加载历史 K 线并计算技术指标"
                      : "检查行情服务连接后，点击刷新重试。"}
                </p>
                {!selected.available && (
                  <>
                    <p>
                      价格指数 {selected.code} · 全收益指数{" "}
                      {selected.total_return_code}
                    </p>
                    <a
                      className="primary"
                      href={selected.source_url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      查看官方指数
                    </a>
                  </>
                )}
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
          {!snapshotOnly && (
            <div className="chart-bottom">
              {period === "1" ? (
                <div className="ranges intraday-status">
                  <span>当日分时</span>
                  <b>交易时段每 15 秒自动刷新</b>
                </div>
              ) : period === "day" ? (
                <div className="ranges intraday-status">
                  <span>当日日 K</span>
                  <b>包含盘中数据 · 交易时段每 60 秒刷新 · 策略信号收盘前可能变化</b>
                </div>
              ) : null}
              <button
                className="reset-view"
                onClick={() => setReset((v) => v + 1)}
              >
                <RotateCcw size={13} />
                {period === "1" ? "重置视图" : "恢复近一年"}
              </button>
              <span className="timezone">
                {usMarket ? "美东交易日 · ET" : "UTC+8"}
              </span>
            </div>
          )}
          <footer className="data-footer">
            <span className="source">
              <span
                className={`status-dot ${activeData?.meta.cache_status === "stale" ? "stale" : ""}`}
              />
              {activeData?.meta.source ??
                (usMarket
                  ? "Yahoo Finance · 美国指数"
                  : snapshotOnly
                  ? "Yahoo Finance · 标普指数"
                  : selected.available
                    ? "AKShare 行情服务"
                    : selected.publisher)}
              {activeData?.meta.cache_status === "stale" && " · 历史缓存"}
            </span>
            <span>
              {activeData
                  ? `获取时间 ${activeData.meta.fetched_at.slice(0, 19).replace("T", " ")}（北京时间） · ${snapshotOnly ? "仅最新行情" : period === "1" ? `${activeData.bars.length.toLocaleString()} 个分时点` : activeData.meta.data_kind === "close_only" ? `${activeData.bars.length.toLocaleString()} 个收盘点` : `${activeData.bars.length.toLocaleString()} 根 K 线`}`
                : selected.available
                  ? "等待行情数据"
                  : "该指数尚未接入行情数据"}
            </span>
          </footer>
        </section>
      </main>
      {modal === "indicators" && (
        <Indicators
          period={period}
          settings={settings}
          onClose={() => setModal(null)}
          onApply={apply}
        />
      )}
      {modal === "strategies" && (
        <Strategies
          settings={settings}
          market={dailyData}
          onClose={() => setModal(null)}
          onApply={apply}
        />
      )}
      {modal === "scanner" && (
        <StrategyScanner
          settings={settings}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "layout" && (
        <ChartLayout
          settings={settings}
          onClose={() => setModal(null)}
          onApply={apply}
        />
      )}
    </div>
  );
}
