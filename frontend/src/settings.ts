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
    if (s && s.paneOrder === undefined) s.paneOrder = [...DEFAULTS.paneOrder];
    if (s && Array.isArray(s.paneOrder)) {
      s.paneOrder = s.paneOrder.map((key: string) =>
        key === "EMA_CROSS" ? "UNDERWATER_MACD" : key,
      );
      if (!s.paneOrder.includes("UNDERWATER_MACD")) {
        s.paneOrder.push("UNDERWATER_MACD");
      }
    }
    if (s && s.strategies === undefined) s.strategies = [];
    if (s && Array.isArray(s.strategies)) {
      s.strategies = s.strategies.map((key: string) =>
        key === "EMA_CROSS" ? "UNDERWATER_MACD" : key,
      );
    }
    if (s && s.strategyParameters === undefined) {
      s.strategyParameters = structuredClone(DEFAULTS.strategyParameters);
    }
    if (s?.strategyParameters?.underwaterMacd) {
      const parameters = s.strategyParameters.underwaterMacd;
      // Upgrade the previous untouched defaults while preserving customized values.
      if (
        parameters.volumePercentile === 10 &&
        parameters.lightGreenDays === 2 &&
        parameters.difPercentile === 20
      ) {
        s.strategyParameters.underwaterMacd = structuredClone(
          DEFAULTS.strategyParameters.underwaterMacd,
        );
      }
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
