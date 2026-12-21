import { invoke } from "@tauri-apps/api/core";
import { FONTS, WEIGHT_NAMES, type AppState, type Monitor, type Settings, type ThemeMode } from "./config";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const TEXT_FIELDS = ["text", "fontFamily", "fontWeight", "color", "textAlign", "verticalAlign", "display", "shadowColor"] as const;
const NUMBER_FIELDS = ["fontSize", "letterSpacing", "padding", "shadowOpacity", "shadowOffsetX", "shadowOffsetY", "shadowBlur"] as const;

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const field = (id: string) => el<Field>(id);

let settings: Settings;
let theme: ThemeMode;
/** What was showing when the window opened, for "Undo changes". */
let original: { settings: Settings; theme: ThemeMode };

function addOption(select: HTMLElement, value: string, label: string) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label;
  select.appendChild(option);
}

function populateFamilies() {
  for (const family of Object.keys(FONTS)) {
    addOption(el("fontFamily"), family, family === "system-ui" ? "System UI" : family);
  }
}

/** Offer only weights the family has, keeping the closest to the wanted one. */
function populateWeights(family: string, wanted: string) {
  const weights = FONTS[family] ?? [400, 700];
  const select = field("fontWeight");
  select.replaceChildren();
  for (const w of weights) addOption(select, String(w), WEIGHT_NAMES[w]);
  const target = Number(wanted) || 400;
  const closest = weights.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
  select.value = String(closest);
}

function populateDisplays(monitors: Monitor[], selected: string) {
  const select = el("display");
  addOption(select, "primary", "Primary display");
  monitors
    .filter((m) => !m.primary)
    .forEach((m, i) => {
      // Older versions saved "secondary"; keep that value for the first one.
      const value = i === 0 && selected === "secondary" ? "secondary" : m.id;
      const number = m.id.match(/\d+$/)?.[0] ?? String(i + 2);
      addOption(select, value, `Display ${number} (${m.width} × ${m.height})`);
    });
  if (![...select.querySelectorAll("option")].some((o) => o.value === selected)) {
    addOption(select, selected, "Not available (using primary)");
  }
}

function fillForm(s: Settings) {
  populateWeights(s.fontFamily, s.fontWeight);
  for (const id of TEXT_FIELDS) if (id !== "fontWeight") field(id).value = s[id];
  for (const id of NUMBER_FIELDS) field(id).value = String(s[id]);
}

/** Blank or half-typed numbers keep their previous value. */
function readForm(): Settings {
  const next: Settings = { ...settings };
  for (const id of TEXT_FIELDS) (next as Record<string, unknown>)[id] = field(id).value;
  for (const id of NUMBER_FIELDS) {
    const input = el<HTMLInputElement>(id);
    const value = input.valueAsNumber;
    if (!Number.isFinite(value)) continue;
    next[id] = Math.min(Number(input.max), Math.max(Number(input.min), value));
  }
  return next;
}

function showError(message: string, err?: unknown) {
  if (err !== undefined) console.error(message, err);
  el("error").textContent = message;
}

async function save() {
  settings = readForm();
  try {
    await invoke("update_settings", { settings });
    showError("");
  } catch (err) {
    showError("Couldn't save your changes.", err);
  }
}

function showTheme(mode: ThemeMode) {
  theme = mode;
  document.documentElement.dataset.theme = mode;
  document.querySelectorAll<HTMLButtonElement>(".seg").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.value === mode));
  });
}

async function setTheme(mode: ThemeMode) {
  showTheme(mode);
  try {
    await invoke("update_theme", { theme: mode });
  } catch (err) {
    showError("Couldn't save the theme.", err);
  }
}

async function start() {
  const state = await invoke<AppState>("get_state");
  settings = state.settings;
  original = { settings: { ...state.settings }, theme: state.theme };

  populateFamilies();
  populateDisplays(state.monitors, settings.display);
  fillForm(settings);
  showTheme(state.theme);
  el<HTMLInputElement>("autostart").checked = state.autostart;
  el("version").textContent = `Float Notes version ${state.version} by James Pye`;

  for (const id of [...TEXT_FIELDS, ...NUMBER_FIELDS]) {
    field(id).addEventListener("input", () => {
      if (id === "fontFamily") populateWeights(field(id).value, settings.fontWeight);
      void save();
    });
  }
  // Leaving a number field shows the value actually in use.
  for (const id of NUMBER_FIELDS) {
    field(id).addEventListener("change", () => (field(id).value = String(settings[id])));
  }

  document.querySelectorAll<HTMLButtonElement>(".seg").forEach((b) => {
    b.addEventListener("click", () => void setTheme(b.dataset.value as ThemeMode));
  });

  el<HTMLInputElement>("autostart").addEventListener("change", async (e) => {
    const box = e.target as HTMLInputElement;
    try {
      box.checked = await invoke<boolean>("set_autostart", { enabled: box.checked });
      showError("");
    } catch (err) {
      box.checked = !box.checked;
      showError("Couldn't change the Windows startup setting.", err);
    }
  });

  el("reset").addEventListener("click", async () => {
    settings = { ...original.settings };
    fillForm(settings);
    await save();
    if (theme !== original.theme) await setTheme(original.theme);
  });

  el("close").addEventListener("click", async () => {
    await save();
    await invoke("close_window");
  });
}

start().catch((err) => showError("Couldn't load your settings.", err));
