import { calculateKdj, KDJ_LINES } from "./kdj";
import { historyStart } from "./historyWindow";
import { alignDividends } from "./dividends";
import { calculateBias, BIAS_COLORS, periodLabel } from "./bias";
import { calculateUnderwaterMacdStrategy, strategySignalLabel } from "./strategies";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  createChart,
  CandlestickSeries,
  LineSeries,
  HistogramSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  type IChartApi,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { type Market, type Settings, type Bar, type Dividends, number, compact } from "./types";

const red = "#ff3b30",
  green = "#00b38a",
  lightGreen = "#86d4c4",
  blue = "#557aff",
  orange = "#ffab00",
  pink = "#ff68c2";
const emaLines = [
  { key: "ema1", color: blue },
  { key: "ema2", color: orange },
  { key: "ema3", color: pink },
  { key: "ema4", color: "#169b9b" },
  { key: "ema5", color: "#9061c2" },
] as const;
const toTime = (t: string): Time =>
  t.length === 10
    ? t
    : ((Date.parse(t.replace(" ", "T") + "Z") / 1000) as UTCTimestamp);
function defaultRange(data: Market) {
  const last = data.bars.at(-1);
  if (!last) return { from: 0, to: 1 };
  const first = historyStart(data.bars, 1);
  return { from: data.period === "1" ? 0 : Math.max(0, first), to: data.bars.length - 1 + 5 };
}

