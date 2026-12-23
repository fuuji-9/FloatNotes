import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  closestWeight,
  COLORS,
  FONTS,
  LOOKS,
  SHADOWS,
  SPOT_NAMES,
  WEIGHT_NAMES,
  type AppState,
  type Doc,
  type Monitor,
  type Note,
  type ThemeMode,
} from "./config";
import { fontStyle, HORIZONTAL, renderNotes, rgba, VERTICAL } from "./render";
import { addBoxes, hasDone, hasTasks, removeBoxes, removeDone, setDone, setUpTaskTyping, taskAt, withoutBox } from "./tasks";

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => el<HTMLInputElement>(id);

let doc: Doc;
let app: AppState;
/** Id of the note being edited. */
let selected = "";
let screen = { width: 1920, height: 1040 };
/** Controls register here to be brought in line with the current note. */
const syncers: ((note: Note) => void)[] = [];

const current = () => doc.notes.find((n) => n.id === selected);
const isMac = () => app.platform === "macos";

// ---------------------------------------------------------------------------
// Saving and history

type Moment = { notes: Note[]; selected: string };
let past: Moment[] = [];
let future: Moment[] = [];
let lastEdit = { key: "", at: 0 };

const moment = (): Moment => ({ notes: structuredClone(doc.notes), selected });

/** Call before changing notes. Quick edits to one thing count as one step. */
function remember(key = "") {
  const now = Date.now();
  const same = key !== "" && key === lastEdit.key && now - lastEdit.at < 1000;
  lastEdit = { key, at: now };
  if (same) return;
  past.push(moment());
  if (past.length > 200) past.shift();
  future = [];
}

function travel(from: Moment[], to: Moment[]) {
  const target = from.pop();
  if (!target) return;
  to.push(moment());
  doc.notes = target.notes;
  selected = target.selected;
  lastEdit = { key: "", at: 0 };
  hideToast();
  void save();
  showPage("notes");
}
const undo = () => travel(past, future);
const redo = () => travel(future, past);

function showError(message: string, err?: unknown) {
  if (err !== undefined) console.error(message, err);
  el("error").textContent = message;
}

async function save() {
  try {
    await invoke("save_doc", { doc });
    showError("");
  } catch (err) {
    showError("Couldn't save your changes.", err);
  }
}

/** Change the current note, save it and redraw. */
function edit(patch: Partial<Note>, key = Object.keys(patch).join()) {
  const note = current();
  if (!note) return;
  remember(`${note.id}:${key}`);
  Object.assign(note, patch);
  void save();
  sync();
}

