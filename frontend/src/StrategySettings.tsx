import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Route, ShieldAlert, X } from "lucide-react";
import { validParameters, type Market, type Settings, type Strategy } from "./types";
import {
  calculateStrategyReturnSummaries,
  calculateUnderwaterMacdStrategy,
  SHARES_PER_BUY_SIGNAL,
  type StrategyReturnSummary,
} from "./strategies";

function averageReturnText(summary: StrategyReturnSummary) {
  if (summary.status === "insufficient-history") return "数据不足";
  if (summary.status === "no-completed-rounds") return "暂无完整轮次";
  const percent = (summary.averageRoundReturn! * 100).toFixed(2);
  return `${summary.averageRoundReturn! >= 0 ? "+" : ""}${percent}%`;
}

export function Strategies({
  settings,
  market,
  onClose,
  onApply,
}: {
  settings: Settings;
  market: Market | null;
  onClose: () => void;
  onApply: (settings: Settings) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Settings>(structuredClone(settings));
  useEffect(() => ref.current?.showModal(), []);

  function toggle(key: Strategy) {
    setDraft((current) => ({
      ...current,
      strategies: current.strategies.includes(key)
        ? current.strategies.filter((item) => item !== key)
        : [...current.strategies, key],
    }));
  }

  function setParameter<K extends keyof Settings["strategyParameters"]["underwaterMacd"]>(
    key: K,
    value: Settings["strategyParameters"]["underwaterMacd"][K],
  ) {
    setDraft((current) => ({
      ...current,
      strategyParameters: {
        ...current.strategyParameters,
        underwaterMacd: {
          ...current.strategyParameters.underwaterMacd,
          [key]: value,
        },
      },
    }));
  }

  const enabled = draft.strategies.includes("UNDERWATER_MACD");
  const parameters = draft.strategyParameters.underwaterMacd;
  const invalid = !validParameters(draft);
  const parametersKey = JSON.stringify(parameters);
  const returnSummaries = useMemo(() => {
    if (!market || market.period !== "day" || invalid) return [];
    const signals = calculateUnderwaterMacdStrategy(market.bars, parameters);
    return calculateStrategyReturnSummaries(market.bars, signals);
  }, [market, parametersKey, invalid]);
  return (
    <dialog
      ref={ref}
      className="indicator-dialog strategy-dialog"
      onCancel={onClose}
      onClick={(event) => event.target === ref.current && onClose()}
    >
      <div className="dialog-head">
        <div className="dialog-title-icon strategy-icon"><Route size={20} /></div>
        <div>
          <h2>交易策略</h2>
          <p>配置日 K 收盘前执行的买卖规则</p>
        </div>
        <button className="icon-button" aria-label="关闭策略设置" onClick={onClose}><X size={20} /></button>
      </div>
      <div className="indicator-list strategy-list">
        <section className={`indicator-item strategy-item ${enabled ? "enabled" : ""}`}>
          <button
            className="indicator-toggle"
            role="checkbox"
            aria-checked={enabled}
            onClick={() => toggle("UNDERWATER_MACD")}
          >
            <span className="indicator-symbol strategy-symbol">MACD</span>
            <span className="indicator-name">水下动能衰减<small>Subzero Momentum Deceleration · 收盘执行</small></span>
            <span className="checkbox">{enabled && <Check size={14} />}</span>
          </button>

          <section className="strategy-conditions" aria-label="策略判定条件">
            <div className="strategy-section-head">
              <b>判定条件</b>
              <small>同一根日 K 满足买入条件时增加 {SHARES_PER_BUY_SIGNAL} 股</small>
            </div>
            <div className="strategy-parameters" aria-label="策略参数">
              <label>
                <span><b>A</b> 成交量百分位</span>
                <span className="parameter-input"><input type="number" min="1" max="100" step="1" value={parameters.volumePercentile} onChange={(event) => setParameter("volumePercentile", event.target.valueAsNumber)} />%</span>
              </label>
              <label>
                <span><b>B</b> 连续浅绿天数</span>
                <span className="parameter-input"><input type="number" min="1" max="30" step="1" value={parameters.lightGreenDays} onChange={(event) => setParameter("lightGreenDays", event.target.valueAsNumber)} />天</span>
              </label>
              <label className={`optional-parameter ${parameters.difPercentileEnabled ? "enabled" : ""}`}>
                <span><b>C</b> DIF 低位限制</span>
                <span className="parameter-input">
                  <button
                    type="button"
                    className="parameter-switch"
                    role="switch"
                    aria-checked={parameters.difPercentileEnabled}
                    onClick={() => setParameter("difPercentileEnabled", !parameters.difPercentileEnabled)}
                  >{parameters.difPercentileEnabled ? "开启" : "关闭"}</button>
                  <input aria-label="C 水下 DIF 低位百分位上限" disabled={!parameters.difPercentileEnabled} type="number" min="1" max="100" step="1" value={parameters.difPercentile} onChange={(event) => setParameter("difPercentile", event.target.valueAsNumber)} />%
                </span>
              </label>
              <label>
                <span><b>D</b> 收盘止损</span>
                <span className="parameter-input"><input aria-label="D 收盘止损比例" type="number" min="1" max="100" step="1" value={parameters.stopLossPercent} onChange={(event) => setParameter("stopLossPercent", event.target.valueAsNumber)} />%</span>
              </label>
            </div>
          </section>

          <section className="strategy-returns" aria-label="当前指数历史平均每轮收益率">
            <div className="strategy-returns-head">
              <span><b>历史表现</b><small>{market?.instrument.name ?? "当前指数"} · 每次买入 {SHARES_PER_BUY_SIGNAL} 股</small></span>
              <em>按收盘价计算</em>
            </div>
            <div className="strategy-return-grid">
              {returnSummaries.length > 0 ? returnSummaries.map((summary) => (
                <div key={summary.years}>
                  <span>近 {summary.years} 年</span>
                  <b className={summary.averageRoundReturn == null ? "empty" : summary.averageRoundReturn >= 0 ? "positive" : "negative"}>
                    {averageReturnText(summary)}
                  </b>
                  {summary.status === "ready" && <small>胜率 {(summary.winRate! * 100).toFixed(2)}% · {summary.profitableRounds}/{summary.completedRounds}轮</small>}
                </div>
              )) : (
                <p>{market ? "参数有效后计算历史表现" : "当前指数尚无可用日线历史"}</p>
              )}
            </div>
          </section>

          <div className="strategy-explainers" aria-label="策略说明">
            <details className="strategy-details">
              <summary>策略判定说明 <ChevronDown size={15} /></summary>
              <ol>
                <li>如果指数提供成交量，当前绝对成交量须位于过去一年成交量分布的 <b>A%</b> 以上；如果该指数完全没有成交量数据，则跳过此条件。</li>
                <li>MACD 快线 DIF 与慢线 DEA 同时小于 0，处于零轴下方。</li>
                <li>快线 DIF 低于慢线 DEA。</li>
                <li>先出现至少 1 根深绿色柱，随后绿色柱连续变浅且仍小于 0，持续至少 <b>B 天</b>。</li>
                <li><b>可选 C：</b>开启后，当前水下 DIF 还须位于过去一年所有水下 DIF 的最低 <b>C%</b> 区间。</li>
              </ol>
              <p>C 默认开启且为 10%，要求水下 DIF 位于过去一年水下 DIF 的最低 10% 区间；关闭 C 后，DIF 只要求小于 0。其他已启用条件在同一根日 K 上全部满足时，标记为“值得买入”。</p>
              <p>趋势卖出：MACD 从绿柱切换为红柱后，该段红柱第一次由深转浅时标记绿色卖出点。如果可见数据一开始就是红柱，或一段红柱并非由绿柱切换而来，则不产生该信号。</p>
              <p>止损卖出：持仓收盘价相对当前平均买入成本亏损达到 <b>D%</b> 时，当天收盘全部卖出并标记浅绿色卖出点。</p>
            </details>
            <details className="strategy-return-method">
              <summary>收益率计算方法 <ChevronDown size={15} /></summary>
              <div>
                <p>每次买入信号按当天临收盘价格增加 <b>{SHARES_PER_BUY_SIGNAL} 股</b>；持仓期间再次出现买入信号继续增加 {SHARES_PER_BUY_SIGNAL} 股；遇到趋势卖出或 D% 止损卖出时按当天临收盘价格全部卖出，形成一轮。</p>
                <p>单轮收益率 =（全部卖出收入 − 本轮全部买入成本）÷ 本轮全部买入成本。平均每轮收益率 = 各完整轮次收益率之和 ÷ 完整轮数；胜率 = 收益率大于 0 的轮数 ÷ 完整轮数。暂不计交易费用与滑点。</p>
                <p>窗口开始前已经建仓的轮次整轮排除；窗口结束时仍未卖出的轮次不计入平均值。策略信号会使用窗口前一年的历史数据完成预热；历史不足时显示“数据不足”。</p>
              </div>
            </details>
          </div>
        </section>
        <div className="strategy-note">
          <ShieldAlert size={16} />
          <p>盘中信号与表现会随未收盘日 K 更新；暂不计费用、滑点和止盈，不构成投资建议。</p>
        </div>
      </div>
      {invalid && <p className="form-error">A、C、D 请输入 1–100 的整数；B 请输入 1–30 的整数。</p>}
      <div className="dialog-footer">
        <span className="footer-summary">已启用 {draft.strategies.length} 个策略</span>
        <button className="secondary" onClick={onClose}>取消</button>
        <button className="primary" disabled={invalid} onClick={() => onApply(draft)}>应用策略 <span>{draft.strategies.length}</span></button>
      </div>
    </dialog>
  );
}
