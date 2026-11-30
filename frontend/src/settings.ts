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
