import { emit, emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow, PhysicalSize } from "@tauri-apps/api/window";
import { isEnabled as isAutostartEnabled, enable as enableAutostart, disable as disableAutostart } from "@tauri-apps/plugin-autostart";
import { DEFAULTS, FONT_MANIFEST, type Settings } from "./config";

type ThemeMode = "system" | "light" | "dark";
type RemoteState = { settings: Settings; theme: ThemeMode };

const log = (...args: unknown[]) => console.log("[settings]", ...args);

let currentSettings: Settings = DEFAULTS;
let currentTheme: ThemeMode = "system";
let ready = false;
let baselineSettings: Settings = DEFAULTS;
let baselineTheme: ThemeMode = "system";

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
    const weights = Object.keys(entry.static)
      .map((w) => Number(w))
      .sort((a, b) => a - b);
    for (const w of weights) {
      const url = entry.static[w]!;
      css += `@font-face{font-family:'${family}';src:url('${url}') format('truetype');font-weight:${w};font-style:normal;font-display:swap;}`;
    }
  }
  if (entry.italicStatic) {
    const weights = Object.keys(entry.italicStatic)
      .map((w) => Number(w))
      .sort((a, b) => a - b);
    for (const w of weights) {
      const url = entry.italicStatic[w]!;
      css += `@font-face{font-family:'${family}';src:url('${url}') format('truetype');font-weight:${w};font-style:italic;font-display:swap;}`;
    }
  }
  style.textContent = css;
  document.head.appendChild(style);
}

function populateFamilies() {
  const sel = document.getElementById("fontFamily") as HTMLSelectElement | null;
  if (!sel) return;
  sel.innerHTML = "";
  const families = ["system-ui", ...Object.keys(FONT_MANIFEST)];
  for (const f of families) {
    const opt = document.createElement("option");
    opt.value = f;
    opt.textContent = f === "system-ui" ? "System UI" : f;
    sel.appendChild(opt);
  }
}

