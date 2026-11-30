import { BIAS_PRESETS, periodLabel } from "./bias";
import type { Period } from "./types";
import { useEffect, useRef, useState } from "react";
import { X, Search, SlidersHorizontal, Check, RotateCcw } from "lucide-react";
import {
  DEFAULTS,
  validParameters,
  type Settings,
  type Indicator,
  type SubIndicator,
} from "./types";
const definitions: {
  key: Indicator;
  name: string;
  place: string;
  description: string;
  fields: string[];
  group: "boll" | "ema" | "macd" | null;
}[] = [
  { key: "BIAS", name: "均线偏离率", place: "副图", description: "收盘价相对简单移动均线的偏离百分比，0% 表示价格等于均线。", fields: [], group: null },
  {
    key: "BOLL",
    name: "布林带",
    place: "主图",
    description: "以移动平均线与标准差，观察价格波动区间。",
    fields: ["周期", "标准差倍数"],
    group: "boll",
  },
  {
    key: "EMA",
    name: "指数移动平均",
    place: "主图",
    description: "对近期价格赋予更高权重，观察多周期趋势。",
    fields: ["周期1", "周期2", "周期3", "周期4", "周期5"],
    group: "ema",
  },
  {
    key: "VOL",
    name: "成交量",
    place: "副图",
    description: "红绿柱对应当根 K 线涨跌，成交量单位为手。",
    fields: [],
    group: null,
  },
  {
    key: "MACD",
    name: "指数平滑异同移动平均线",
    place: "副图",
    description: "DIF、DEA 与双倍差值柱，观察动量变化。",
    fields: ["快线", "慢线", "信号线"],
    group: "macd",
  },
];
export function Indicators({
  settings,
  period,
  onClose,
  onApply,
}: {
  settings: Settings;
  period: Period;
  onClose: () => void;
  onApply: (s: Settings) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Settings>(structuredClone(settings));
  const [custom, setCustom] = useState("");
  const customValue = Number(custom);
  const customValid = custom.trim() !== "" && Number.isSafeInteger(customValue) && customValue > 0;
  function togglePeriod(value: number) {
    setDraft((s) => ({ ...s, bias: (s.bias.includes(value) ? s.bias.filter((n) => n !== value) : [...s.bias, value]).sort((a, b) => a - b) }));
  }
  const [search, setSearch] = useState("");
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const enabledPanes = draft.paneOrder.filter((key) => draft.enabled.includes(key));
  function movePane(key: SubIndicator, direction: -1 | 1) {
    const target = enabledPanes[enabledPanes.indexOf(key) + direction];
    if (!target) return;
    setDraft((s) => {
      const paneOrder = [...s.paneOrder];
      const from = paneOrder.indexOf(key), to = paneOrder.indexOf(target);
      [paneOrder[from], paneOrder[to]] = [paneOrder[to], paneOrder[from]];
      return { ...s, paneOrder };
    });
  }
  const invalid = !validParameters(draft);
  function toggle(key: Indicator) {
    setDraft((s) => ({
      ...s,
      enabled: s.enabled.includes(key)
        ? s.enabled.filter((k) => k !== key)
        : [...s.enabled, key],
    }));
  }
  return (
    <dialog
      ref={ref}
      className="indicator-dialog"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="dialog-head">
        <div className="dialog-title-icon">
          <SlidersHorizontal size={20} />
        </div>
        <div>
          <h2>图表指标</h2>
          <p>为你的分析，选择合适的视角</p>
        </div>
        <button
          className="icon-button"
          aria-label="关闭指标设置"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </div>
      <div className="indicator-search">
        <Search size={17} />
        <input
          autoFocus
          placeholder="搜索指标名称或缩写"
          aria-label="搜索指标"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <div className="indicator-list">
        <section className="pane-order" aria-label="副图排序">
          <h3>副图排序</h3>
          <p>从上到下排列已启用的副图，主图固定在最上方。</p>
          {enabledPanes.length === 0 && <p>启用副图指标后，可在这里调整顺序。</p>}
          <ol>
            {enabledPanes.map((key, index) => (
              <li key={key}>
                <span>{index + 1}. {key} · {key === "VOL" ? "成交量" : key === "MACD" ? "平滑异同移动平均线" : "均线偏离率"}</span>
                <button className="secondary" aria-label={`上移 ${key}`} disabled={index === 0} onClick={() => movePane(key, -1)}>上移</button>
                <button className="secondary" aria-label={`下移 ${key}`} disabled={index === enabledPanes.length - 1} onClick={() => movePane(key, 1)}>下移</button>
              </li>
            ))}
          </ol>
        </section>
        {definitions
          .filter((x) =>
            (x.key + x.name).toLowerCase().includes(search.toLowerCase()),
          )
          .map((def) => (
            <section
              className={`indicator-item ${draft.enabled.includes(def.key) ? "enabled" : ""}`}
              key={def.key}
            >
              <button
                className="indicator-toggle"
                role="checkbox"
                aria-checked={draft.enabled.includes(def.key)}
                onClick={() => toggle(def.key)}
              >
                <span className="indicator-symbol">{def.key}</span>
                <span className="indicator-name">
                  {def.name}
                  <small>{def.place}</small>
                </span>
                <span className="checkbox">
                  {draft.enabled.includes(def.key) && <Check size={14} />}
                </span>
              </button>
              <p>{def.description}</p>
              {def.key === "BIAS" && (
                <div className="bias-settings">
                  <div className="bias-periods" aria-label="BIAS 预设周期">
                    {BIAS_PRESETS.map((value) => (
                      <button key={value} aria-pressed={draft.bias.includes(value)} onClick={() => togglePeriod(value)}>
                        {periodLabel(value, period)}
                      </button>
                    ))}
                  </div>
                  <div className="bias-custom">
                    <label>自定义周期（根 K 线）
                      <input aria-label="BIAS 自定义周期" inputMode="numeric" value={custom}
                        placeholder="例如 45" onChange={(e) => setCustom(e.target.value)} />
                    </label>
                    <button className="secondary" disabled={!customValid || draft.bias.includes(customValue)}
                      onClick={() => { togglePeriod(customValue); setCustom(""); }}>添加</button>
                  </div>
                  {custom !== "" && !customValid && <p role="alert">请输入有效的正整数周期。</p>}
                  <div className="bias-periods" aria-label="BIAS 自定义已选周期">
                    {draft.bias.filter((value) => !BIAS_PRESETS.includes(value)).map((value) => (
                      <button key={value} aria-pressed="true" aria-label={`移除 ${periodLabel(value, period)}`}
                        onClick={() => togglePeriod(value)}>{periodLabel(value, period)} ×</button>
                    ))}
                  </div>
                  <p>可多选；不足所选周期的历史数据不绘制曲线。</p>
                </div>
              )}
              {def.group && (
                <div className="parameter-fields">
                  {def.fields.map((field, i) => (
                    <label key={field}>
                      {field}
                      <input
                        aria-label={`${def.key} ${field}`}
                        type="number"
                        min={
                          def.group === "boll" && i === 1
                            ? 0.1
                            : def.group === "boll"
                              ? 2
                              : 1
                        }
                        max={
                          def.group === "boll" && i === 1
                            ? 10
                            : def.group === "macd" && i !== 1
                              ? 100
                              : 250
                        }
                        step={def.group === "boll" && i === 1 ? 0.1 : 1}
                        value={
                          Number.isNaN(draft[def.group!][i])
                            ? ""
                            : draft[def.group!][i]
                        }
                        onChange={(e) => {
                          const group = def.group!;
                          setDraft((s) => ({
                            ...s,
                            [group]: s[group].map((n, j) =>
                              j === i ? e.target.valueAsNumber : n,
                            ),
                          }));
                        }}
                      />
                    </label>
                  ))}
                </div>
              )}
            </section>
          ))}
        {!definitions.some((x) =>
          (x.key + x.name).toLowerCase().includes(search.toLowerCase()),
        ) && <div className="search-empty">没有找到匹配的指标</div>}
      </div>
      {invalid && (
        <p className="form-error">
          请输入有效参数；启用 BIAS 时至少选择一个周期，MACD 快线须小于慢线。
        </p>
      )}
      <div className="dialog-footer">
        <button
          className="text-button"
          onClick={() => setDraft(structuredClone(DEFAULTS))}
        >
          <RotateCcw size={14} />
          恢复默认
        </button>
        <button className="secondary" onClick={onClose}>
          取消
        </button>
        <button
          className="primary"
          disabled={invalid}
          onClick={() => {
            const inputs = ref.current?.querySelectorAll("input[type=number]");
            if (
              inputs &&
              ![...inputs].every((x) =>
                (x as HTMLInputElement).reportValidity(),
              )
            )
              return;
            onApply(draft);
          }}
        >
          应用指标 <span>{draft.enabled.length}</span>
        </button>
      </div>
    </dialog>
  );
}
