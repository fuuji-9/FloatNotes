/**
 * Parts of a note that keep themselves up to date, written as "{time}", "{day}",
 * "{date}" or "{countdown 2027-03-01}". Keep in step with name_live_parts in
 * src-tauri/src/settings.rs.
 */
const PARTS = /\{(?:(time|day|date)|countdown (\d{4})-(\d\d)-(\d\d))\}/g;

const FORMATS: Record<string, Intl.DateTimeFormatOptions> = {
  time: { hour: "numeric", minute: "2-digit" },
  day: { weekday: "long" },
  date: { day: "numeric", month: "long" },
};

/** Calendar days, so that tomorrow is always one day away. */
function daysUntil(now: Date, year: number, month: number, day: number): string {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.max(0, Math.round((Date.UTC(year, month - 1, day) - today) / 86_400_000));
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** The text with every live part filled in. */
export const fillIn = (text: string, now = new Date()) =>
  text.replace(PARTS, (_, kind: string | undefined, y: string, m: string, d: string) =>
    kind ? now.toLocaleString(undefined, FORMATS[kind]) : daysUntil(now, Number(y), Number(m), Number(d)),
  );

export const isLive = (text: string) => text.search(PARTS) >= 0;

/** A local date as 2026-12-26. */
export const isoDay = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0")).join("-");

/** Call `update` as each minute begins, and on coming back into view. */
export function everyMinute(update: () => void) {
  let timer = 0;
  const wait = () => {
    clearTimeout(timer);
    timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 20);
  };
  const tick = () => {
    update();
    wait();
  };
  // Timers sleep along with the computer, and when windows cover the page.
  document.addEventListener("visibilitychange", () => document.hidden || tick());
  wait();
}
