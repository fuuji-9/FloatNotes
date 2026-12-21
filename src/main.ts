import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { AppState, Settings } from "./config";

function applySettings(s: Settings) {
  const root = document.getElementById("overlay-root")!;
  const text = document.getElementById("widget-text")!;

  text.textContent = s.text;
  Object.assign(text.style, {
    fontFamily: s.fontFamily === "system-ui" ? "system-ui" : `"${s.fontFamily}", system-ui`,
    fontSize: `${s.fontSize}px`,
    fontWeight: s.fontWeight,
    fontStyle: /italic/i.test(s.fontFamily) ? "italic" : "normal",
    letterSpacing: `${s.letterSpacing}px`,
    color: s.color,
    textAlign: s.textAlign,
    textShadow: `${s.shadowOffsetX}px ${s.shadowOffsetY}px ${s.shadowBlur}px ${rgba(s.shadowColor, s.shadowOpacity)}`,
  });

  Object.assign(root.style, {
    justifyContent: { left: "flex-start", center: "center", right: "flex-end" }[s.textAlign],
    alignItems: s.verticalAlign,
    padding: `${s.padding}px`,
  });
}

function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

async function start() {
  // Listen before asking for state, so no change can slip in between.
  await listen<Settings>("settings-changed", (e) => applySettings(e.payload));
  applySettings((await invoke<AppState>("get_state")).settings);
}

start().catch((err) => console.error("could not load settings", err));