let toastTimer = 0;
function toast(message: string) {
  el("toast-text").textContent = message;
  el("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(hideToast, 8000);
}
function hideToast() {
  el("toast").hidden = true;
}

// ---------------------------------------------------------------------------
// Notes

const title = (note: Note) =>
  note.text
    .split("\n")
    .map((line) => withoutBox(line).trim())
    .find(Boolean) ?? "Empty note";

async function addNote(command: "add_note" | "add_todo" = "add_note") {
  try {
    selected = await invoke<string>(command);
    showPage("notes");
    focusText();
  } catch (err) {
    showError(typeof err === "string" && err ? err : "Couldn't add a note.", err);
  }
}

/** Carry on writing from the end of the note. */
function focusText() {
  const box = el<HTMLTextAreaElement>("text");
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
}

function toggleBoxes() {
  const note = current();
  if (!note) return;
  if (hasTasks(note.text)) edit({ text: removeBoxes(note.text) });
  // Boxes only line up when the lines start at the same place.
  else edit({ text: addBoxes(note.text), lineAlign: note.lineAlign === "auto" ? "left" : note.lineAlign });
  focusText();
}

function toggleTask({ id, line, done }: { id: string; line: number; done: boolean }) {
  const note = doc.notes.find((n) => n.id === id);
  if (!note) return;
  remember();
  note.text = setDone(note.text, line, !done);
  void save();
  sync();
}

function duplicateNote() {
  const note = current();
  if (!note) return;
  if (doc.notes.length >= 50) return showError("You can have up to 50 notes.");
  remember();
  let n = 1;
  while (doc.notes.some((other) => other.id === `note-${n}`)) n++;
  const copy = { ...note, id: `note-${n}` };
  doc.notes.splice(doc.notes.indexOf(note) + 1, 0, copy);
  selected = copy.id;
  void save();
  sync();
}

function deleteNote() {
  const note = current();
  if (!note) return;
  remember();
  const at = doc.notes.indexOf(note);
  doc.notes.splice(at, 1);
  selected = (doc.notes[at] ?? doc.notes[at - 1])?.id ?? "";
  void save();
  sync();
  toast("Note deleted");
}

function toggleNote(id: string) {
  const note = doc.notes.find((n) => n.id === id);
  if (!note) return;
  remember();
  note.visible = !note.visible;
  void save();
  sync();
}

function setHidden(hidden: boolean) {
  doc.hidden = hidden;
  void save();
  sync();
}

const EYE = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 10c2-3.700 4.700-5.500 8-5.500s6 1.800 8 5.500c-2 3.700-4.700 5.500-8 5.500S4 13.700 2 10z"/><circle cx="10" cy="10" r="2.400"/></svg>`;
const EYE_OFF = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.500 8.500c2 2.700 4.500 4 7.500 4s5.500-1.300 7.500-4M10 12.500v3M5.600 11.500l-1.600 2.400M14.400 11.500l1.600 2.400"/></svg>`;

function drawList() {
  const list = el("list");
  // Rebuilding would drop keyboard focus, so put it back on the same button.
  const focused = list.contains(document.activeElement)
    ? (document.activeElement as HTMLElement).dataset.key
    : undefined;
  list.replaceChildren(
    ...doc.notes.map((note) => {
      const li = document.createElement("li");
      const isCurrent = note.id === selected && !el("page-notes").hidden;
      li.classList.toggle("current", isCurrent);
      li.classList.toggle("off", !note.visible);

      const pick = document.createElement("button");
      pick.type = "button";
      pick.className = "pick";
      pick.dataset.key = `pick:${note.id}`;
      pick.textContent = title(note);
      if (isCurrent) pick.setAttribute("aria-current", "true");
      pick.addEventListener("click", () => {
        selected = note.id;
        showPage("notes");
      });

      const eye = document.createElement("button");
      eye.type = "button";
      eye.className = "eye";
      eye.dataset.key = `eye:${note.id}`;
      eye.innerHTML = note.visible ? EYE : EYE_OFF;
      eye.title = note.visible ? "Hide this note" : "Show this note";
      eye.setAttribute("aria-label", `${eye.title}: ${title(note)}`);
      eye.addEventListener("click", () => toggleNote(note.id));

      li.append(pick, eye);
      return li;
    }),
  );
  if (focused) {
    [...list.querySelectorAll<HTMLElement>("button")].find((b) => b.dataset.key === focused)?.focus();
  }
}

// ---------------------------------------------------------------------------
// Preview

function drawPreview() {
  fitPreview();
  const root = el("screen");
  // The note being edited stays in view even while it is switched off.
  renderNotes(root, doc.notes.filter((n) => n.visible || n.id === selected), "Your note");
  for (const note of root.querySelectorAll<HTMLElement>(".text-widget")) {
    note.classList.toggle("current", note.dataset.id === selected);
  }
  const box = root.querySelector<HTMLElement>(".text-widget.current");
  const tooBig = !!box && (box.offsetHeight > screen.height || box.scrollWidth > screen.width);
  const off = current()?.visible === false;
  el("preview-hint").textContent = tooBig
    ? "This note is bigger than your screen"
    : off
      ? "This note is switched off"
      : "Drag a note to move it";
}

function fitPreview() {
  const fit = el("stage-fit");
  const scale = Math.min((fit.clientWidth - 4) / screen.width, (fit.clientHeight - 4) / screen.height);
  if (scale <= 0) return;
  Object.assign(el("stage").style, { width: `${screen.width * scale}px`, height: `${screen.height * scale}px` });
  const root = el("screen");
  Object.assign(root.style, {
    width: `${screen.width}px`,
    height: `${screen.height}px`,
    transform: `scale(${scale})`,
  });
  root.style.setProperty("--px", String(1 / scale));
}

function setUpDragging() {
  const stage = el("stage");
  const zones = el("zones");
  for (let i = 0; i < 9; i++) zones.append(document.createElement("i"));

  stage.addEventListener("pointerdown", (down) => {
    const id = (down.target as HTMLElement).closest<HTMLElement>(".text-widget")?.dataset.id;
    if (!id || down.button !== 0) return;
    down.preventDefault();
    const task = taskAt(down.target);
    if (id !== selected) {
      selected = id;
      sync();
    }
    // Selecting redraws the preview, so look the element up afterwards.
    const note = el("screen").querySelector<HTMLElement>(".text-widget.current");
    if (!note) return;
    const scale = stage.clientWidth / screen.width;
    let zone = -1;

    const move = (e: PointerEvent) => {
      const dx = e.clientX - down.clientX;
      const dy = e.clientY - down.clientY;
      if (zone < 0 && Math.hypot(dx, dy) < 4) return;
      stage.classList.add("moving");
      note.classList.add("dragging");
      note.style.transform = `translate(${dx / scale}px, ${dy / scale}px)`;
      const box = stage.getBoundingClientRect();
      const third = (at: number, size: number) => Math.min(2, Math.max(0, Math.floor((at / size) * 3)));
      zone = third(e.clientY - box.top, box.height) * 3 + third(e.clientX - box.left, box.width);
      [...zones.children].forEach((z, i) => z.classList.toggle("over", i === zone));
    };
    const stop = (dropped: boolean) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      stage.classList.remove("moving");
      if (dropped && zone >= 0) moveTo(zone);
      else if (dropped && task) toggleTask(task);
      else drawPreview();
    };
    const up = () => stop(true);
    const cancel = () => stop(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  });
}

function moveTo(zone: number) {
  const textAlign = HORIZONTAL[zone % 3];
  const verticalAlign = VERTICAL[Math.floor(zone / 3)];
  const note = current();
  if (note?.textAlign === textAlign && note.verticalAlign === verticalAlign) return drawPreview();
  edit({ textAlign, verticalAlign });
}

function setScene(scene: string) {
  el("stage").dataset.scene = scene;
  localStorage.setItem("scene", scene);
  document.querySelectorAll<HTMLElement>(".scenes button").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.scene === scene));
  });
}

