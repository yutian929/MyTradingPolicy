import { useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, Route, ShieldAlert, X } from "lucide-react";
import { fetchMarket } from "./api";
import { INDEXES, type Instrument } from "./instruments";
import {
  evaluateStrategyMarket,
  STRATEGY_SCAN_OPTIONS,
  STRATEGY_SCAN_REGISTRY,
  type StrategyScanResult,
} from "./strategyScan";
import type { Strategy } from "./strategies";
import { number, type Settings } from "./types";

type RowStatus =
  | "pending"
  | "loading"
  | "current"
  | "outdated"
  | "no-data"
  | "failed"
  | "unavailable";

type ScanRow = {
  instrument: Instrument;
  status: RowStatus;
  result: StrategyScanResult | null;
  latestTime: string | null;
};

const SCAN_CONCURRENCY = 4;

function initialRows(): ScanRow[] {
  return INDEXES.map((instrument) => ({
    instrument,
    status: instrument.available ? "pending" : "unavailable",
    result: null,
    latestTime: null,
  }));
}

function statusText(row: ScanRow) {
  if (row.status === "pending") return "等待扫描";
  if (row.status === "loading") return "正在刷新";
  if (row.status === "outdated") return "日 K 未更新";
  if (row.status === "no-data") return "无日 K 数据";
  if (row.status === "failed") return "获取失败";
  if (row.status === "unavailable") return "尚未接入";
  if (row.result?.action === "buy") return "买入点";
  if (row.result?.action === "sell") return "卖出点";
  return "无信号";
}

function statusClass(row: ScanRow) {
  if (row.status !== "current") return row.status;
  return row.result?.action ?? "wait";
}

