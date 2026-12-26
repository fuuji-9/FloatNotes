import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { keyNames, type AppState, type Doc, type Note } from "./config";
import { countDone, hasTasks, title } from "./tasks";

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = el<HTMLInputElement>("task");
/** The same limit as the tray menu, TRAY_NOTES in main.rs. */
const MOST_NOTES = 10;

let doc: Doc;
let mac = false;

function say(message: string, { undo = false, bad = false } = {}) {
  el("status-text").textContent = message;
  el("status").hidden = !message;
  el("status").classList.toggle("bad", bad);
  el("undo").hidden = !undo;
  fit();
}

/** The window is exactly as tall as what is in it. */
function fit() {
  void invoke("fit_panel", { height: Math.ceil(el("panel").getBoundingClientRect().height) });
}

const option = (name: string, value: string) => new Option(name, value);

function drawLists() {
  const lists = doc.notes.filter((n) => hasTasks(n.text));
  const select = el<HTMLSelectElement>("list");
  select.replaceChildren(...lists.map((n) => option(title(n.text), n.id)));
  const last = localStorage.getItem("list");
  const chosen = lists.find((n) => n.id === last) ?? lists.find((n) => n.visible) ?? lists[0];
  if (chosen) select.value = chosen.id;
  el("list-row").hidden = lists.length < 2;
}

function noteRow(note: Note) {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "row check";
  row.dataset.item = `note:${note.id}`;
  row.disabled = doc.hidden;
  row.setAttribute("aria-pressed", String(note.visible));
  const name = document.createElement("span");
  name.textContent = title(note.text);
  row.append(name);
  return row;
}

function drawKeys() {
  const name = (combo: string) => (doc.shortcuts ? keyNames(combo, mac).join(mac ? "" : "+") : "");
  el("edit-key").textContent = name(doc.keys.edit);
  el("toggle-key").textContent = name(doc.keys.toggle);
  el("peek-key").textContent = name(doc.keys.peek);
  const add = name(doc.keys.add);
  input.placeholder = add ? `Add a to-do (${add})` : "Add a to-do";
}

function draw() {
  drawKeys();
  document.documentElement.dataset.theme = doc.theme;
  drawLists();
  const done = doc.notes.reduce((sum, n) => sum + countDone(n.text), 0);
  el<HTMLButtonElement>("clear").disabled = !done;
  el("done-count").textContent = done ? String(done) : "";
  el("toggle").setAttribute("aria-pressed", String(!doc.hidden));
  // One note doesn't need a list: "Show on desktop" does the same job.
  el("notes").replaceChildren(...(doc.notes.length > 1 ? doc.notes.slice(0, MOST_NOTES).map(noteRow) : []));
  const layouts = el<HTMLSelectElement>("layout");
  layouts.replaceChildren(...doc.layouts.map((l) => option(l.name, l.id)));
  layouts.value = doc.layout;
  el("layout-row").hidden = doc.layouts.length < 2;
  fit();
}

async function add(e: Event) {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  // Cleared first, so that typing the next one can start at once.
  input.value = "";
  try {
    const list = el<HTMLSelectElement>("list").value || null;
    say(`Added to ${await invoke<string>("add_task", { list, text })}`);
  } catch (err) {
    if (!input.value) input.value = text;
    say(typeof err === "string" && err ? err : "Couldn't add that.", { bad: true });
  }
}

async function clear() {
  const count = await invoke<number>("clear_done");
  say(`Cleared ${count} to-do${count === 1 ? "" : "s"}.`, { undo: true });
  input.focus();
}

/** Up and down move between the rows, as in any menu. */
function moveFocus(by: number) {
  const stops = [...document.querySelectorAll<HTMLElement>("#task, button.row:enabled")];
  const at = stops.indexOf(document.activeElement as HTMLElement);
  stops[(at + by + stops.length) % stops.length].focus();
}

async function start() {
  // Listen before asking for state, so no change can slip in between.
  await listen<Doc>("doc-changed", (e) => {
    doc = e.payload;
    draw();
  });
  await listen("panel-opened", () => {
    say("");
    input.focus();
  });

  el("add").addEventListener("submit", (e) => void add(e));
  el("clear").addEventListener("click", () => void clear());
  el("undo").addEventListener("click", () => {
    void invoke("undo_clear");
    say("");
    input.focus();
  });
  el<HTMLSelectElement>("list").addEventListener("change", (e) => {
    localStorage.setItem("list", (e.target as HTMLSelectElement).value);
    input.focus();
  });
  el<HTMLSelectElement>("layout").addEventListener("change", (e) => {
    void invoke("tray_item", { id: `layout:${(e.target as HTMLSelectElement).value}` });
  });
  el("panel").addEventListener("click", (e) => {
    const id = (e.target as Element).closest<HTMLElement>("[data-item]")?.dataset.item;
    if (id) void invoke("tray_item", { id });
  });
  window.addEventListener("keydown", (e) => {
    if (e.isComposing || e.target instanceof HTMLSelectElement) return;
    if (e.key === "Escape") void invoke("close_panel");
    else if (e.key === "ArrowDown") moveFocus(1);
    else if (e.key === "ArrowUp") moveFocus(-1);
    else return;
    e.preventDefault();
  });
  window.addEventListener("contextmenu", (e) => e.target !== input && e.preventDefault());

  const app = await invoke<AppState>("get_state");
  doc = app.doc;
  mac = app.platform === "macos";
  // The font decides the height.
  await document.fonts.load('14px "DM Sans"');
  draw();
  input.focus();
}

start().catch((err) => console.error("could not open the menu", err));
