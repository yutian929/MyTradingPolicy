import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search, Star, X } from "lucide-react";
import { INDEXES, type Instrument } from "./instruments";

const categories = ["宽基指数", "行业指数", "主题指数", "风格指数", "策略指数"];

export function IndexSelector({
  selected,
  onSelect,
}: {
  selected: Instrument;
  onSelect: (instrument: Instrument) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);
  const needle = query.trim().toLowerCase();
  const results = INDEXES.filter((item) =>
    `${item.name} ${item.code} ${item.category} ${item.description}`
      .toLowerCase()
      .includes(needle),
  );
  function option(item: Instrument) {
    return (
      <button
        key={item.symbol}
        type="button"
        className={`index-option ${item.symbol === selected.symbol ? "selected" : ""}`}
        aria-pressed={item.symbol === selected.symbol}
        data-index-option
        onClick={() => {
          onSelect(item);
          close();
        }}
      >
        <span className="index-option-text">
          <span className="index-option-name">{item.name}</span>
          <small>
            {item.description}
            {!item.available
              ? " · 行情待接入"
              : item.history === false
                ? " · 仅最新行情"
                : ""}
          </small>
        </span>
        <code>{item.code}</code>
        {item.symbol === selected.symbol && <Check size={16} />}
      </button>
    );
  }
  return (
    <div
      className="index-selector"
      ref={root}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget as Node)
        )
          setOpen(false);
      }}
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const options = Array.from(
            root.current?.querySelectorAll<HTMLButtonElement>(
              "[data-index-option]",
            ) ?? [],
          );
          const index = options.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          const next =
            event.key === "ArrowDown"
              ? (index + 1) % options.length
              : index <= 0
                ? options.length - 1
                : index - 1;
          options[next]?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="index-selector-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="index-picker"
        aria-label={`选择观察指数，当前${selected.name}`}
        onClick={() => {
          setQuery("");
          setOpen((value) => !value);
        }}
      >
        <strong>{selected.name}</strong>
        <ChevronDown size={15} className={open ? "expanded" : ""} />
      </button>
      {open && (
        <div
          id="index-picker"
          className="index-picker"
          role="dialog"
          aria-label="选择中国市场指数"
        >
          <div className="index-picker-heading">
            <div>
              <b>中国市场</b>
              <span>{INDEXES.length} 条指数 · 按大类选择</span>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="关闭指数选择"
              onClick={close}
            >
              <X size={17} />
            </button>
          </div>
          <label className="index-search">
            <Search size={17} />
            <input
              ref={search}
              value={query}
              aria-label="搜索指数名称或代码"
              placeholder="搜索名称、代码或策略"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="index-options">
            {!needle && (
              <section className="index-group">
                <h2>
                  <Star size={13} />
                  重点关注
                </h2>
                {INDEXES.filter((i) => i.featured).map(option)}
              </section>
            )}
            {categories.map((category) => {
              const items = results.filter(
                (item) => item.category === category,
              );
              return (
                items.length > 0 && (
                  <section key={category} className="index-group">
                    <h2>
                      {category}
                      <span>{items.length}</span>
                    </h2>
                    {items.map(option)}
                  </section>
                )
              );
            })}
            {results.length === 0 && (
              <p className="index-search-empty">
                没有匹配的指数，请尝试其他名称或代码。
              </p>
            )}
          </div>
          <div className="index-picker-footer">
            仅展示指数 · ↑↓ 选择 · Enter 确认 · Esc 收起
          </div>
        </div>
      )}
    </div>
  );
}
