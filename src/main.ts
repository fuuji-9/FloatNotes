import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { celebrate } from "./celebrate";
import type { AppState, Doc } from "./config";
import { everyMinute, isLive, isoDay } from "./live";
import { isDark, renderNotes } from "./render";
import { drawTick, isFinished, setDone, taskAt } from "./tasks";

const root = document.getElementById("overlay-root")!;
let doc: Doc;
/** The notes are in front of every window for now. */
let peeking = false;
/** The item that was just ticked here, to be drawn with a flourish. */
let ticked: { id: string; line: number } | null = null;

function show() {
  if (!doc) return;
  const notes = doc.hidden && !peeking ? [] : doc.notes.filter((n) => n.visible);
  renderNotes(root, notes);
  // Dark writing with no card needs something light behind it in front of other windows.
  const bare = notes.filter((n) => !n.card);
  root.classList.toggle("light", bare.length > 0 && bare.every((n) => isDark(n.color)));
  if (ticked) drawTick(root, ticked);
  ticked = null;
  reportAreas();
}

let reported = "[]";
/** Tell the app where the to-do items are, so that it lets clicks reach them. */
function reportAreas() {
  const { innerWidth: w, innerHeight: h } = window;
  const items = [...root.querySelectorAll(".task")].map((task) => {
    const r = task.getBoundingClientRect();
    return { left: r.left / w, top: r.top / h, right: r.right / w, bottom: r.bottom / h };
  });
  // In front, a click anywhere else puts the notes back.
  const areas = peeking ? [{ left: 0, top: 0, right: 1, bottom: 1 }] : items;
  const key = JSON.stringify(areas);
  if (key === reported) return;
  reported = key;
  invoke("set_click_areas", { areas }).catch((err) => {
    reported = "";
    console.error("could not make the to-do items clickable", err);
  });
}

function onClick(e: MouseEvent) {
  const task = taskAt(e.target);
  if (!task) {
    if (peeking) void invoke("end_peek");
    return;
  }
  const { id, line, done } = task;
  const text = doc.notes.find((n) => n.id === id)?.text ?? "";
  if (!done && doc.celebrate) {
    ticked = { id, line };
    celebrate(task.element, isFinished(setDone(text, line, true)));
  }
  void invoke("set_task", { id, line, done: !done });
}

async function start() {
  document.addEventListener("click", onClick);
  window.addEventListener("contextmenu", (e) => e.preventDefault());
  // Both move the items without a new document arriving.
  window.addEventListener("resize", reportAreas);
  document.fonts.addEventListener("loadingdone", reportAreas);

  // Listen before asking for state, so no change can slip in between.
  await listen<Doc>("overlay-update", (e) => {
    doc = e.payload;
    show();
  });
  await listen<boolean>("peek", (e) => {
    peeking = e.payload;
    document.documentElement.classList.toggle("peeking", peeking);
    show();
  });
  doc = (await invoke<AppState>("get_state")).doc;
  show();

  const newDay = () => void invoke("start_day", { day: isoDay(new Date()) });
  newDay();
  everyMinute(() => {
    newDay();
    if (doc.notes.some((n) => n.visible && isLive(n.text))) show();
  });
}

start().catch((err) => console.error("could not load notes", err));
