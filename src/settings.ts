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
  type Look,
  type Doc,
  type Family,
  type Layout,
  type Monitor,
  type Note,
  type ThemeMode,
} from "./config";
import { templateNames, templateNotes } from "./layouts";
import { fontStyle, HORIZONTAL, renderNotes, rgba, VERTICAL } from "./render";
import { addBoxes, hasDone, hasTasks, removeBoxes, removeDone, setDone, setUpTaskTyping, taskAt, withoutBox } from "./tasks";

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => el<HTMLInputElement>(id);

let doc: Doc;
let app: AppState;
/** Id of the note being edited. */
let selected = "";
let page: "notes" | "layouts" | "settings" = "notes";
let screen = { width: 1920, height: 1040 };
/** Controls register here to be brought in line with the current note. */
const syncers: ((note: Note) => void)[] = [];

const current = () => doc.notes.find((n) => n.id === selected);
const isMac = () => app.platform === "macos";

// ---------------------------------------------------------------------------
// Saving and history

type Moment = Pick<Doc, "notes" | "layouts" | "layout"> & { selected: string };
let past: Moment[] = [];
let future: Moment[] = [];
let lastEdit = { key: "", at: 0 };

/** The current layout's own list is a copy; bring it up to date. */
function fileNotes() {
  const layout = doc.layouts.find((l) => l.id === doc.layout);
  if (layout) layout.notes = doc.notes;
}

function moment(): Moment {
  fileNotes();
  const { notes, layouts, layout } = doc;
  return structuredClone({ notes, layouts, layout, selected });
}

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
  ({ selected } = target);
  Object.assign(doc, { notes: target.notes, layouts: target.layouts, layout: target.layout });
  lastEdit = { key: "", at: 0 };
  hideToast();
  void save();
  showPage(page === "layouts" ? "layouts" : "notes");
}
const undo = () => travel(past, future);
const redo = () => travel(future, past);

function showError(message: string, err?: unknown) {
  if (err !== undefined) console.error(message, err);
  el("error").textContent = message;
}

async function save() {
  fileNotes();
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

// ---------------------------------------------------------------------------
// Layouts

function openLayout(id: string) {
  fileNotes();
  const layout = doc.layouts.find((l) => l.id === id);
  if (!layout) return;
  if (id !== doc.layout) {
    doc.layout = id;
    doc.notes = structuredClone(layout.notes);
    selected = doc.notes[0]?.id ?? "";
  }
  void save();
}

function addLayout(wanted: string, notes: Note[]) {
  if (doc.layouts.length >= 50) return showError("You can have up to 50 layouts.");
  remember();
  const unused = (make: (n: number) => string, used: string[]) => {
    let n = 1;
    while (used.includes(make(n))) n++;
    return make(n);
  };
  const id = unused((n) => `layout-${n}`, doc.layouts.map((l) => l.id));
  const name = unused((n) => (n === 1 ? wanted : `${wanted} ${n}`), doc.layouts.map((l) => l.name));
  doc.layouts.push({ id, name, notes: structuredClone(notes) });
  openLayout(id);
}

function deleteLayout(layout: Layout) {
  remember();
  const at = doc.layouts.indexOf(layout);
  if (layout.id === doc.layout) openLayout((doc.layouts[at + 1] ?? doc.layouts[at - 1]).id);
  doc.layouts = doc.layouts.filter((l) => l !== layout);
  void save();
  sync();
  toast(`${layout.name} deleted`);
}

const THUMB_WIDTH = 232;

function isDark(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 < 110;
}

/** A small picture of a set of notes, as a button. */
function thumbnail(notes: Note[]): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "thumb";
  // Dark writing straight on the wallpaper suggests the wallpaper is light.
  b.dataset.scene = notes.some((n) => n.visible && !n.card && isDark(n.color)) ? "day" : "dusk";
  const scale = THUMB_WIDTH / screen.width;
  b.style.height = `${screen.height * scale}px`;
  const inside = document.createElement("div");
  inside.className = "screen";
  inside.setAttribute("aria-hidden", "true");
  Object.assign(inside.style, { width: `${screen.width}px`, height: `${screen.height}px`, transform: `scale(${scale})` });
  renderNotes(inside, notes.filter((n) => n.visible));
  b.append(inside);
  return b;
}

