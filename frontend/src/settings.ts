import { DEFAULTS, type Settings, validParameters } from "./types";

export function initialSettings(): Settings {
  try {
    const s = JSON.parse(
      localStorage.getItem("index-studio-settings") || "null",
    );
    // Preserve saved short-period settings when upgrading from three EMA lines.
    if (s && Array.isArray(s.ema) && s.ema.length === 3) {
      s.ema = [...s.ema, 50, 200];
    }
    if (s && (!Array.isArray(s.paneOrder) || !s.paneOrder.includes("DY")) && Array.isArray(s.enabled) && !s.enabled.includes("DY")) {
      s.enabled.push("DY");
    }
    if (s && s.kdj === undefined) {
      s.kdj = [...DEFAULTS.kdj];
      if (Array.isArray(s.enabled) && !s.enabled.includes("KDJ")) s.enabled.push("KDJ");
    }
    if (s && s.paneOrder === undefined) s.paneOrder = [...DEFAULTS.paneOrder];
    if (s && Array.isArray(s.paneOrder)) {
      s.paneOrder = s.paneOrder.filter((key: string) =>
        key !== "UNDERWATER_MACD" && key !== "EMA_CROSS",
      );
      if (!s.paneOrder.includes("KDJ")) s.paneOrder.splice(s.paneOrder.indexOf("MACD") + 1, 0, "KDJ");
      if (!s.paneOrder.includes("DY")) s.paneOrder.push("DY");
    }
    if (s) {
      delete s.strategies;
      delete s.strategyParameters;
    }
    if (s && s.bias === undefined) s.bias = [...DEFAULTS.bias];
    if (
      s &&
      Array.isArray(s.enabled) &&
      s.enabled.every((x: string) => [...DEFAULTS.enabled, "BIAS"].includes(x as never)) &&
      ["boll", "ema", "macd"].every(
        (k) =>
          Array.isArray(s[k]) &&
          s[k].length === (k === "boll" ? 2 : k === "ema" ? 5 : 3) &&
          s[k].every(
            (v: unknown) => typeof v === "number" && v > 0 && v <= 250,
          ),
      ) &&
      validParameters(s)
    )
      return s;
  } catch {}
  return structuredClone(DEFAULTS);
}
