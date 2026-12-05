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
      s.paneOrder = s.paneOrder.map((key: string) =>
        key === "EMA_CROSS" ? "UNDERWATER_MACD" : key,
      );
      if (!s.paneOrder.includes("UNDERWATER_MACD")) {
        s.paneOrder.push("UNDERWATER_MACD");
      }
      if (!s.paneOrder.includes("KDJ")) s.paneOrder.splice(s.paneOrder.indexOf("MACD") + 1, 0, "KDJ");
      if (!s.paneOrder.includes("DY")) s.paneOrder.push("DY");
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
      // C defaults to the enabled 10% low-DIF filter; D defaults to a 5% close-price stop loss.
      if (parameters.difPercentileEnabled === undefined) {
        parameters.difPercentileEnabled = DEFAULTS.strategyParameters.underwaterMacd.difPercentileEnabled;
      }
      if (parameters.difPercentile === undefined) {
        parameters.difPercentile = DEFAULTS.strategyParameters.underwaterMacd.difPercentile;
      }
      delete parameters.aboveWaterDifPercentileEnabled;
      delete parameters.aboveWaterDifPercentile;
      if (parameters.stopLossPercent === undefined) {
        parameters.stopLossPercent = DEFAULTS.strategyParameters.underwaterMacd.stopLossPercent;
      }
      // Upgrade the previous untouched defaults while preserving customized values.
      if (
        parameters.volumePercentile === 10 &&
        parameters.lightGreenDays === 2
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