function quietButton(text: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "quiet";
  b.textContent = text;
  b.addEventListener("click", onClick);
  return b;
}

function layoutCard(layout: Layout): HTMLElement {
  const li = document.createElement("li");
  const isCurrent = layout.id === doc.layout;
  const thumb = thumbnail(layout.notes);
  if (isCurrent) thumb.setAttribute("aria-current", "true");
  thumb.addEventListener("click", () => {
    openLayout(layout.id);
    showPage("notes");
  });

  const name = document.createElement("input");
  name.className = "name";
  name.value = layout.name;
  name.maxLength = 60;
  name.setAttribute("aria-label", "Layout name");
  name.addEventListener("change", () => {
    remember();
    name.value = layout.name = name.value.trim() || layout.name;
    void save();
    // Redrawing the cards here would swallow the click that ended the edit.
    drawSwitcher();
    label();
  });
  name.addEventListener("keydown", (e) => e.key === "Enter" && name.blur());

  const actions = document.createElement("div");
  actions.className = "card-actions";
  const status = document.createElement("span");
  status.textContent = isCurrent ? "In use" : "";
  const copy = quietButton("Duplicate", () => {
    addLayout(`${layout.name} copy`, layout.notes);
    sync();
  });
  const remove = quietButton("Delete", () => deleteLayout(layout));
  remove.classList.add("danger");
  remove.disabled = doc.layouts.length < 2;
  actions.append(status, copy, remove);
  const label = () => {
    thumb.setAttribute("aria-label", `Use ${layout.name}`);
    copy.setAttribute("aria-label", `Duplicate ${layout.name}`);
    remove.setAttribute("aria-label", `Delete ${layout.name}`);
  };
  label();
  li.append(thumb, name, actions);
  return li;
}

function templateCard(name: string, notes: Note[]): HTMLElement {
  const li = document.createElement("li");
  const thumb = thumbnail(notes);
  if (!notes.length) {
    thumb.classList.add("blank-thumb");
    delete thumb.dataset.scene;
    thumb.textContent = "+";
  }
  thumb.setAttribute("aria-label", `New layout: ${name}`);
  thumb.addEventListener("click", () => {
    addLayout(notes.length ? name : "New layout", notes);
    showPage("notes");
  });
  const label = document.createElement("span");
  label.className = "name";
  label.textContent = name;
  li.append(thumb, label);
  return li;
}

function syncLayoutsPage() {
  fileNotes();
  el("layouts").replaceChildren(...doc.layouts.map(layoutCard));
  el("templates").replaceChildren(
    templateCard("Blank", []),
    ...templateNames.map((name) => templateCard(name, templateNotes(name, screen.width))),
  );
}

function drawSwitcher() {
  const select = el<HTMLSelectElement>("layout-switch");
  select.replaceChildren(...doc.layouts.map((l) => new Option(l.name, l.id)), new Option("New layout…", ""));
  select.value = doc.layout;
}

// ---------------------------------------------------------------------------
// The list of notes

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
      const isCurrent = note.id === selected && page === "notes";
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
  // Aligning lines only does something once there are two.
  const note = current();
  if (box && note) {
    const style = getComputedStyle(box);
    const text = box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    el("lineAlign-row").hidden = (text / note.fontSize + note.lineHeight - 1) / note.lineHeight < 1.5;
  }
  const off = note?.visible === false;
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
function swatches(key: "color" | "cardColor" | "cardBorderColor" | "shadowColor", toPatch = (value: string): Partial<Note> => ({ [key]: value })) {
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

let installed: Family[] = [];
const weightsOf = (family: string) => FONTS[family] ?? installed.find((f) => f.name === family)?.weights ?? [400, 700];
const fontName = (family: string) => (family === "system-ui" ? "System" : family);

function setFont(fontFamily: string) {
  edit({ fontFamily, fontWeight: closestWeight(weightsOf(fontFamily), current()?.fontWeight ?? "400") });
}

/** Computers can have hundreds of fonts, so each loads as it scrolls into view. */
const fontLoader = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    const b = target as HTMLElement;
    Object.assign(b.style, fontStyle({ fontFamily: b.dataset.family!, fontWeight: "400", italic: false }));
    fontLoader.unobserve(b);
  }
});

