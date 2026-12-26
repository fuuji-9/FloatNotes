import { fillIn } from "./live";

/**
 * To-do items are lines of a note's text that start with a box, so a note can mix
 * them with ordinary lines. Keep the marks in step with src-tauri/src/settings.rs.
 */
const OPEN = "☐";
const DONE = "☑";

type Line = { text: string; task: boolean; done: boolean };

function parse(line: string): Line {
  const task = line.startsWith(OPEN) || line.startsWith(DONE);
  return { text: task ? line.slice(1).replace(/^ /, "") : line, task, done: line.startsWith(DONE) };
}
const write = (l: Line) => (l.task ? `${l.done ? DONE : OPEN} ${l.text}` : l.text);
const lines = (text: string) => text.split("\n").map(parse);

export const hasTasks = (text: string) => lines(text).some((l) => l.task);
export const hasDone = (text: string) => lines(text).some((l) => l.done);

export const countDone = (text: string) => lines(text).filter((l) => l.done).length;

/** What to call a note: its first line with words on it. */
export const title = (text: string) => lines(fillIn(text)).map((l) => l.text.trim()).find(Boolean) ?? "Empty note";

/** Is this a list of more than one item, all of them ticked? */
export function isFinished(text: string): boolean {
  const items = lines(text).filter((l) => l.task && l.text.trim());
  return items.length > 1 && items.every((l) => l.done);
}

/** Every line with words on it becomes an item. */
export const addBoxes = (text: string) =>
  text.trim() ? lines(text).map((l) => write({ ...l, task: l.task || !!l.text.trim() })).join("\n") : `${OPEN} `;

export const removeBoxes = (text: string) => lines(text).map((l) => l.text).join("\n");

export const removeDone = (text: string) => lines(text).filter((l) => !l.done).map(write).join("\n");

export function setDone(text: string, index: number, done: boolean): string {
  return lines(text)
    .map((l, i) => write(i === index ? { ...l, done } : l))
    .join("\n");
}

const TICK = `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.8 6.4 5 8.6 9.3 3.7"/></svg>`;

/** Is there anything to show besides items with no words yet? */
export const hasWords = (text: string) => lines(text).some((l) => l.text.trim());

/**
 * Fill a note's element with its text, drawing a tick box for each item.
 * Items with no words yet are only drawn when `blanks` is set.
 */
export function fillText(el: HTMLElement, text: string, blanks: boolean) {
  if (!hasTasks(text)) {
    el.textContent = fillIn(text);
    return;
  }
  el.replaceChildren(
    ...lines(fillIn(text)).flatMap((l, i) => {
      if (l.task && !blanks && !l.text.trim()) return [];
      const row = document.createElement("div");
      if (!l.task) {
        // A line break keeps an empty line as tall as the others.
        row.append(l.text || document.createElement("br"));
        return [row];
      }
      const task = document.createElement("span");
      task.className = "task";
      task.dataset.line = String(i);
      task.setAttribute("role", "checkbox");
      task.setAttribute("aria-checked", String(l.done));
      const box = document.createElement("i");
      if (l.done) box.innerHTML = TICK;
      const label = document.createElement("span");
      // A zero-width space keeps an item with no words yet as tall as the others.
      label.textContent = l.text || "\u200b";
      task.append(box, label);
      row.append(task);
      return [row];
    }),
  );
}

/** The item at an element drawn by `fillText`, if there is one. */
export function taskAt(target: EventTarget | null) {
  const task = target instanceof Element ? target.closest<HTMLElement>(".task") : null;
  const id = task?.closest<HTMLElement>(".text-widget")?.dataset.id;
  if (!task || !id) return null;
  return { element: task, id, line: Number(task.dataset.line), done: task.getAttribute("aria-checked") === "true" };
}

/** Have the tick of an item drawn stroke by stroke. */
export function drawTick(root: HTMLElement, { id, line }: { id: string; line: number }) {
  for (const note of root.querySelectorAll<HTMLElement>(".text-widget")) {
    if (note.dataset.id === id) note.querySelector(`.task[data-line="${line}"]`)?.classList.add("fresh");
  }
}

/** Typed shorthand such as "[] " or "- [x] " turns into a box. */
const expand = (text: string) =>
  text.replace(/^(?:[-*] )?\[([ x]?)\] /gim, (_, mark: string) => `${mark.trim() ? DONE : OPEN} `);

/** Make a text box handle items like a list: Enter adds one, a click ticks one. */
export function setUpTaskTyping(box: HTMLTextAreaElement) {
  const changed = () => box.dispatchEvent(new Event("input"));
  const lineAt = (at: number) => {
    const start = box.value.lastIndexOf("\n", at - 1) + 1;
    const end = box.value.indexOf("\n", at);
    return { start, line: box.value.slice(start, end < 0 ? undefined : end) };
  };

  // Runs before the listener that saves the text.
  box.addEventListener(
    "input",
    (e) => {
      if (e instanceof InputEvent && e.isComposing) return;
      const text = expand(box.value);
      if (text === box.value) return;
      const caret = expand(box.value.slice(0, box.selectionEnd)).length;
      box.value = text;
      box.setSelectionRange(caret, caret);
    },
    { capture: true },
  );

  box.addEventListener("keydown", (e) => {
    const at = box.selectionStart;
    if (e.isComposing || at !== box.selectionEnd) return;
    const { start, line } = lineAt(at);
    const item = parse(line);
    if (!item.task) return;
    const inBox = at - start <= 2;
    const plain = !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (e.key === "Enter" && plain && item.text.trim() && !inBox) {
      box.setRangeText(`\n${OPEN} `, at, at, "end");
    } else if ((e.key === "Enter" && plain && !item.text.trim()) || (e.key === "Backspace" && inBox && at > start)) {
      // Leaving the list: this line goes back to being ordinary text.
      box.setRangeText("", start, start + line.length - item.text.length, "start");
      box.setSelectionRange(start, start);
    } else return;
    e.preventDefault();
    changed();
  });

  box.addEventListener("click", () => {
    const at = box.selectionStart;
    const { start, line } = lineAt(at);
    const item = parse(line);
    if (at !== box.selectionEnd || at - start > 1 || !item.task) return;
    box.setRangeText(item.done ? OPEN : DONE, start, start + 1);
    box.setSelectionRange(start + 2, start + 2);
    changed();
  });
}
