import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { AppState, Doc } from "./config";
import { renderNotes } from "./render";

function show(doc: Doc) {
  const notes = doc.hidden ? [] : doc.notes.filter((n) => n.visible);
  renderNotes(document.getElementById("overlay-root")!, notes);
}

async function start() {
  // Listen before asking for state, so no change can slip in between.
  await listen<Doc>("overlay-update", (e) => show(e.payload));
  show((await invoke<AppState>("get_state")).doc);
}

start().catch((err) => console.error("could not load notes", err));
