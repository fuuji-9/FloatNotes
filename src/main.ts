import { listen, emitTo } from "@tauri-apps/api/event";
import { Store } from "@tauri-apps/plugin-store";
import { invoke } from "@tauri-apps/api/core";
import { DEFAULTS, FONT_MANIFEST, type Settings } from "./config";

type ThemeMode = "system" | "light" | "dark";
const log = (...args: unknown[]) => console.log("[overlay]", ...args);

function injectFontFaces(family: string) {
  const existing = document.getElementById("fontfaces") as HTMLStyleElement | null;
  if (existing) existing.remove();
  const entry = FONT_MANIFEST[family];
  if (!entry) return;
  const style = document.createElement("style");
  style.id = "fontfaces";
  let css = "";
  if (entry.variable) {
    css += `@font-face{font-family:'${family}';src:url('${entry.variable}') format('truetype');font-weight:100 900;font-style:normal;font-display:swap;}`;
  }
  if (entry.static) {
    const weights = Object.keys(entry.static).map(w => Number(w)).sort((a,b)=>a-b);
    for (const w of weights) {
      const url = entry.static[w]!;
      css += `@font-face{font-family:'${family}';src:url('${url}') format('truetype');font-weight:${w};font-style:normal;font-display:swap;}`;
    }
  }
  if (entry.italicStatic) {
    const weights = Object.keys(entry.italicStatic).map(w => Number(w)).sort((a,b)=>a-b);
    for (const w of weights) {
      const url = entry.italicStatic[w]!;
      css += `@font-face{font-family:'${family}';src:url('${url}') format('truetype');font-weight:${w};font-style:italic;font-display:swap;}`;
    }
  }
  style.textContent = css;
  document.head.appendChild(style);
}
let store: Store;
let currentSettings: Settings = DEFAULTS;
let currentTheme: ThemeMode = "system";

function applySettings(s: Settings) {
  currentSettings = s;
  const root = document.getElementById("overlay-root") as HTMLElement | null;
  const textEl = document.getElementById("widget-text") as HTMLElement | null;
  if (!root || !textEl) return;

  textEl.textContent = s.text || DEFAULTS.text;
  textEl.style.fontFamily = s.fontFamily;
  textEl.style.fontSize = `${s.fontSize}px`;
  textEl.style.letterSpacing = `${s.letterSpacing ?? DEFAULTS.letterSpacing}px`;
  textEl.style.color = s.color;
  textEl.style.fontWeight = s.fontWeight;
  const isItalicFamily = /italic/i.test(s.fontFamily || "");
  textEl.style.fontStyle = isItalicFamily ? "italic" : "normal";
  textEl.style.textAlign = s.textAlign;
  // ensure font files are available
  if (s.fontFamily && s.fontFamily !== "system-ui") {
    injectFontFaces(s.fontFamily);
  }
  // apply drop shadow
  const rgba = hexToRgba(s.shadowColor || DEFAULTS.shadowColor, s.shadowOpacity ?? DEFAULTS.shadowOpacity);
  textEl.style.textShadow = `${s.shadowOffsetX ?? 0}px ${s.shadowOffsetY ?? 0}px ${s.shadowBlur ?? 0}px ${rgba}`;

  root.style.justifyContent = s.textAlign === "left" ? "flex-start" : s.textAlign === "right" ? "flex-end" : "center";
  root.style.alignItems = s.verticalAlign;
  root.style.padding = `0px`;
  // apply edge margin relative to alignment
  const left = s.textAlign === "left" ? s.padding : s.textAlign === "center" ? s.padding : 0;
  const right = s.textAlign === "right" ? s.padding : s.textAlign === "center" ? s.padding : 0;
  const top = s.verticalAlign === "flex-start" ? s.padding : s.verticalAlign === "center" ? s.padding : 0;
  const bottom = s.verticalAlign === "flex-end" ? s.padding : s.verticalAlign === "center" ? s.padding : 0;
  textEl.style.margin = `${top}px ${right}px ${bottom}px ${left}px`;
  root.style.pointerEvents = "none";
  // Click-through behavior
  const enabled = s.clickThrough ?? DEFAULTS.clickThrough;
  root.style.pointerEvents = enabled ? "none" : "auto";
  invoke("set_click_through", { enabled }).catch(() => {});
  // Move to selected display
  invoke("set_overlay_display", { which: s.display }).catch(() => {});
}

async function loadSettings(): Promise<Settings> {
  const data = (await store.get<Partial<Settings>>("settings")) || {};
  return { ...DEFAULTS, ...data };
}

window.addEventListener("DOMContentLoaded", async () => {
  store = await Store.load(".widget-settings.json");
  currentSettings = await loadSettings();
  currentTheme = (await store.get<ThemeMode>("uiTheme")) ?? "system";
  log("initial settings", currentSettings);
  applySettings(currentSettings);

  await listen<Settings>("settings-changed", (e) => {
    log("settings-changed event", e.payload);
    applySettings(e.payload);
    store.set("settings", e.payload).then(() => store.save());
  });

  await listen<ThemeMode>("settings-theme-changed", (e) => {
    log("theme changed", e.payload);
    currentTheme = e.payload;
    store.set("uiTheme", currentTheme).then(() => store.save());
  });

  await listen("request-settings", () => {
    log("settings window requested state");
    emitTo("settings", "settings-data", { settings: currentSettings, theme: currentTheme }).catch((err) => {
      console.error("[overlay] failed to emit settings-data", err);
    });
  });
});

function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '').trim();
  const bigint = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  const a = Math.min(Math.max(alpha, 0), 1);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
