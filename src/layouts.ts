import { LOOKS, type Note } from "./config";

type Spot = Pick<Note, "textAlign" | "verticalAlign">;
const at = (textAlign: Note["textAlign"], verticalAlign: Note["verticalAlign"]): Spot => ({ textAlign, verticalAlign });
const topLeft = at("left", "flex-start");
const top = at("center", "flex-start");
const topRight = at("right", "flex-start");
const middle = at("center", "center");
const left = at("left", "center");
const bottomLeft = at("left", "flex-end");
const bottom = at("center", "flex-end");
const bottomRight = at("right", "flex-end");

function note(text: string, look: keyof typeof LOOKS, spot: Spot, changes: Partial<Note> = {}): Note {
  return { id: "", visible: true, text, padding: 48, maxWidth: 100, ...LOOKS[look], ...spot, ...changes };
}

const BIG = { fontSize: 40, cardPadX: 38, cardPadY: 36 };

/** Ready-made layouts to start from, sized for a screen this many px wide. */
const DESIGNED_FOR = 1700;
const TEMPLATES: Record<string, Note[]> = {
  "One big thing": [
    note("Finish the\none thing\nthat matters", "Headline", left, { fontSize: 150, letterSpacing: -5, lineHeight: 0.92, padding: 80 }),
  ],
  "Daily focus": [
    note("Today", "Quote", topLeft, { fontSize: 110, padding: 56 }),
    note("Must do\n☐ Write the first draft\n☐ Reply to Sam\n☐ 30 minutes outside", "Smoke", topRight, { fontSize: 38, cardPadX: 36, cardPadY: 34 }),
    note("Slow is smooth. Smooth is fast.", "Clean", bottomLeft, { fontFamily: "DM Sans", fontWeight: "500", fontSize: 34, padding: 56 }),
  ],
  "Sticky wall": [
    note("Call the dentist", "Sticky", topRight, { ...BIG }),
    note("Ideas\nA shorter intro\nAsk for feedback early", "Sticky", topLeft, { ...BIG, cardColor: "#ff9fd8", color: "#46122f" }),
    note("Pick up the parcel\nbefore 5", "Sticky", bottomRight, { ...BIG, cardColor: "#8fe0a8", color: "#12331f" }),
    note("Don't forget\nlunch", "Sticky", bottomLeft, { ...BIG, cardColor: "#7fc4ff", color: "#0f2c47" }),
  ],
  "Week plan": [
    note("This week", "Headline", top, { fontSize: 64, letterSpacing: -1.5 }),
    note("Monday\nPlan and inbox", "Paper", at("left", "center"), { fontSize: 38, cardPadX: 40, cardPadY: 38 }),
    note("Wednesday\nDeep work", "Paper", middle, { fontSize: 38, cardPadX: 40, cardPadY: 38 }),
    note("Friday\nReview and wrap up", "Paper", at("right", "center"), { fontSize: 38, cardPadX: 40, cardPadY: 38 }),
  ],
  "Quote of the day": [
    note("The best way out\nis always through", "Quote", middle, { fontSize: 120, lineHeight: 1 }),
    note("Robert Frost", "Outline", bottom, { fontSize: 22, cardPadX: 28, cardPadY: 16, padding: 64 }),
  ],
  "Light desk": [
    note("Make it simple", "Ink", topLeft, { fontSize: 96, padding: 64 }),
    note("Next up\n☐ Send the proposal\n☐ Book the venue", "Paper", bottomRight, { ...BIG, color: "#1c2f63" }),
  ],
  "Quiet corner": [
    note("Breathe. Then begin.", "Clean", bottomRight, {
      fontFamily: "DM Sans", fontWeight: "300", fontSize: 40, letterSpacing: 0.5, shadowOpacity: 0.4, shadowOffsetX: 0, shadowOffsetY: 1,
    }),
  ],
};

const SIZES = [
  "fontSize", "letterSpacing", "padding", "cardPadX", "cardPadY", "cardRadius",
  "shadowOffsetX", "shadowOffsetY", "shadowBlur",
] as const;

export const templateNames = Object.keys(TEMPLATES);

/** A template's notes, sized to fill a screen of this width as designed. */
export function templateNotes(name: string, screenWidth: number): Note[] {
  const scale = screenWidth / DESIGNED_FOR;
  return TEMPLATES[name].map((original, i) => {
    const copy = { ...original, id: `note-${i + 1}` };
    for (const key of SIZES) copy[key] = Math.round(copy[key] * scale * 2) / 2;
    return copy;
  });
}
