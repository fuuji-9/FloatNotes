import type { Note } from "./config";
import { fillText, hasWords } from "./tasks";

export const HORIZONTAL = ["left", "center", "right"] as const;
export const VERTICAL = ["flex-start", "center", "flex-end"] as const;

export function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** The parts of a style that say what the letters look like, at any size. */
export function fontStyle(note: Pick<Note, "fontFamily" | "fontWeight" | "italic">): Partial<CSSStyleDeclaration> {
  return {
    fontFamily: note.fontFamily === "system-ui" ? "system-ui" : `${JSON.stringify(note.fontFamily)}, system-ui`,
    fontWeight: note.fontWeight,
    fontStyle: note.italic || note.fontFamily === "Instrument Serif Italic" ? "italic" : "normal",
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
        // Only the preview has a placeholder, and shows what is still to be written.
        const draft = placeholder !== undefined;
        if (text && (draft || hasWords(text))) spot.append(noteElement(note, text, draft));
      }
      root.append(spot);
    }
  }
}

function cardStyle(note: Note): Partial<CSSStyleDeclaration> {
  return {
    background: rgba(note.cardColor, note.cardOpacity),
    padding: `${note.cardPadY}px ${note.cardPadX}px`,
    borderRadius: `${note.cardRadius}px`,
    border: note.cardBorder ? `${note.cardBorder}px solid ${note.cardBorderColor}` : "",
    boxShadow: note.cardShadow ? `0 8px 28px ${rgba("#000000", note.cardShadow)}` : "",
  };
}

function noteElement(note: Note, text: string, draft: boolean): HTMLElement {
  const el = document.createElement("div");
  el.className = "text-widget";
  el.dataset.id = note.id;
  el.classList.toggle("empty", !note.text);
  el.style.setProperty("--trim", `${(1 - note.lineHeight) / 2}em`);
  fillText(el, text, draft);
  Object.assign(el.style, fontStyle(note), {
    margin: `${note.padding}px`,
    maxWidth: `calc(${note.maxWidth}% - ${note.padding * 2}px)`,
    fontSize: `${note.fontSize}px`,
    lineHeight: String(note.lineHeight),
    letterSpacing: `${note.letterSpacing}px`,
    color: note.color,
    textAlign: note.lineAlign === "auto" ? note.textAlign : note.lineAlign,
    ...(note.card ? cardStyle(note) : {}),
    textShadow: `${note.shadowOffsetX}px ${note.shadowOffsetY}px ${note.shadowBlur}px ${rgba(note.shadowColor, note.shadowOpacity)}`,
  });
  el.style.setProperty("--note-shadow", el.style.textShadow);
  return el;
}
