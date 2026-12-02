import { useEffect, useRef, useState } from "react";
import type { Dividends } from "./types";

export function useDividends(symbol: string, enabled: boolean, revision: number) {
  const [result, setResult] = useState<Dividends | null>(null);
  const [loading, setLoading] = useState(false);
  const lastRevision = useRef(revision);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let live = true;
    const refresh = revision !== lastRevision.current;
    lastRevision.current = revision;
    setLoading(true);
    const timer = window.setTimeout(() => controller.abort(), 60000);
    fetch(`/api/dividends/${encodeURIComponent(symbol)}?refresh=${refresh}&source=auto`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("股息率请求失败");
        return response.json() as Promise<Dividends>;
      })
      .then((value) => { if (live) setResult(value); })
      .catch(() => {
        if (live) setResult((previous) => previous?.symbol === symbol && previous.rows.length
          ? { ...previous, status: "stale", note: "股息率更新失败，保留上次成功获取的数据。" }
          : { symbol, status: "error", rows: [], source: null, source_url: null, methodology: null, fetched_at: null, as_of: null, options: previous?.symbol === symbol ? previous.options : undefined, note: "股息率数据暂时获取失败，请稍后刷新重试。" });
      })
      .finally(() => { clearTimeout(timer); if (live) setLoading(false); });
    return () => { live = false; controller.abort(); clearTimeout(timer); };
  }, [symbol, enabled, revision]);
  return {
    dividends: result?.symbol === symbol ? result : null,
    dividendLoading: loading,
  };
}