// ---------------------------------------------------------------------------
// Style controls

type NumberKey = { [K in keyof Note]: Note[K] extends number ? K : never }[keyof Note];
type SliderOptions = {
  label: string;
  /** Reach of the slider. The number box can go on to `limits`. */
  range: [number, number];
  limits?: [number, number];
  step?: number;
  unit?: string;
  /** Shown value for each stored one, such as 100 to show 0.5 as 50%. */
  times?: number;
};

function slider(parent: string, key: NumberKey, o: SliderOptions) {
  const times = o.times ?? 1;
  const [min, max] = o.limits ?? o.range;
  const row = document.createElement("div");
  row.className = "slider";
  row.innerHTML = `<label></label><span><input type="number" /></span><input type="range" />`;
  const label = row.querySelector("label")!;
  const box = row.querySelector<HTMLInputElement>("input[type=number]")!;
  const range = row.querySelector<HTMLInputElement>("input[type=range]")!;
  label.textContent = o.label;
  label.htmlFor = box.id = `${key}-value`;
  range.setAttribute("aria-label", o.label);
  Object.assign(range, { min: String(o.range[0]), max: String(o.range[1]), step: String(o.step ?? 1) });
  Object.assign(box, { min: String(min), max: String(max), step: String(o.step ?? 1) });
  if (o.unit) box.after(o.unit);

  const show = (note: Note) => String(Math.round(note[key] * times * 100) / 100);
  range.addEventListener("input", () => edit({ [key]: range.valueAsNumber / times }));
  box.addEventListener("input", () => {
    // A blank or half-typed number keeps the previous value.
    if (!Number.isFinite(box.valueAsNumber)) return;
    edit({ [key]: Math.min(max, Math.max(min, box.valueAsNumber)) / times });
  });
  // Leaving the box shows the value actually in use.
  box.addEventListener("change", () => {
    const note = current();
    if (note) box.value = show(note);
  });
  syncers.push((note) => {
    range.value = show(note);
    if (document.activeElement !== box) box.value = show(note);
  });
  el(parent).append(row);
}