function drawFonts() {
  const wanted = input("font-search").value.trim().toLowerCase();
  const list = el("fonts");
  fontLoader.disconnect();
  list.replaceChildren();
  const group = (label: string, families: string[]) => {
    const found = families.filter((f) => fontName(f).toLowerCase().includes(wanted));
    if (!found.length) return;
    const heading = document.createElement("p");
    heading.textContent = label;
    list.append(heading);
    for (const family of found) {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.family = family;
      b.textContent = b.title = fontName(family);
      b.addEventListener("click", () => setFont(family));
      list.append(b);
      fontLoader.observe(b);
    }
  };
  group("Included", Object.keys(FONTS));
  group("On this computer", installed.map((f) => f.name).filter((name) => !(name in FONTS)));
  if (!list.children.length) {
    const none = document.createElement("p");
    none.textContent = "No fonts match";
    list.append(none);
  }
  markFont();
}

function markFont() {
  const family = current()?.fontFamily;
  for (const b of el("fonts").querySelectorAll("button")) {
    b.setAttribute("aria-pressed", String(b.dataset.family === family));
  }
}

function setUpFonts() {
  const picker = el<HTMLDetailsElement>("font-picker");
  picker.addEventListener("toggle", () => {
    if (!picker.open) return;
    input("font-search").value = "";
    drawFonts();
    const list = el("fonts");
    const chosen = list.querySelector<HTMLElement>("[aria-pressed=true]");
    if (chosen) list.scrollTop = chosen.offsetTop - list.offsetTop - 32;
    input("font-search").focus({ preventScroll: true });
  });
  input("font-search").addEventListener("input", drawFonts);
  syncers.push((note) => {
    const name = el("font-name");
    name.textContent = fontName(note.fontFamily);
    Object.assign(name.style, fontStyle({ fontFamily: note.fontFamily, fontWeight: "400", italic: false }));
    if (picker.open) markFont();
  });
  // The list can take a moment, and nothing needs it before the first drawing.
  invoke<Family[]>("list_fonts")
    .then((families) => {
      installed = families;
      if (picker.open) drawFonts();
      sync();
    })
    .catch((err) => console.error("could not list fonts", err));
}

const LINES = (from: [number, number, number]) =>
  `<svg viewBox="0 0 18 16" aria-hidden="true">${from.map((x, i) => `<path d="M${x} ${3 + i * 5}h${[14, 8, 11][i]}"/>`).join("")}</svg>`;
const ALIGN_ICONS = { left: LINES([2, 2, 2]), center: LINES([2, 5, 3.5]), right: LINES([2, 8, 5]) };

const spotName = (h: Note["textAlign"], v: Note["verticalAlign"]) =>
  v !== "center" ? `${SPOT_NAMES[v]} ${SPOT_NAMES[h]}` : h !== "center" ? `Center ${SPOT_NAMES[h]}` : "Center";

// ---------------------------------------------------------------------------
// Collapsing sections. The panel should never need to scroll, so opening one
// closes others when they don't all fit, starting with the one unused longest.

/** Ids of the open sections, the most recently used last. */
let openGroups: string[] = [];
const FONT_LIST = { tallest: 248, shortest: 96 };

function setOpenGroups(ids: string[]) {
  openGroups = ids;
  for (const b of document.querySelectorAll<HTMLElement>(".group h2 button")) {
    const id = b.getAttribute("aria-controls")!;
    const isOpen = ids.includes(id);
    b.setAttribute("aria-expanded", String(isOpen));
    el(id).hidden = !isOpen;
  }
}

function fitGroups() {
  const panel = el("inspector");
  if (!panel.clientHeight) return;
  const excess = () => panel.scrollHeight - panel.clientHeight;
  const fonts = el("fonts");
  const scrolled = fonts.scrollTop;
  fonts.style.height = `${FONT_LIST.tallest}px`;
  while (openGroups.length > 1 && excess() > 0) setOpenGroups(openGroups.slice(1));
  // The font list can make do with less height, since it scrolls anyway.
  if (excess() > 0 && el<HTMLDetailsElement>("font-picker").open) {
    fonts.style.height = `${Math.max(FONT_LIST.shortest, FONT_LIST.tallest - excess())}px`;
  }
  fonts.scrollTop = scrolled;
}

