import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, CandlestickChart, GripVertical, Layers3, X } from "lucide-react";
import type { PaneKey, Settings } from "./types";

const paneNames: Record<PaneKey, { code: string; name: string; source: string }> = {
  DY: { code: "DY", name: "股息率", source: "指标" },
  VOL: { code: "VOL", name: "成交量", source: "指标" },
  MACD: { code: "MACD", name: "平滑异同移动平均线", source: "指标" },
  KDJ: { code: "KDJ", name: "随机指标", source: "指标" },
  BIAS: { code: "BIAS", name: "均线偏离率", source: "指标" },
  UNDERWATER_MACD: { code: "策略", name: "水下动能衰减买卖信号", source: "策略" },
};

function isVisible(settings: Settings, key: PaneKey) {
  return key === "UNDERWATER_MACD" ? settings.strategies.includes(key) : settings.enabled.includes(key);
}

export function ChartLayout({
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
  const visible = draft.paneOrder.filter((key) => isVisible(draft, key));

  function move(key: PaneKey, direction: -1 | 1) {
    const target = visible[visible.indexOf(key) + direction];
    if (!target) return;
    setDraft((current) => {
      const paneOrder = [...current.paneOrder];
      const from = paneOrder.indexOf(key);
      const to = paneOrder.indexOf(target);
      [paneOrder[from], paneOrder[to]] = [paneOrder[to], paneOrder[from]];
      return { ...current, paneOrder };
    });
  }

  return (
    <dialog
      ref={ref}
      className="indicator-dialog layout-dialog"
      onCancel={onClose}
      onClick={(event) => event.target === ref.current && onClose()}
    >
      <div className="dialog-head">
        <div className="dialog-title-icon layout-icon"><Layers3 size={20} /></div>
        <div>
          <h2>图表布局</h2>
          <p>统一查看主图内容，并调整已启用副图的显示顺序</p>
        </div>
        <button className="icon-button" aria-label="关闭图表布局" onClick={onClose}><X size={20} /></button>
      </div>
      <div className="indicator-list layout-list">
        <section className="layout-section">
          <h3>主图</h3>
          <div className="main-chart-row">
            <CandlestickChart size={18} />
            <span><b>K 线主图</b><small>固定在顶部</small></span>
            <div className="layout-tags">
              {draft.enabled.includes("BOLL") && <span>BOLL</span>}
              {draft.enabled.includes("EMA") && <span>EMA</span>}
              {!draft.enabled.some((key) => key === "BOLL" || key === "EMA") && <em>无叠加指标</em>}
            </div>
          </div>
        </section>
        <section className="layout-section">
          <h3>副图 <span>{visible.length}</span></h3>
          <p>顺序会即时反映到图表中。副图的启停请前往对应的“指标”或“策略”。</p>
          {visible.length === 0 ? (
            <div className="layout-empty">当前没有启用任何副图</div>
          ) : (
            <ol className="pane-list">
              {visible.map((key, index) => (
                <li key={key}>
                  <GripVertical size={16} aria-hidden="true" />
                  <span className="pane-code">{paneNames[key].code}</span>
                  <span className="pane-name"><b>{paneNames[key].name}</b><small>来自{paneNames[key].source}</small></span>
                  <button className="icon-button" aria-label={`上移 ${paneNames[key].name}`} disabled={index === 0} onClick={() => move(key, -1)}><ArrowUp size={16} /></button>
                  <button className="icon-button" aria-label={`下移 ${paneNames[key].name}`} disabled={index === visible.length - 1} onClick={() => move(key, 1)}><ArrowDown size={16} /></button>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
      <div className="dialog-footer">
        <span className="footer-summary">主图 + {visible.length} 个副图</span>
        <button className="secondary" onClick={onClose}>取消</button>
        <button className="primary" onClick={() => onApply(draft)}>保存布局</button>
      </div>
    </dialog>
  );
}