/** A row of colours, ending in a picker for any other. */
function swatches(key: "color" | "cardColor" | "shadowColor", toPatch = (value: string): Partial<Note> => ({ [key]: value })) {
  const row = el(key);
  const buttons = Object.entries(COLORS).map(([name, value]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.title = name;
    b.setAttribute("aria-label", name);
    b.style.background = value;
    b.addEventListener("click", () => edit(toPatch(value), key));
    row.append(b);
    return { b, value };
  });
  const custom = document.createElement("label");
  custom.className = "custom";
  custom.title = "Any colour";
  const picker = document.createElement("input");
  picker.type = "color";
  picker.setAttribute("aria-label", "Any colour");
  picker.addEventListener("input", () => edit(toPatch(picker.value), key));
  custom.append(picker);
  row.append(custom);
  syncers.push((note) => {
    const value = note[key].toLowerCase();
    picker.value = value;
    for (const s of buttons) s.b.setAttribute("aria-pressed", String(s.value === value));
    custom.classList.toggle("on", !buttons.some((s) => s.value === value));
    custom.style.setProperty("--picked", value);
  });
}

/** Buttons of which the one matching the note is pressed. */
function choices<T>(parent: string, items: [string, T][], isOn: (note: Note, item: T) => boolean, pick: (item: T) => void, build?: (b: HTMLButtonElement, name: string, item: T) => void) {
  const buttons = items.map(([name, item]) => {
    const b = document.createElement("button");
    b.type = "button";
    if (build) build(b, name, item);
    else b.textContent = name;
    b.addEventListener("click", () => pick(item));
    el(parent).append(b);
    return { b, item };
  });
  syncers.push((note) => {
    for (const { b, item } of buttons) b.setAttribute("aria-pressed", String(isOn(note, item)));
  });
}

const matches = (note: Note, patch: Partial<Note>) =>
  Object.entries(patch).every(([key, value]) => note[key as keyof Note] === value);