function setUpGroups() {
  const panel = el("inspector");
  const use = (id: string) => setOpenGroups([...openGroups.filter((g) => g !== id), id]);
  const remember = () => localStorage.setItem("groups", JSON.stringify(openGroups));
  for (const b of panel.querySelectorAll<HTMLElement>(".group h2 button")) {
    const id = b.getAttribute("aria-controls")!;
    b.addEventListener("click", () => {
      if (openGroups.includes(id)) setOpenGroups(openGroups.filter((g) => g !== id));
      else use(id);
      fitGroups();
      remember();
    });
  }
  for (const body of panel.querySelectorAll<HTMLElement>(".group-body")) {
    const touched = () => openGroups[openGroups.length - 1] !== body.id && use(body.id);
    body.addEventListener("pointerdown", touched);
    body.addEventListener("focusin", touched);
    // Only one of a section's own folding parts is open at a time.
    const folds = [...body.querySelectorAll("details")];
    for (const fold of folds) {
      fold.addEventListener("toggle", () => {
        if (fold.open) for (const other of folds) if (other !== fold) other.open = false;
        fitGroups();
      });
    }
  }
  const ids = [...panel.querySelectorAll(".group-body")].map((body) => body.id);
  let saved: unknown;
  try {
    saved = JSON.parse(localStorage.getItem("groups") ?? "");
  } catch {
    // Nothing saved yet.
  }
  setOpenGroups(Array.isArray(saved) ? ids.filter((id) => saved.includes(id)) : ["group-look", "group-text"]);
  new ResizeObserver(fitGroups).observe(panel);

  /** What each section is set to, so a closed one still says something. */
  const nameOf = (items: Record<string, unknown>, isOn: (item: never) => boolean) =>
    Object.keys(items).find((name) => isOn(items[name] as never)) ?? "Custom";
  syncers.push((note) => {
    el("now-look").textContent = nameOf(LOOKS, (look: Look) => matches(note, look));
    el("now-position").textContent = spotName(note.textAlign, note.verticalAlign);
    el("now-text").textContent = fontName(note.fontFamily);
    el("now-background").textContent = note.card ? "Card" : "None";
    el("now-shadow").textContent = nameOf(SHADOWS, (shadow: (n: Note) => Partial<Note>) => matches(note, shadow(note)));
  });
}

