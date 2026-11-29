import { ArrowUpRight, ArrowDownRight } from "lucide-react";
import type { Instrument } from "./instruments";
import { type Market, number, signed, compact } from "./types";

type QuotePanelProps = {
  selected: Instrument;
  quote: Market["quote"] | undefined;
  snapshotOnly: boolean;
  loading: boolean;
  usMarket: boolean;
  volumeUnit: string;
  amountUnit: string;
};

export function QuotePanel({
  selected,
  quote,
  snapshotOnly,
  loading,
  usMarket,
  volumeUnit,
  amountUnit,
}: QuotePanelProps) {
  const isUp = (quote?.change ?? 0) >= 0;
  return (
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
            (isUp ? <ArrowUpRight size={24} /> : <ArrowDownRight size={24} />)}
        </div>
        <div className="quote-time">
          <span className="status-dot" />
          {quote
            ? snapshotOnly
              ? `${quote.time} 最新行情 · UTC+8`
              : `${quote.time.slice(0, 10)} 日线行情${usMarket ? " · 美东交易日" : ""}`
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
            quote?.open != null &&
            quote.open >= (quote.previous_close ?? quote.open)
              ? "up"
              : "down",
          ],
          ["最高", number(quote?.high), "up"],
          [
            usMarket ? "来源成交量" : "成交量",
            quote?.volume == null ? "—" : `${compact(quote.volume)} ${volumeUnit}`,
            "",
          ],
          ["昨收", number(quote?.previous_close), ""],
          ["最低", number(quote?.low), "down"],
          [
            "成交额",
            quote?.amount == null ? "—" : `${compact(quote.amount)} ${amountUnit}`,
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
        <div>{selected.publisher}</div>
        <span>{selected.category} · 价格指数 · {selected.currency}</span>
      </div>
    </div>
  );
}
