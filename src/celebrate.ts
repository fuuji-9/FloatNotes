import { COLORS } from "./config";

const CONFETTI = ["Yellow", "Coral", "Pink", "Violet", "Blue", "Mint"].map((name) => COLORS[name]);
const between = (from: number, to: number) => from + Math.random() * (to - from);

/**
 * Sparks from the box of an item that was just ticked, and confetti when that
 * finished the list. Moves and shrinks but never fades, since see-through layers
 * can leave marks behind on a see-through window on macOS.
 */
export function celebrate(task: HTMLElement, finished: boolean) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = (task.querySelector("i") ?? task).getBoundingClientRect();
  const color = getComputedStyle(task).color;
  const layer = document.createElement("div");
  Object.assign(layer.style, { position: "fixed", inset: "0", overflow: "hidden", pointerEvents: "none", zIndex: "10" });
  document.body.append(layer);

  const bit = (size: number, shape: Partial<CSSStyleDeclaration>, frames: Keyframe[], duration: number) => {
    const el = document.createElement("i");
    Object.assign(el.style, {
      position: "absolute",
      left: `${box.left + box.width / 2 - size / 2}px`,
      top: `${box.top + box.height / 2 - size / 2}px`,
      width: `${size}px`,
      height: `${size}px`,
      ...shape,
    });
    layer.append(el);
    return el.animate(frames, { duration, fill: "both" }).finished;
  };

  const unit = Math.max(8, box.width);
  const all: Promise<unknown>[] = [];
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * 2 * Math.PI;
    const at = (far: number) => `translate(${Math.cos(angle) * unit * far}px, ${Math.sin(angle) * unit * far}px)`;
    all.push(
      bit(unit * 0.2, { background: color, borderRadius: "50%" }, [
        { transform: `${at(0.6)} scale(1)`, easing: "ease-out" },
        { transform: `${at(1.5)} scale(0)` },
      ], 420),
    );
  }
  for (let i = 0; finished && i < 48; i++) {
    const x = between(-1, 1) * unit * 9;
    const up = -between(3, 10) * unit;
    const turn = between(-540, 540);
    all.push(
      bit(unit * between(0.22, 0.42), { background: CONFETTI[i % CONFETTI.length], borderRadius: i % 3 ? "15%" : "50%" }, [
        { transform: "translate(0, 0) scale(0.4)", easing: "cubic-bezier(0.1, 0.7, 0.4, 1)" },
        { transform: `translate(${x * 0.7}px, ${up}px) rotate(${turn / 2}deg) scale(1)`, offset: 0.35, easing: "cubic-bezier(0.5, 0, 0.9, 0.6)" },
        { transform: `translate(${x}px, ${up + unit * 16}px) rotate(${turn}deg) scale(0)` },
      ], between(1300, 1900)),
    );
  }
  void Promise.allSettled(all).then(() => layer.remove());
}
