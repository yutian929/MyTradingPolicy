import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Route, ShieldAlert, X } from "lucide-react";
import { validParameters, type Settings, type Strategy } from "./types";

export function Strategies({
  settings,
  onClose,
  onApply,
}: {
  settings: Settings;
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

  function setParameter(
    key: keyof Settings["strategyParameters"]["underwaterMacd"],
    value: number,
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
          <p>启用后，日 K 图会增加对应的买入信号副图</p>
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
            <span className="indicator-name">水下绿柱转弱<small>买入策略 · 仅日 K</small></span>
            <span className="checkbox">{enabled && <Check size={14} />}</span>
          </button>
          <p>寻找 MACD 水下空方动能连续衰减、快线处于年度水下低位，并在有成交量数据时确认成交量达标的 K 线。</p>

          <details className="strategy-details">
            <summary>展开策略判定条件 <ChevronDown size={15} /></summary>
            <ol>
              <li>如果指数提供成交量，当前绝对成交量须位于过去一年成交量分布的 <b>A%</b> 以上；如果该指数完全没有成交量数据，则跳过此条件。</li>
              <li>MACD 快线 DIF 与慢线 DEA 同时小于 0，处于零轴下方。</li>
              <li>快线 DIF 低于慢线 DEA。</li>
              <li>先出现至少 1 根深绿色柱，随后绿色柱连续变浅且仍小于 0，持续至少 <b>B 天</b>。</li>
              <li>当前水下 DIF 位于过去一年所有水下 DIF（DIF &lt; 0）分布的最低 <b>C%</b> 区间；零轴以上的 DIF 不参与百分位计算。</li>
            </ol>
            <p>五项条件在同一根日 K 上全部满足时，标记为“值得买入”。绿色柱由深转浅表示空方动能正在衰减。</p>
          </details>

          <div className="strategy-parameters" aria-label="策略参数">
            <label>
              <span><b>A</b> 成交量百分位下限</span>
              <span className="parameter-input"><input type="number" min="1" max="100" step="1" value={parameters.volumePercentile} onChange={(event) => setParameter("volumePercentile", event.target.valueAsNumber)} />%</span>
            </label>
            <label>
              <span><b>B</b> 连续浅绿天数</span>
              <span className="parameter-input"><input type="number" min="1" max="30" step="1" value={parameters.lightGreenDays} onChange={(event) => setParameter("lightGreenDays", event.target.valueAsNumber)} />天</span>
            </label>
            <label>
              <span><b>C</b> 水下 DIF 低位百分位上限</span>
              <span className="parameter-input"><input aria-label="C 水下 DIF 低位百分位上限" type="number" min="1" max="100" step="1" value={parameters.difPercentile} onChange={(event) => setParameter("difPercentile", event.target.valueAsNumber)} />%</span>
            </label>
          </div>
        </section>
        <div className="strategy-note">
          <ShieldAlert size={16} />
          <p>当天尚未收盘的日 K 也会参与计算，并在交易时段每 60 秒更新，因此盘中信号可能出现或消失。该规则尚未包含卖出、止盈、止损与仓位管理，不构成投资建议。</p>
        </div>
      </div>
      {invalid && <p className="form-error">A、C 请输入 1–100 的整数；B 请输入 1–30 的整数。</p>}
      <div className="dialog-footer">
        <span className="footer-summary">已启用 {draft.strategies.length} 个策略</span>
        <button className="secondary" onClick={onClose}>取消</button>
        <button className="primary" disabled={invalid} onClick={() => onApply(draft)}>应用策略 <span>{draft.strategies.length}</span></button>
      </div>
    </dialog>
  );
}