export function Chart({
  data: sourceData,
  settings,
  reset,
  onHover,
  dividends,
  dividendLoading,
}: {
  data: Market;
  settings: Settings;
  reset: number;
  onHover: (bar: Bar | null) => void;
  dividends: Dividends | null;
  dividendLoading: boolean;
}) {
  const start = useMemo(() => historyStart(sourceData.bars, 10), [sourceData]);
  const data = useMemo(() => ({ ...sourceData, bars: sourceData.bars.slice(start) }), [sourceData, start]);
  const host = useRef<HTMLDivElement>(null);
  const paneHeights = useRef<Record<string, number>>({});
  const chartRef = useRef<IChartApi | null>(null);
  const [current, setCurrent] = useState<Bar>(data.bars.at(-1)!);
  const [tops, setTops] = useState({ volume: 0, macd: 0, kdj: 0, bias: 0, strategy: 0, dy: 0 });
  const dividendPoints = useMemo(() => alignDividends(data.bars, dividends?.rows ?? [], data.period, dividends?.frequency), [data, dividends]);
  const currentDividend = dividendPoints[data.bars.findIndex((bar) => bar.time === current.time)];
  // Loading a fundamental series must not reset the user's current zoom.
  const retainedRange = useRef<{ data: Market; range: { from: number; to: number } | null } | null>(null);
  const hoverRef = useRef(onHover);
  hoverRef.current = onHover;
  const kdjKey = settings.kdj.join(",");
  const kdjPoints = useMemo(() => calculateKdj(sourceData.bars, settings.kdj).slice(start), [sourceData, start, kdjKey]);
  const biasKey = settings.bias.join(",");
  const biasLines = useMemo(() => settings.bias.map((period, index) => ({
    period, color: BIAS_COLORS[index % BIAS_COLORS.length],
    values: calculateBias(sourceData.bars.map((bar) => bar.close), period).slice(start),
  })), [sourceData, start, biasKey]);
  const strategyParameters = settings.strategyParameters.underwaterMacd;
  const strategyParametersKey = JSON.stringify(strategyParameters);
  const strategySignals = useMemo(
    () => calculateUnderwaterMacdStrategy(sourceData.bars, strategyParameters).slice(start),
    [sourceData, start, strategyParametersKey],
  );
  const currentIndex = data.bars.findIndex((bar) => bar.time === current.time);
  const active = settings.enabled;
  const activeStrategies = settings.strategies;
  const isIntraday = data.period === "1";
  const closeOnly = data.meta.data_kind === "close_only";
  const showDividends = active.includes("DY") && !/^\d/.test(data.period);
  const showVolume = active.includes("VOL") && data.bars.some((bar) => bar.volume != null);
  const orderKey = settings.paneOrder.join(",");
  const strategyKey = `${activeStrategies.join(",")}:${strategyParametersKey}`;
  const visiblePanes = settings.paneOrder.filter((key) => {
    if (key === "DY") return showDividends;
    if (key === "VOL") return showVolume;
    if (key === "UNDERWATER_MACD") return data.period === "day" && activeStrategies.includes(key);
    return !isIntraday && active.includes(key);
  });
  const paneNames = ["price", ...visiblePanes.map((key) => key === "VOL" ? "volume" : key.toLowerCase())];
  const defaultHeights: Record<string, number> = { price: 440, volume: 160, macd: 200, kdj: 260, bias: 200, underwater_macd: 170, dy: 200 };
  const chartHeight = paneNames.reduce((sum, name) => sum + defaultHeights[name], 32);
  useEffect(() => {
    if (!host.current) return;
    const bars = data.bars;
    setCurrent(bars.at(-1)!);
    const chart = createChart(host.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "#ffffff" },
        textColor: "#222222",
        fontFamily: 'Arial, "Microsoft YaHei", "PingFang SC", sans-serif',
        fontSize: 11,
        attributionLogo: false,
        panes: {
          separatorColor: "#eeeeee",
          separatorHoverColor: "#b6b6b6",
          enableResize: true,
        },
      },
      // The chart consumes wheel zoom only inside its canvas; outside it the page scrolls.
      // Keep vertical touch swipes available for page navigation.
      handleScroll: { mouseWheel: false, vertTouchDrag: false },
      handleScale: { mouseWheel: true },
      grid: {
        vertLines: { color: "#f3f3f3" },
        horzLines: { color: "#f3f3f3" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: "#929ba9",
          style: LineStyle.Dashed,
          labelBackgroundColor: "#111111",
        },
        horzLine: {
          color: "#929ba9",
          style: LineStyle.Dashed,
          labelBackgroundColor: "#111111",
        },
      },
      rightPriceScale: {
        borderVisible: false,
        minimumWidth: 82,
        scaleMargins: { top: 0.13, bottom: 0.07 },
      },
      timeScale: {
        borderColor: "#eeeeee",
        timeVisible: data.period.match(/^\d/) != null,
        secondsVisible: false,
        rightOffset: 8,
        lockVisibleTimeRangeOnResize: true,
        barSpacing: 7,
        minBarSpacing: 0.01,
        fixLeftEdge: true,
        fixRightEdge: true,
      },
      localization: {
        locale: "zh-CN",
        timeFormatter: (time: Time) =>
          typeof time === "number"
            ? new Date(time * 1000).toISOString().replace("T", " ").slice(0, 16)
            : typeof time === "string"
              ? time
              : `${time.year}-${time.month}-${time.day}`,
      },
    });
    chartRef.current = chart;
    if (isIntraday || closeOnly) {
      const price = chart.addSeries(LineSeries, {
        color: "#3478f6",
        lineWidth: 2,
        priceLineColor: "#8a9aab",
        priceLineStyle: LineStyle.Dashed,
        lastValueVisible: true,
        crosshairMarkerVisible: true,
        crosshairMarkerRadius: 3,
      });
      price.setData(
        bars.map((bar) => ({ time: toTime(bar.time), value: bar.close })),
      );
    } else {
      const candle = chart.addSeries(CandlestickSeries, {
        upColor: red,
        downColor: green,
        borderVisible: false,
        wickUpColor: red,
        wickDownColor: green,
        priceLineColor: "#8a9aab",
        priceLineStyle: LineStyle.Dashed,
        lastValueVisible: true,
      });
      candle.setData(
        bars
          .filter(
            (b): b is Bar & { open: number; high: number; low: number } =>
              b.open != null && b.high != null && b.low != null,
          )
          .map((b) => ({ ...b, time: toTime(b.time) })),
      );
    }
    function line(key: keyof Bar, color: string, pane = 0, dashed = false) {
      const series = chart.addSeries(
        LineSeries,
        {
          color,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
          lineStyle: dashed ? LineStyle.Dashed : LineStyle.Solid,
        },
        pane,
      );
      series.setData(
        bars
          .filter((b) => b[key] != null)
          .map((b) => ({ time: toTime(b.time), value: b[key] as number })),
      );
    }
    if (!isIntraday && active.includes("BOLL")) {
      line("boll_upper", blue);
      line("boll_mid", "#ffab00", 0, true);
      line("boll_lower", pink);
    }
    if (!isIntraday && active.includes("EMA")) {
      emaLines.forEach(({ key, color }) => line(key, color));
    }
    let volumePane = -1,
      macdPane = -1,
      kdjPane = -1,
      biasPane = -1,
      strategyPane = -1,
      dividendPane = -1,
      next = 1;
    for (const paneKey of visiblePanes) {
    if (paneKey === "DY") {
      dividendPane = next++;
      // Separate segments prevent the chart library from connecting across gaps.
      const segments: { time: Time; value: number }[][] = [[]];
      bars.forEach((bar, index) => {
        const point = dividendPoints[index];
        if (point) segments.at(-1)!.push({ time: toTime(bar.time), value: point.value! });
        else if (segments.at(-1)!.length) segments.push([]);
      });
      const populated = segments.filter((segment) => segment.length > 0);
      for (const segment of populated.length ? populated : [[]]) {
        const series = chart.addSeries(LineSeries, {
          color: blue, lineWidth: 1,
          // Only isolated observations need a dot; daily history is a plain line.
          pointMarkersVisible: segment.length === 1 || dividends?.frequency !== "daily",
          pointMarkersRadius: 2,
          lineVisible: dividends?.frequency === "daily",
          priceLineVisible: false, lastValueVisible: false,
          priceFormat: { type: "custom", formatter: (value: number) => `${value.toFixed(2)}%`, minMove: 0.01 },
        }, dividendPane);
        series.setData(segment.length ? segment : bars.map((bar) => ({ time: toTime(bar.time) })));
        series.priceScale().applyOptions({ scaleMargins: { top: 0.22, bottom: 0.08 } });
      }
    }
    if (paneKey === "VOL") {
      volumePane = next++;
      const vol = chart.addSeries(
        HistogramSeries,
        {
          priceFormat: { type: "custom", formatter: compact },
          priceLineVisible: false,
          lastValueVisible: false,
        },
        volumePane,
      );
      vol.setData(
        bars.map((b, index) => b.volume == null ? { time: toTime(b.time) } : ({
          time: toTime(b.time),
          value: b.volume,
          color: b.open != null
            ? b.close >= b.open ? red : green
            : index === 0 || b.close >= bars[index - 1].close ? red : green,
        })),
      );
      vol
        .priceScale()
        .applyOptions({ scaleMargins: { top: 0.3, bottom: 0.03 } });
    }
    if (paneKey === "MACD") {
      macdPane = next++;
      const macd = chart.addSeries(
        HistogramSeries,
        { priceLineVisible: false, lastValueVisible: false },
        macdPane,
      );
      macd.setData(
        bars.map((b, i) => ({
          time: toTime(b.time),
          value: b.macd,
          color:
            b.macd >= 0
              ? i && b.macd < bars[i - 1].macd
                ? "#f7a0a0"
                : red
              : i && b.macd > bars[i - 1].macd
                ? "#86d4c4"
                : green,
        })),
      );
      line("dif", blue, macdPane);
      line("dea", orange, macdPane);
      macd
        .priceScale()
        .applyOptions({ scaleMargins: { top: 0.22, bottom: 0.08 } });
      macd.createPriceLine({
        price: 0,
        color: "#d9dee6",
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: false,
      });
    }
    if (paneKey === "KDJ") {
      kdjPane = next++;
      KDJ_LINES.forEach(({ key, color }) => {
        const series = chart.addSeries(LineSeries, {
          color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false,
          crosshairMarkerVisible: false,
          priceFormat: { type: "price", precision: 2, minMove: 0.01 },
        }, kdjPane);
        series.setData(bars.map((bar, index) => kdjPoints[index] == null
          ? { time: toTime(bar.time) }
          : { time: toTime(bar.time), value: kdjPoints[index]![key] }));
        series.priceScale().applyOptions({ scaleMargins: { top: 0.16, bottom: 0.08 } });
      });
    }
    if (paneKey === "BIAS") {
      biasPane = next++;
      // A zero series keeps the baseline visible even during warm-up.
      const baseline = chart.addSeries(LineSeries, {
        color: "#b5bdc8", lineWidth: 1, lineStyle: LineStyle.Dashed,
        priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        priceFormat: { type: "custom", formatter: (value: number) => `${value.toFixed(2)}%`, minMove: 0.01 },
      }, biasPane);
      baseline.setData(bars.map((bar) => ({ time: toTime(bar.time), value: 0 })));
      baseline.priceScale().applyOptions({ scaleMargins: { top: 0.3, bottom: 0.1 } });
      biasLines.forEach(({ color, values }) => {
        const series = chart.addSeries(LineSeries, {
          color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false,
          priceFormat: { type: "custom", formatter: (value: number) => `${value.toFixed(2)}%`, minMove: 0.01 },
        }, biasPane);
        series.setData(bars.map((bar, index) => values[index] == null
          ? { time: toTime(bar.time) }
          : { time: toTime(bar.time), value: values[index]! }));
      });
    }
    if (paneKey === "UNDERWATER_MACD") {
      strategyPane = next++;
      const baseline = chart.addSeries(LineSeries, {
        color: "#c8d0dc", lineWidth: 1, lineStyle: LineStyle.Dashed,
        priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        priceFormat: { type: "custom", formatter: (value: number) => strategySignalLabel(value > 0 ? 1 : value < 0 ? -1 : 0), minMove: 1 },
      }, strategyPane);
      baseline.setData(bars.map((bar) => ({ time: toTime(bar.time), value: 0 })));
      const signals = chart.addSeries(HistogramSeries, {
        priceLineVisible: false,
        lastValueVisible: false,
        priceFormat: { type: "custom", formatter: (value: number) => strategySignalLabel(value > 0 ? 1 : -1), minMove: 1 },
      }, strategyPane);
      signals.setData(bars.map((bar, index) => strategySignals[index] === 0
        ? { time: toTime(bar.time) }
        : {
            time: toTime(bar.time),
            value: strategySignals[index] === 1 ? 1 : -1,
            color: strategySignals[index] === 1 ? red : strategySignals[index] === -2 ? lightGreen : green,
          }));
      signals.priceScale().applyOptions({ scaleMargins: { top: 0.22, bottom: 0.22 } });
    }
    }
    const lookup = new Map(bars.map((b) => [toTime(b.time), b]));
    chart.subscribeCrosshairMove((param) => {
      const bar = param.time ? lookup.get(param.time) : undefined;
      setCurrent(bar ?? bars.at(-1)!);
      hoverRef.current(bar ?? null);
    });
    const panes = chart.panes();
    panes.forEach((pane, index) => {
      const name = paneNames[index];
      pane.setStretchFactor(paneHeights.current[name] ?? defaultHeights[name]);
    });
    function positionLegends() {
      if (!host.current) return;
      const origin = host.current.getBoundingClientRect().top;
      setTops({
        kdj: kdjPane >= 0 ? (panes[kdjPane].getHTMLElement()?.getBoundingClientRect().top ?? origin) - origin : 0,
        dy: dividendPane >= 0 ? (panes[dividendPane].getHTMLElement()?.getBoundingClientRect().top ?? origin) - origin : 0,
        bias: biasPane >= 0 ? (panes[biasPane].getHTMLElement()?.getBoundingClientRect().top ?? origin) - origin : 0,
        strategy: strategyPane >= 0 ? (panes[strategyPane].getHTMLElement()?.getBoundingClientRect().top ?? origin) - origin : 0,
        volume:
          volumePane >= 0
            ? (panes[volumePane].getHTMLElement()?.getBoundingClientRect()
                .top ?? origin) - origin
            : 0,
        macd:
          macdPane >= 0
            ? (panes[macdPane].getHTMLElement()?.getBoundingClientRect().top ??
                origin) - origin
            : 0,
      });
    }
    const observer = new ResizeObserver(positionLegends);
    panes.forEach((pane) => {
      const element = pane.getHTMLElement();
      if (element) observer.observe(element);
    });
    // The library can finish laying out the adjacent pane after its resize event.
    let legendFrame = 0;
    const finishResize = () => {
      cancelAnimationFrame(legendFrame);
      legendFrame = requestAnimationFrame(positionLegends);
    };
    window.addEventListener("mouseup", finishResize);
    window.addEventListener("pointerup", finishResize);
    window.addEventListener("touchend", finishResize);
    positionLegends();
    chart.timeScale().setVisibleLogicalRange(retainedRange.current?.data === data && retainedRange.current.range ? retainedRange.current.range : defaultRange(data));
    return () => {
      retainedRange.current = { data, range: chart.timeScale().getVisibleLogicalRange() };
      panes.forEach((pane, index) => {
        paneHeights.current[paneNames[index]] = pane.getHeight();
      });
      cancelAnimationFrame(legendFrame);
      window.removeEventListener("mouseup", finishResize);
      window.removeEventListener("pointerup", finishResize);
      window.removeEventListener("touchend", finishResize);
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [data, active.join(","), biasKey, kdjKey, orderKey, strategyKey, dividendPoints]);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.timeScale().setVisibleLogicalRange(defaultRange(data));
  }, [reset, data, active.join(","), biasKey, kdjKey, orderKey, strategyKey]);
  return (
    <div className="chart-wrap" style={{ height: chartHeight }}>
      <div ref={host} className="chart-canvas" data-testid="market-chart" />
      {showDividends && (
        <div className="chart-legend" style={{ top: tops.dy + 8 }} data-testid="dividend-legend">
          <b>DY {dividends?.provider?.endsWith("_derived") && <i>(推算)</i>}</b>
          <span style={{ color: blue }}>
            {currentDividend ? `${currentDividend.approximate ? "约" : ""}${number(currentDividend.value)}%` : "—"}
          </span>
          <i>{dividends?.provider?.endsWith("_derived") ? "分红收益率" : "股息率"}</i>
          {dividendLoading ? <i>加载中</i>
            : dividends?.status === "stale" ? <i>缓存</i>
            : dividends?.delayed ? <i>历史</i>
            : dividends?.status === "error" || dividends?.status === "unavailable" ? <i>暂无数据</i> : null}
        </div>
      )}
      <div className="chart-legend price-legend">
        {!isIntraday && active.includes("BOLL") && (
          <div>
            <b>
              BOLL <i>({settings.boll.join(", ")})</i>
            </b>
            <span style={{ color: blue }}>UP {number(current.boll_upper)}</span>
            <span style={{ color: "#ffab00" }}>
              MID {number(current.boll_mid)}
            </span>
            <span style={{ color: pink }}>DN {number(current.boll_lower)}</span>
          </div>
        )}
        {!isIntraday && active.includes("EMA") && (
          <div className="ema-legend">
            <b>EMA</b>
            {emaLines.map(({ key, color }, index) => (
              <span key={key} style={{ color }}>
                {settings.ema[index]} : {number(current[key])}
              </span>
            ))}
          </div>
        )}
      </div>
      {!isIntraday && active.includes("KDJ") && (
        <div className="chart-legend" style={{ top: tops.kdj + 8 }} data-testid="kdj-legend">
          <b>KDJ <i>({settings.kdj.join(", ")})</i></b>
          {KDJ_LINES.map(({ key, color }) => (
            <span key={key} style={{ color }}>{key.toUpperCase()} : {number(kdjPoints[currentIndex]?.[key])}</span>
          ))}
          {closeOnly && <i>缺少最高价、最低价，暂无数据</i>}
        </div>
      )}
      {!isIntraday && active.includes("BIAS") && (
        <div className="chart-legend bias-legend" style={{ top: tops.bias + 8 }}>
          <b>BIAS</b>
          {biasLines.map(({ period, color, values }) => (
            <span key={period} style={{ color }}>
              {periodLabel(period, data.period)} : {values[currentIndex] == null ? "—" : `${number(values[currentIndex])}%`}
            </span>
          ))}
        </div>
      )}
      {showVolume && (
        <div className="chart-legend" style={{ top: tops.volume + 8 }}>
          <b>VOL</b>
          <span style={{ color: current.open == null || current.close >= current.open ? red : green }}>
            {compact(current.volume)}{current.volume == null ? "" : data.meta.volume_unit ?? "手"}
          </span>
          <i>成交量</i>
        </div>
      )}
      {!isIntraday && active.includes("MACD") && (
        <div className="chart-legend" style={{ top: tops.macd + 8 }}>
          <b>
            MACD <i>({settings.macd.join(", ")})</i>
          </b>
          <span style={{ color: blue }}>DIF {number(current.dif)}</span>
          <span style={{ color: orange }}>DEA {number(current.dea)}</span>
          <span style={{ color: current.macd >= 0 ? red : green }}>
            MACD {number(current.macd)}
          </span>
        </div>
      )}
      {data.period === "day" && activeStrategies.includes("UNDERWATER_MACD") && (
        <div className="chart-legend strategy-legend" style={{ top: tops.strategy + 8 }}>
          <b>水下动能衰减 <i>A{strategyParameters.volumePercentile} / B{strategyParameters.lightGreenDays} / C{strategyParameters.difPercentileEnabled ? strategyParameters.difPercentile : "关"} / D{strategyParameters.stopLossPercent}</i></b>
          <span className={`signal-status signal-${strategySignals[currentIndex] === 1 ? "buy" : strategySignals[currentIndex] === -2 ? "stop" : strategySignals[currentIndex] === -1 ? "sell" : "wait"}`}>
            {strategySignalLabel(strategySignals[currentIndex] ?? 0)}
          </span>
          <i>红柱 = 买入，绿柱 = 趋势卖出，浅绿 = 止损卖出</i>
        </div>
      )}
    </div>
  );
}