export function StrategyScanner({
  settings,
  onClose,
}: {
  settings: Settings;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const scanAbort = useRef<AbortController | null>(null);
  const [strategy, setStrategy] = useState<Strategy>(() => STRATEGY_SCAN_OPTIONS[0].value);
  const [rows, setRows] = useState<ScanRow[]>(initialRows);
  const [running, setRunning] = useState(false);
  const [started, setStarted] = useState(false);
  const [finishedAt, setFinishedAt] = useState<number | null>(null);

  useEffect(() => {
    ref.current?.showModal();
    return () => scanAbort.current?.abort();
  }, []);

  const summary = useMemo(() => {
    const completed = rows.filter((row) => !["pending", "loading"].includes(row.status)).length;
    return {
      completed,
      buy: rows.filter((row) => row.result?.action === "buy").length,
      sell: rows.filter((row) => row.result?.action === "sell").length,
      wait: rows.filter((row) => row.status === "current" && row.result?.action === null).length,
      skipped: rows.filter((row) => ["outdated", "no-data", "unavailable"].includes(row.status)).length,
      failed: rows.filter((row) => row.status === "failed").length,
    };
  }, [rows]);

  function updateRow(symbol: string, update: Partial<ScanRow>) {
    setRows((current) => current.map((row) =>
      row.instrument.symbol === symbol ? { ...row, ...update } : row
    ));
  }

  function selectStrategy(next: Strategy) {
    setStrategy(next);
    setRows(initialRows());
    setStarted(false);
    setFinishedAt(null);
  }

  async function scanAll() {
    scanAbort.current?.abort();
    const controller = new AbortController();
    scanAbort.current = controller;
    const instruments = INDEXES.filter((instrument) => instrument.available);
    let cursor = 0;

    setStarted(true);
    setRunning(true);
    setFinishedAt(null);
    setRows(initialRows());

    async function fetchDaily(instrument: Instrument) {
      const request = new AbortController();
      const abort = () => request.abort();
      controller.signal.addEventListener("abort", abort, { once: true });
      const timeout = window.setTimeout(() => request.abort(), 65_000);
      try {
        return await fetchMarket(instrument.symbol, "day", settings, true, request.signal);
      } finally {
        window.clearTimeout(timeout);
        controller.signal.removeEventListener("abort", abort);
      }
    }

    async function worker() {
      while (!controller.signal.aborted) {
        const index = cursor++;
        if (index >= instruments.length) return;
        const instrument = instruments[index];
        updateRow(instrument.symbol, { status: "loading" });
        try {
          const market = await fetchDaily(instrument);
          if (controller.signal.aborted) return;
          const evaluation = evaluateStrategyMarket(
            instrument,
            market,
            strategy,
            settings,
            new Date(),
          );
          if (evaluation.status === "current") {
            updateRow(instrument.symbol, {
              status: "current",
              result: evaluation.result,
              latestTime: evaluation.result.time,
            });
          } else {
            updateRow(instrument.symbol, {
              status: evaluation.reason === "outdated" ? "outdated" : "no-data",
              result: null,
              latestTime: evaluation.latestTime,
            });
          }
        } catch {
          if (controller.signal.aborted) return;
          updateRow(instrument.symbol, { status: "failed", result: null });
        }
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(SCAN_CONCURRENCY, instruments.length) }, () => worker()),
    );
    if (scanAbort.current === controller && !controller.signal.aborted) {
      setRunning(false);
      setFinishedAt(Date.now());
    }
  }

  return (
    <dialog
      ref={ref}
      className="indicator-dialog strategy-scanner-dialog"
      onCancel={onClose}
      onClick={(event) => event.target === ref.current && onClose()}
    >
      <div className="dialog-head strategy-scanner-head">
        <div className="dialog-title-icon strategy-icon"><Route size={20} /></div>
        <div>
          <h2>全市场策略扫描</h2>
          <p>刷新全部指数的日 K，并使用当日最新日 K 计算买入点或卖出点（支持盘中）</p>
        </div>
        <button className="icon-button" aria-label="关闭全市场策略扫描" onClick={onClose}><X size={20} /></button>
      </div>

      <div className="strategy-scanner-controls">
        <label>
          <span>扫描策略</span>
          <select
            value={strategy}
            disabled={running}
            onChange={(event) => selectStrategy(event.target.value as Strategy)}
          >
            {STRATEGY_SCAN_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        <span className="strategy-scanner-parameters">
          {STRATEGY_SCAN_REGISTRY[strategy].parameterSummary(settings)}
        </span>
        <button
          type="button"
          className={`primary strategy-scanner-refresh ${running ? "is-loading" : ""}`}
          disabled={running}
          onClick={scanAll}
        >
          <RefreshCw size={14} />
          {running ? "扫描中" : started ? "刷新全部" : "开始扫描"}
        </button>
      </div>

      <div className="strategy-scanner-summary" aria-live="polite">
        <span>{started ? `${summary.completed}/${rows.length} 已完成` : `共 ${rows.length} 个指数`}</span>
        <b className="buy">买入点 {summary.buy}</b>
        <b className="sell">卖出点 {summary.sell}</b>
        <b>无信号 {summary.wait}</b>
        <b>跳过 {summary.skipped}</b>
        <b>失败 {summary.failed}</b>
        {running && <progress max={rows.length} value={summary.completed} />}
      </div>

      <div className="strategy-scanner-table-wrap">
        <table className="strategy-scanner-table">
          <thead>
            <tr>
              <th>指数</th>
              <th>市场</th>
              <th>最新日 K</th>
              <th>最新点位</th>
              <th>策略判断</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.instrument.symbol}>
                <td>
                  <b>{row.instrument.name}</b>
                  <small>{row.instrument.symbol}</small>
                </td>
                <td>{row.instrument.market.replace("市场", "")}</td>
                <td>{row.latestTime ?? "—"}</td>
                <td>
                  {row.result ? (
                    <span>
                      <b>{number(row.result.close)}</b>
                      {row.result.changePct != null && (
                        <small className={row.result.changePct >= 0 ? "up" : "down"}>
                          {row.result.changePct > 0 ? "+" : ""}{number(row.result.changePct)}%
                        </small>
                      )}
                    </span>
                  ) : "—"}
                </td>
                <td>
                  <strong className={`scanner-status ${statusClass(row)}`}>
                    {statusText(row)}
                  </strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="strategy-scanner-note">
        <ShieldAlert size={15} />
        <span>没有交易所当天最新日 K 的指数会直接跳过；盘中信号会随未收盘日 K 变化，不构成投资建议。</span>
      </div>

      <div className="dialog-footer strategy-scanner-footer">
        <span className="footer-summary">
          {finishedAt
            ? `最近完成 ${new Date(finishedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
            : "占位策略不产生信号；后续可接入实际买卖规则"}
        </span>
        <button className="secondary" onClick={onClose}>关闭</button>
      </div>
    </dialog>
  );
}
