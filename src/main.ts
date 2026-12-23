import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { AppState, Doc } from "./config";
import { renderNotes } from "./render";
import { taskAt } from "./tasks";

const root = document.getElementById("overlay-root")!;

function show(doc: Doc) {
  const notes = doc.hidden ? [] : doc.notes.filter((n) => n.visible);
  renderNotes(root, notes);
  reportAreas();
}

let reported = "[]";
/** Tell the app where the to-do items are, so that it lets clicks reach them. */
function reportAreas() {
  const { innerWidth: w, innerHeight: h } = window;
  const areas = [...root.querySelectorAll(".task")].map((task) => {
    const r = task.getBoundingClientRect();
    return { left: r.left / w, top: r.top / h, right: r.right / w, bottom: r.bottom / h };
  });
  const key = JSON.stringify(areas);
  if (key === reported) return;
  reported = key;
  invoke("set_click_areas", { areas }).catch((err) => {
    reported = "";
    console.error("could not make the to-do items clickable", err);
  });
}

async function start() {
  root.addEventListener("click", (e) => {
    const task = taskAt(e.target);
    if (task) void invoke("set_task", { id: task.id, line: task.line, done: !task.done });
  });
  window.addEventListener("contextmenu", (e) => e.preventDefault());
  // Both move the items without a new document arriving.
  window.addEventListener("resize", reportAreas);
  document.fonts.addEventListener("loadingdone", reportAreas);

  // Listen before asking for state, so no change can slip in between.
  await listen<Doc>("overlay-update", (e) => show(e.payload));
  show((await invoke<AppState>("get_state")).doc);
}

start().catch((err) => console.error("could not load notes", err));