function buildControls() {
  choices("looks", Object.entries(LOOKS), matches, (look) => edit({ ...look }), (b, name, look) => {
    const sample = document.createElement("span");
    sample.className = "sample";
    sample.dataset.scene = "dusk";
    const letters = document.createElement("b");
    letters.textContent = "Aa";
    letters.classList.toggle("card", look.card);
    Object.assign(letters.style, fontStyle(look), {
      fontSize: look.card ? "17px" : "27px",
      color: look.color,
      background: look.card ? rgba(look.cardColor, look.cardOpacity) : "",
      textShadow: `0 1px ${look.shadowBlur / 3}px ${rgba(look.shadowColor, look.shadowOpacity)}`,
    });
    sample.append(letters);
    b.append(sample, name);
  });

  const spots = VERTICAL.flatMap((v) => HORIZONTAL.map((h) => ({ h, v })));
  choices(
    "grid9",
    spots.map((s, i) => [
      s.h === "center" && s.v === "center" ? "Center" : s.v === "center" ? `Center ${SPOT_NAMES[s.h]}` : `${SPOT_NAMES[s.v]} ${SPOT_NAMES[s.h]}`,
      { ...s, i },
    ]),
    (note, s) => note.textAlign === s.h && note.verticalAlign === s.v,
    (s) => moveTo(s.i),
    (b, name) => {
      b.title = name;
      b.setAttribute("aria-label", name);
    },
  );
  slider("position-sliders", "padding", { label: "Edge gap", range: [0, 300], limits: [0, 1000] });
  slider("position-sliders", "maxWidth", { label: "Widest", range: [10, 100], unit: "%" });

  choices(
    "fonts",
    Object.keys(FONTS).map((f) => [f === "system-ui" ? "System" : f.replace("Instrument Serif Italic", "Instrument Italic"), f]),
    (note, family) => note.fontFamily === family,
    (fontFamily) => edit({ fontFamily, fontWeight: closestWeight(fontFamily, current()?.fontWeight ?? "400") }),
    (b, name, family) => {
      b.textContent = b.title = name;
      Object.assign(b.style, fontStyle({ fontFamily: family, fontWeight: "400" }));
    },
  );
  slider("size-slider", "fontSize", { label: "Size", range: [12, 240], limits: [8, 1000] });
  const weight = el<HTMLSelectElement>("fontWeight");
  weight.addEventListener("change", () => edit({ fontWeight: weight.value }));
  syncers.push((note) => {
    const weights = FONTS[note.fontFamily] ?? [400, 700];
    weight.replaceChildren(...weights.map((w) => new Option(WEIGHT_NAMES[w], String(w))));
    weight.value = closestWeight(note.fontFamily, note.fontWeight);
    weight.disabled = weights.length < 2;
  });
  const lines = el<HTMLSelectElement>("lineAlign");
  lines.addEventListener("change", () => edit({ lineAlign: lines.value as Note["lineAlign"] }));
  syncers.push((note) => (lines.value = note.lineAlign));
  swatches("color", (color) => {
    const note = current()!;
    // A glow is the colour of the text, so it follows along.
    return matches(note, SHADOWS.Glow(note)) ? { color, shadowColor: color } : { color };
  });
  slider("spacing-sliders", "letterSpacing", { label: "Between letters", range: [-10, 30], limits: [-25, 100], step: 0.5 });
  slider("spacing-sliders", "lineHeight", { label: "Between lines", range: [0.7, 3], step: 0.05 });

  input("card").addEventListener("change", () => edit({ card: input("card").checked }));
  syncers.push((note) => {
    input("card").checked = note.card;
    el("card-options").hidden = !note.card;
  });
  swatches("cardColor");
  slider("card-sliders", "cardOpacity", { label: "Opacity", range: [0, 100], times: 100, unit: "%" });

  choices("shadows", Object.entries(SHADOWS), (note, shadow) => matches(note, shadow(note)), (shadow) => {
    const note = current();
    if (note) edit(shadow(note));
  });
  swatches("shadowColor");
  slider("shadow-sliders", "shadowOpacity", { label: "Opacity", range: [0, 100], times: 100, unit: "%" });
  slider("shadow-sliders", "shadowBlur", { label: "Blur", range: [0, 80], limits: [0, 200] });
  slider("shadow-sliders", "shadowOffsetX", { label: "Move right", range: [-40, 40], limits: [-200, 200] });
  slider("shadow-sliders", "shadowOffsetY", { label: "Move down", range: [-40, 40], limits: [-200, 200] });

  const text = el<HTMLTextAreaElement>("text");
  setUpTaskTyping(text);
  text.addEventListener("input", () => edit({ text: text.value }));
  syncers.push((note) => {
    // Setting the same value would move the cursor to the end.
    if (text.value !== note.text) text.value = note.text;
    el("boxes").textContent = hasTasks(note.text) ? "Remove tick boxes" : "Add tick boxes";
    el("clear-done").hidden = !hasDone(note.text);
  });
  input("visible").addEventListener("change", () => toggleNote(selected));
  syncers.push((note) => (input("visible").checked = note.visible));
}

