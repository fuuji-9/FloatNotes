import type { Note } from "./config";
import { fillText } from "./tasks";

export const HORIZONTAL = ["left", "center", "right"] as const;
export const VERTICAL = ["flex-start", "center", "flex-end"] as const;

export function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** The parts of a style that say what the letters look like, at any size. */
export function fontStyle(note: Pick<Note, "fontFamily" | "fontWeight">): Partial<CSSStyleDeclaration> {
  return {
    fontFamily: note.fontFamily === "system-ui" ? "system-ui" : `"${note.fontFamily}", system-ui`,
    fontWeight: note.fontWeight,
    fontStyle: /italic/i.test(note.fontFamily) ? "italic" : "normal",
  };
}

/**
 * Draw notes into `root`, which stands for the whole screen. The overlay and the
 * preview both use this, so the preview can't drift from the real thing.
 * Notes that share a spot stack on top of each other rather than overlapping.
 */
export function renderNotes(root: HTMLElement, notes: Note[], placeholder?: string) {
  root.replaceChildren();
  for (const v of VERTICAL) {
    for (const h of HORIZONTAL) {
      const here = notes.filter((n) => n.textAlign === h && n.verticalAlign === v);
      if (!here.length) continue;
      const spot = document.createElement("div");
      spot.className = "spot";
      spot.style.justifyContent = v;
      spot.style.alignItems = { left: "flex-start", center: "center", right: "flex-end" }[h];
      for (const note of here) {
        const text = note.text || placeholder;
        if (text) spot.append(noteElement(note, text));
      }
      root.append(spot);
    }
  }
}

function noteElement(note: Note, text: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "text-widget";
  el.dataset.id = note.id;
  el.classList.toggle("empty", !note.text);
  el.classList.toggle("card", note.card);
  fillText(el, text);
  Object.assign(el.style, fontStyle(note), {
    margin: `${note.padding}px`,
    maxWidth: `calc(${note.maxWidth}% - ${note.padding * 2}px)`,
    fontSize: `${note.fontSize}px`,
    lineHeight: String(note.lineHeight),
    letterSpacing: `${note.letterSpacing}px`,
    color: note.color,
    textAlign: note.lineAlign === "auto" ? note.textAlign : note.lineAlign,
    background: note.card ? rgba(note.cardColor, note.cardOpacity) : "",
    textShadow: `${note.shadowOffsetX}px ${note.shadowOffsetY}px ${note.shadowBlur}px ${rgba(note.shadowColor, note.shadowOpacity)}`,
  });
  el.style.setProperty("--note-shadow", el.style.textShadow);
  return el;
}
