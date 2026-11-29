import { useEffect, useRef, useState } from "react";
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
import { type Market, type Settings, type Bar, number, compact } from "./types";

const red = "#f04445",
  green = "#00a887",
  blue = "#557aff",
  orange = "#f3a734",
  pink = "#e67db4";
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
export function Chart({
  data,
  settings,
  range,
  reset,
  onHover,
}: {
  data: Market;
  settings: Settings;
  range: number;
  reset: number;
  onHover: (bar: Bar | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [current, setCurrent] = useState<Bar>(data.bars.at(-1)!);
  const [tops, setTops] = useState({ volume: 0, macd: 0 });
  const hoverRef = useRef(onHover);
  hoverRef.current = onHover;
  const active = settings.enabled;
  const isIntraday = data.period === "1";
  const showVolume = active.includes("VOL") && data.bars.some((bar) => bar.volume != null);
  useEffect(() => {
    if (!host.current) return;
    const bars = data.bars;
    setCurrent(bars.at(-1)!);
    const chart = createChart(host.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "#ffffff" },
        textColor: "#84909e",
        fontFamily: 'Inter, "Noto Sans SC", Arial, sans-serif',
        fontSize: 11,
        attributionLogo: false,
        panes: {
          separatorColor: "#e9edf2",
          separatorHoverColor: "#dce3ec",
          enableResize: false,
        },
      },
      grid: {
        vertLines: { color: "#f0f2f5" },
        horzLines: { color: "#f0f2f5" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: "#929ba9",
          style: LineStyle.Dashed,
          labelBackgroundColor: "#445469",
        },
        horzLine: {
          color: "#929ba9",
          style: LineStyle.Dashed,
          labelBackgroundColor: "#445469",
        },
      },
      rightPriceScale: {
        borderVisible: false,
        minimumWidth: 82,
        scaleMargins: { top: 0.13, bottom: 0.07 },
      },
      timeScale: {
        borderColor: "#edf0f4",
        timeVisible: data.period.match(/^\d/) != null,
        secondsVisible: false,
        rightOffset: 8,
        lockVisibleTimeRangeOnResize: true,
        barSpacing: 7,
        minBarSpacing: 2,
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
    if (isIntraday) {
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
      candle.setData(bars.map((b) => ({ ...b, time: toTime(b.time) })));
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
      line("boll_mid", "#9aaafa", 0, true);
      line("boll_lower", pink);
    }
    if (!isIntraday && active.includes("EMA")) {
      emaLines.forEach(({ key, color }) => line(key, color));
    }
    let volumePane = -1,
      macdPane = -1,
      next = 1;
    if (showVolume) {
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
        bars.map((b) => b.volume == null ? { time: toTime(b.time) } : ({
          time: toTime(b.time),
          value: b.volume,
          color: b.close >= b.open ? red : green,
        })),
      );
      vol
        .priceScale()
        .applyOptions({ scaleMargins: { top: 0.3, bottom: 0.03 } });
    }
    if (!isIntraday && active.includes("MACD")) {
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
    const lookup = new Map(bars.map((b) => [toTime(b.time), b]));
    chart.subscribeCrosshairMove((param) => {
      const bar = param.time ? lookup.get(param.time) : undefined;
      setCurrent(bar ?? bars.at(-1)!);
      hoverRef.current(bar ?? null);
    });
    const panes = chart.panes();
    panes[0].setStretchFactor(
      0.6 + (volumePane < 0 ? 0.135 : 0) + (macdPane < 0 ? 0.265 : 0),
    );
    if (volumePane >= 0) panes[volumePane].setStretchFactor(0.135);
    if (macdPane >= 0) panes[macdPane].setStretchFactor(0.265);
    function positionLegends() {
      if (!host.current) return;
      const origin = host.current.getBoundingClientRect().top;
      setTops({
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
    positionLegends();
    chart
      .timeScale()
      .setVisibleLogicalRange({
        from: isIntraday ? 0 : Math.max(0, bars.length - 240),
        to: bars.length + 5,
      });
    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [data, active.join(",")]);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const total = data.bars.length;
    chart
      .timeScale()
      .setVisibleLogicalRange({
        from:
          isIntraday || range === 0 ? 0 : Math.max(0, total - range),
        to: total + 5,
      });
  }, [range, reset, data, active.join(",")]);
  return (
    <div className="chart-wrap">
      <div ref={host} className="chart-canvas" data-testid="market-chart" />
      <div className="chart-legend price-legend">
        {!isIntraday && active.includes("BOLL") && (
          <div>
            <b>
              BOLL <i>({settings.boll.join(", ")})</i>
            </b>
            <span style={{ color: blue }}>UP {number(current.boll_upper)}</span>
            <span style={{ color: "#92a1ce" }}>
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
      {showVolume && (
        <div className="chart-legend" style={{ top: tops.volume + 8 }}>
          <b>VOL</b>
          <span style={{ color: current.close >= current.open ? red : green }}>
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
    </div>
  );
}