// ---------------------------------------------------------------------------
// Settings page

/** Wording that depends on the system. */
const startupLabel = () => (isMac() ? "Start at login" : "Start with Windows");

function displayName(m: Monitor, index: number): string {
  const name = m.name || `Display ${m.id.match(/\d+$/)?.[0] ?? index + 2}`;
  return `${name} (${m.width} × ${m.height})`;
}

function fillDisplays() {
  const others = app.monitors.filter((m) => !m.primary);
  const select = el<HTMLSelectElement>("display");
  select.replaceChildren(
    new Option("Main display", "primary"),
    // Version 1.0 could save "secondary"; keep that value for the first one.
    ...others.map((m, i) => new Option(displayName(m, i), i === 0 && doc.display === "secondary" ? "secondary" : m.id)),
  );
  if (![...select.options].some((o) => o.value === doc.display)) {
    select.append(new Option("Not connected (using main display)", doc.display));
  }
  select.value = doc.display;
}

function keys(combo: string): HTMLElement {
  const dd = document.createElement("dd");
  for (const key of combo.split("+")) {
    const kbd = document.createElement("kbd");
    kbd.textContent = isMac() ? ({ Ctrl: "⌃", Alt: "⌥", Cmd: "⌘", Shift: "⇧" }[key] ?? key) : key;
    dd.append(kbd);
  }
  return dd;
}

function fillShortcuts() {
  const main = isMac() ? "Cmd" : "Ctrl";
  const fill = (id: string, rows: [string, string][]) =>
    el(id).replaceChildren(
      ...rows.flatMap(([label, combo]) => {
        const dt = document.createElement("dt");
        dt.textContent = label;
        if (doc.shortcuts && app.takenShortcuts.includes(combo)) {
          const taken = document.createElement("span");
          taken.className = "taken";
          taken.textContent = "Another app is using this one";
          dt.append(taken);
        }
        return [dt, keys(combo)];
      }),
    );
  // Keep in step with SHORTCUT_EDIT and SHORTCUT_TOGGLE in main.rs.
  fill("global-keys", [["Open Float Notes", "Ctrl+Alt+N"], ["Show or hide your notes", "Ctrl+Alt+H"]]);
  fill("window-keys", [["New note", `${main}+N`], ["Undo", `${main}+Z`], ["Redo", `${main}+Shift+Z`], ["Close", `${main}+W`]]);
  el("global-keys").classList.toggle("off", !doc.shortcuts);
}

/** Ask again for what the app only knows once it has acted, like screen size. */
async function refresh() {
  const next = await invoke<AppState>("get_state");
  app = next;
  if (next.screen) screen = next.screen;
  sync();
}
const quietRefresh = () => void refresh().catch((err) => console.error("could not refresh", err));

function setUpSettingsPage() {
  el("autostart-label").textContent = startupLabel();
  input("autostart").addEventListener("change", async () => {
    const box = input("autostart");
    try {
      box.checked = app.autostart = await invoke<boolean>("set_autostart", { enabled: box.checked });
      showError("");
    } catch (err) {
      box.checked = app.autostart;
      showError(`Couldn't change "${startupLabel()}".`, err);
    }
  });
  input("shown").addEventListener("change", () => setHidden(!input("shown").checked));
  input("shortcuts").addEventListener("change", async () => {
    doc.shortcuts = input("shortcuts").checked;
    await save();
    quietRefresh();
  });
  el("display").addEventListener("change", async () => {
    doc.display = el<HTMLSelectElement>("display").value;
    await save();
    // The overlay takes a moment to settle on another display.
    setTimeout(quietRefresh, 700);
  });
  document.querySelectorAll<HTMLElement>("#themes button").forEach((b) => {
    b.addEventListener("click", () => {
      doc.theme = b.dataset.themeValue as ThemeMode;
      void save();
      sync();
    });
  });
  el("version").textContent = `Float Notes ${app.version} by James Pye`;
}