function populateWeights(family: string, current?: string) {
  const sel = document.getElementById("fontWeight") as HTMLSelectElement | null;
  if (!sel) return;
  sel.innerHTML = "";
  const entry = FONT_MANIFEST[family];
  let weights: number[] = [];
  if (family === "system-ui") {
    weights = [300, 400, 500, 600, 700];
  } else if (entry?.variable) {
    weights = [100, 200, 300, 400, 500, 600, 700, 800, 900];
  } else if (entry) {
    const staticWeights = entry.static ? Object.keys(entry.static).map((n) => Number(n)) : [];
    const italicWeights = entry.italicStatic ? Object.keys(entry.italicStatic).map((n) => Number(n)) : [];
    weights = [...new Set([...staticWeights, ...italicWeights])].sort((a, b) => a - b);
  }
  if (weights.length === 0) weights = [400, 700];
  for (const w of weights) {
    const opt = document.createElement("option");
    opt.value = String(w);
    opt.textContent = ({ 100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black" } as Record<number, string>)[w] || String(w);
    sel.appendChild(opt);
  }
  if (current && weights.includes(Number(current))) sel.value = current;
}

function bindInput<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

function toSettings(): Settings {
  const text = ((document.getElementById("text") as HTMLTextAreaElement | HTMLInputElement | null)?.value || DEFAULTS.text).toString();
  const fontFamily = bindInput<HTMLSelectElement>("fontFamily").value;
  const fontSize = Number(bindInput<HTMLInputElement>("fontSize").value) || DEFAULTS.fontSize;
  const letterSpacing = Number(bindInput<HTMLInputElement>("letterSpacing").value || DEFAULTS.letterSpacing);
  const color = bindInput<HTMLInputElement>("color").value || DEFAULTS.color;
  const fontWeight = bindInput<HTMLSelectElement>("fontWeight").value;
  const textAlign = bindInput<HTMLSelectElement>("textAlign").value as Settings["textAlign"];
  const verticalAlign = bindInput<HTMLSelectElement>("verticalAlign").value as Settings["verticalAlign"];
  const paddingValue = bindInput<HTMLInputElement>("padding").value;
  const parsedPadding = paddingValue.trim() === "" ? DEFAULTS.padding : Number(paddingValue);
  const padding = Number.isFinite(parsedPadding) ? parsedPadding : DEFAULTS.padding;
  const display = bindInput<HTMLSelectElement>("display").value as Settings["display"];
  const shadowColor = bindInput<HTMLInputElement>("shadowColor").value || DEFAULTS.shadowColor;
  const shadowOpacity = Number(bindInput<HTMLInputElement>("shadowOpacity").value || DEFAULTS.shadowOpacity);
  const shadowOffsetX = Number(bindInput<HTMLInputElement>("shadowOffsetX").value || DEFAULTS.shadowOffsetX);
  const shadowOffsetY = Number(bindInput<HTMLInputElement>("shadowOffsetY").value || DEFAULTS.shadowOffsetY);
  const shadowBlur = Number(bindInput<HTMLInputElement>("shadowBlur").value || DEFAULTS.shadowBlur);
  const clickThrough = (document.getElementById("clickThrough") as HTMLInputElement | null)?.checked ?? DEFAULTS.clickThrough;
  return { text, fontFamily, fontSize, letterSpacing, color, fontWeight, textAlign, verticalAlign, padding, display, shadowColor, shadowOpacity, shadowOffsetX, shadowOffsetY, shadowBlur, clickThrough };
}

function fillForm(state: Settings) {
  (document.getElementById("text") as HTMLTextAreaElement | HTMLInputElement | null)!.value = state.text;
  bindInput<HTMLSelectElement>("fontFamily").value = state.fontFamily;
  populateWeights(state.fontFamily, state.fontWeight);
  bindInput<HTMLInputElement>("fontSize").value = String(state.fontSize);
  bindInput<HTMLInputElement>("letterSpacing").value = String(state.letterSpacing ?? DEFAULTS.letterSpacing);
  bindInput<HTMLInputElement>("color").value = state.color;
  bindInput<HTMLSelectElement>("textAlign").value = state.textAlign;
  bindInput<HTMLSelectElement>("verticalAlign").value = state.verticalAlign;
  bindInput<HTMLInputElement>("padding").value = String(state.padding);
  bindInput<HTMLSelectElement>("display").value = state.display;
  bindInput<HTMLInputElement>("shadowColor").value = state.shadowColor;
  bindInput<HTMLInputElement>("shadowOpacity").value = String(state.shadowOpacity);
  bindInput<HTMLInputElement>("shadowOffsetX").value = String(state.shadowOffsetX);
  bindInput<HTMLInputElement>("shadowOffsetY").value = String(state.shadowOffsetY);
  bindInput<HTMLInputElement>("shadowBlur").value = String(state.shadowBlur);
  const ct = document.getElementById("clickThrough") as HTMLInputElement | null;
  if (ct) ct.checked = state.clickThrough;
}

function applyRemoteState(payload: RemoteState) {
  currentSettings = payload.settings;
  currentTheme = payload.theme;
  log("applying remote state", currentSettings);
  baselineSettings = { ...payload.settings };
  baselineTheme = payload.theme;
  fillForm(currentSettings);
  injectFontFaces(currentSettings.fontFamily);
  bindInput<HTMLSelectElement>("themeMode").value = currentTheme;
  applyTheme(currentTheme);
  ready = true;
}

function applyTheme(mode: ThemeMode) {
  if (mode === "system") document.body.removeAttribute("data-theme");
  else document.body.setAttribute("data-theme", mode);
}

async function broadcastSettings() {
  if (!ready) return;
  currentSettings = toSettings();
  log("broadcast settings", currentSettings);
  await emit("settings-changed", currentSettings);
}

function broadcastLiveSettings() {
  if (!ready) return;
  currentSettings = toSettings();
  log("live update", currentSettings);
  emit("settings-changed", currentSettings);
}

function broadcastTheme(mode: ThemeMode) {
  currentTheme = mode;
  applyTheme(mode);
  log("broadcast theme", mode);
  emit("settings-theme-changed", mode);
}

window.addEventListener("DOMContentLoaded", async () => {
  const settingsWindow = getCurrentWindow();
  await settingsWindow.setSize(new PhysicalSize(1000, 850));
  await settingsWindow.setFocus();

  populateFamilies();
  fillForm(currentSettings);
  log("DOM ready, awaiting overlay state");

  await listen<RemoteState>("settings-data", (event) => {
    if (event.payload) {
      log("settings-data received", event.payload);
      applyRemoteState(event.payload);
    } else {
      log("settings-data payload missing");
    }
  });

  emitTo("main", "request-settings", null).catch((err) => {
    console.error("[settings] failed to request settings", err);
  });

  bindInput<HTMLButtonElement>("close").addEventListener("click", async () => {
    log("close clicked");
    try {
      await broadcastSettings();
    } catch (err) {
      console.error("[settings] failed to broadcast before closing", err);
    }
    try {
      await settingsWindow.close();
    } catch (err) {
      console.error("[settings] failed to close window", err);
    }
  });

  bindInput<HTMLButtonElement>("reset").addEventListener("click", async () => {
    if (!ready) return;
    currentSettings = { ...baselineSettings };
    currentTheme = baselineTheme;
    log("reset clicked");
    fillForm(currentSettings);
    bindInput<HTMLSelectElement>("themeMode").value = currentTheme;
    applyTheme(currentTheme);
    await emit("settings-changed", currentSettings);
  });

  bindInput<HTMLSelectElement>("themeMode").addEventListener("change", (e) => {
    const mode = (e.target as HTMLSelectElement).value as ThemeMode;
    log("theme selector changed", mode);
    broadcastTheme(mode);
  });

  const inputs = document.querySelectorAll("input, select, textarea");
  inputs.forEach((input) => {
    input.addEventListener("input", broadcastLiveSettings);
    input.addEventListener("change", broadcastLiveSettings);
  });

  bindInput<HTMLSelectElement>("fontFamily").addEventListener("change", (e) => {
    const family = (e.target as HTMLSelectElement).value;
    const currentWeight = bindInput<HTMLSelectElement>("fontWeight").value;
    populateWeights(family, currentWeight);
    injectFontFaces(family);
    broadcastLiveSettings();
  });

  (async () => {
    const autostartEl = document.getElementById("autostart") as HTMLInputElement | null;
    if (autostartEl) {
      try {
        autostartEl.checked = await isAutostartEnabled();
      } catch (error) {
        console.error("Autostart check failed:", error);
      }
      autostartEl.addEventListener("change", async (event) => {
        const checked = (event.target as HTMLInputElement).checked;
        try {
          if (checked) await enableAutostart();
          else await disableAutostart();
        } catch (err) {
          console.error("Autostart toggle failed:", err);
        }
      });
    }
  })();
});