function buildControls() {
  choices<Look>("looks", Object.entries(LOOKS), matches, (look) => edit({ ...look }), (b, name, look) => {
    const sample = document.createElement("span");
    sample.className = "sample";
    const letters = document.createElement("b");
    letters.textContent = "Aa";
    letters.classList.toggle("card", look.card);
    sample.dataset.scene = name === "Ink" || name === "Paper" ? "day" : "dusk";
    Object.assign(letters.style, fontStyle(look), {
      fontSize: look.card ? "17px" : "27px",
      color: look.color,
      background: look.card ? rgba(look.cardColor, look.cardOpacity) : "",
      borderRadius: `${look.cardRadius / 3}px`,
      border: look.cardBorder ? `1px solid ${look.cardBorderColor}` : "",
      textShadow: `0 1px ${look.shadowBlur / 3}px ${rgba(look.shadowColor, look.shadowOpacity)}`,
    });
    sample.append(letters);
    b.append(sample, name);
  });

  const spots = VERTICAL.flatMap((v) => HORIZONTAL.map((h) => ({ h, v })));
  choices(
    "grid9",
    spots.map((s, i) => [spotName(s.h, s.v), { ...s, i }]),
    (note, s) => note.textAlign === s.h && note.verticalAlign === s.v,
    (s) => moveTo(s.i),
    (b, name) => {
      b.title = name;
      b.setAttribute("aria-label", name);
    },
  );
  slider("position-sliders", "padding", { label: "Edge gap", range: [0, 300], limits: [0, 1000] });
  slider("position-sliders", "maxWidth", { label: "Widest", range: [10, 100], unit: "%" });

  setUpFonts();
  slider("size-slider", "fontSize", { label: "Size", range: [12, 240], limits: [8, 1000] });
  const weight = el<HTMLSelectElement>("fontWeight");
  weight.addEventListener("change", () => edit({ fontWeight: weight.value }));
  syncers.push((note) => {
    const weights = weightsOf(note.fontFamily);
    weight.replaceChildren(...weights.map((w) => new Option(WEIGHT_NAMES[w], String(w))));
    weight.value = closestWeight(weights, note.fontWeight);
    weight.disabled = weights.length < 2;
  });
  el("italic").addEventListener("click", () => edit({ italic: !current()?.italic }));
  syncers.push((note) => el("italic").setAttribute("aria-pressed", String(note.italic)));
  choices(
    "lineAlign",
    HORIZONTAL.map((h) => [h, h]),
    (note, h) => (note.lineAlign === "auto" ? note.textAlign : note.lineAlign) === h,
    (lineAlign) => edit({ lineAlign }),
    (b, name, h) => {
      b.innerHTML = ALIGN_ICONS[h];
      b.title = `Align ${name}`;
      b.setAttribute("aria-label", b.title);
    },
  );
  swatches("color", (color) => {
    const note = current()!;
    // A glow is the colour of the text, so it follows along.
    return matches(note, SHADOWS.Glow(note)) ? { color, shadowColor: color } : { color };
  });
  slider("spacing-sliders", "letterSpacing", { label: "Letters", range: [-10, 30], limits: [-25, 100], step: 0.5 });
  slider("spacing-sliders", "lineHeight", { label: "Lines", range: [0.7, 3], step: 0.05 });

  input("card").addEventListener("change", () => edit({ card: input("card").checked }));
  syncers.push((note) => {
    input("card").checked = note.card;
    el("card-options").hidden = !note.card;
  });
  swatches("cardColor");
  slider("card-sliders", "cardOpacity", { label: "Opacity", range: [0, 100], times: 100, unit: "%" });
  slider("card-sliders", "cardRadius", { label: "Corners", range: [0, 100], limits: [0, 400] });
  slider("card-sliders", "cardPadX", { label: "Side space", range: [0, 150], limits: [0, 400] });
  slider("card-sliders", "cardPadY", { label: "Top and bottom", range: [0, 150], limits: [0, 400] });
  slider("card-more", "cardShadow", { label: "Shadow", range: [0, 100], times: 100, unit: "%" });
  slider("card-more", "cardBorder", { label: "Border", range: [0, 20], limits: [0, 40] });
  swatches("cardBorderColor", (cardBorderColor) => ({ cardBorderColor, cardBorder: current()?.cardBorder || 2 }));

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
  drawSwitcher();
  if (note) {
    for (const update of syncers) update(note);
    drawPreview();
    fitGroups();
  }
  el<HTMLButtonElement>("undo").disabled = !past.length;
  el<HTMLButtonElement>("redo").disabled = !future.length;
  if (page === "layouts") syncLayoutsPage();
  if (page === "settings") syncSettingsPage();
}

function showPage(next: typeof page) {
  page = next;
  for (const name of ["notes", "layouts", "settings"]) {
    el(`page-${name}`).hidden = name !== page;
    const nav = document.getElementById(`open-${name}`);
    if (name === page) nav?.setAttribute("aria-current", "page");
    else nav?.removeAttribute("aria-current");
  }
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
    const sameLayout = e.payload.layout === doc.layout;
    if (sameLayout && JSON.stringify(e.payload.notes) !== JSON.stringify(doc.notes)) remember();
    doc = e.payload;
    sync();
  });
  await listen<string>("open-target", (e) => doc && goTo(e.payload));

  app = await invoke<AppState>("get_state");
  doc = app.doc;
  if (app.screen) screen = app.screen;

  buildControls();
  setUpGroups();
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
  el("open-layouts").addEventListener("click", () => showPage("layouts"));
  el("layout-switch").addEventListener("change", () => {
    const id = el<HTMLSelectElement>("layout-switch").value;
    if (id) openLayout(id);
    showPage(id ? "notes" : "layouts");
  });
  document.querySelectorAll<HTMLElement>(".scenes button").forEach((b) => {
    b.addEventListener("click", () => setScene(b.dataset.scene!));
  });
  window.addEventListener("keydown", onKey);
  window.addEventListener("focus", quietRefresh);
  new ResizeObserver(fitPreview).observe(el("stage-fit"));

  goTo(app.target ?? doc.notes[0]?.id ?? "");
}

start().catch((err) => showError("Couldn't load your notes.", err));