function syncSettingsPage() {
  input("shown").checked = !doc.hidden;
  input("shortcuts").checked = doc.shortcuts;
  input("autostart").checked = app.autostart;
  document.querySelectorAll<HTMLElement>("#themes button").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.themeValue === doc.theme));
  });
  fillDisplays();
  fillShortcuts();
}

// ---------------------------------------------------------------------------
// Whole window

/** Bring everything on screen in line with `doc`. */
function sync() {
  if (!current()) selected = doc.notes[0]?.id ?? "";
  const note = current();
  document.documentElement.dataset.theme = doc.theme;
  el("hidden-banner").hidden = !doc.hidden;
  el("work").hidden = el("inspector").hidden = !note;
  el("blank").hidden = !!note;
  drawList();
  if (note) {
    for (const update of syncers) update(note);
    drawPreview();
  }
  el<HTMLButtonElement>("undo").disabled = !past.length;
  el<HTMLButtonElement>("redo").disabled = !future.length;
  if (!el("page-settings").hidden) syncSettingsPage();
}

function showPage(page: "notes" | "settings") {
  el("page-notes").hidden = page !== "notes";
  el("page-settings").hidden = page !== "settings";
  if (page === "settings") el("open-settings").setAttribute("aria-current", "page");
  else el("open-settings").removeAttribute("aria-current");
  sync();
}

function goTo(target: string) {
  if (target === "settings") return showPage("settings");
  selected = target;
  showPage("notes");
  focusText();
}

function onKey(e: KeyboardEvent) {
  if (!(isMac() ? e.metaKey : e.ctrlKey) || e.altKey) return;
  const key = e.key.toLowerCase();
  const action =
    key === "z" ? (e.shiftKey ? redo : undo)
    : key === "y" ? redo
    : key === "n" ? () => void addNote()
    : key === "w" ? () => void invoke("close_window")
    : undefined;
  if (!action) return;
  e.preventDefault();
  if (!e.repeat || key === "z" || key === "y") action();
}

async function start() {
  // Listen before asking for state, so no change can slip in between.
  await listen<Doc>("doc-changed", (e) => {
    if (!doc) return;
    if (JSON.stringify(e.payload.notes) !== JSON.stringify(doc.notes)) remember();
    doc = e.payload;
    sync();
  });
  await listen<string>("open-target", (e) => doc && goTo(e.payload));

  app = await invoke<AppState>("get_state");
  doc = app.doc;
  if (app.screen) screen = app.screen;

  buildControls();
  setUpDragging();
  setUpSettingsPage();
  setScene(localStorage.getItem("scene") ?? "dusk");

  el("new").addEventListener("click", () => void addNote());
  el("new-todo").addEventListener("click", () => void addNote("add_todo"));
  el("boxes").addEventListener("click", toggleBoxes);
  el("clear-done").addEventListener("click", () => {
    const note = current();
    if (note) edit({ text: removeDone(note.text) }, "");
  });
  el("blank-new").addEventListener("click", () => void addNote());
  el("duplicate").addEventListener("click", duplicateNote);
  el("delete").addEventListener("click", deleteNote);
  el("undo").addEventListener("click", undo);
  el("redo").addEventListener("click", redo);
  el("toast-undo").addEventListener("click", undo);
  el("unhide").addEventListener("click", () => setHidden(false));
  el("open-settings").addEventListener("click", () => showPage("settings"));
  document.querySelectorAll<HTMLElement>(".scenes button").forEach((b) => {
    b.addEventListener("click", () => setScene(b.dataset.scene!));
  });
  window.addEventListener("keydown", onKey);
  window.addEventListener("focus", quietRefresh);
  new ResizeObserver(fitPreview).observe(el("stage-fit"));

  goTo(app.target ?? doc.notes[0]?.id ?? "");
}

start().catch((err) => showError("Couldn't load your notes.", err));
