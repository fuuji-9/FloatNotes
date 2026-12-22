/** Mirrors `Note` in src-tauri/src/settings.rs, which owns defaults and limits. */
export type Note = {
  id: string;
  visible: boolean;
  text: string;
  fontFamily: string;
  fontSize: number;
  letterSpacing: number;
  lineHeight: number;
  color: string;
  fontWeight: string;
  textAlign: "left" | "center" | "right";
  verticalAlign: "flex-start" | "center" | "flex-end";
  /** "auto" follows `textAlign`, which also picks the side of the screen. */
  lineAlign: "auto" | "left" | "center" | "right";
  padding: number;
  maxWidth: number;
  card: boolean;
  cardColor: string;
  cardOpacity: number;
  shadowColor: string;
  shadowOpacity: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowBlur: number;
};

export type ThemeMode = "system" | "light" | "dark";

/** Mirrors `Doc` in src-tauri/src/settings.rs. */
export type Doc = {
  notes: Note[];
  hidden: boolean;
  display: string;
  theme: ThemeMode;
  shortcuts: boolean;
};

/** `name` is only supplied where the system has friendly display names. */
export type Monitor = { id: string; primary: boolean; width: number; height: number; name?: string | null };

export type AppState = {
  doc: Doc;
  /** What to show first: a note id or "settings". */
  target: string | null;
  monitors: Monitor[];
  /** Size of the overlay in CSS pixels. */
  screen: { width: number; height: number } | null;
  takenShortcuts: string[];
  autostart: boolean;
  version: string;
  platform: string;
};

const range = (from: number, to: number) =>
  Array.from({ length: (to - from) / 100 + 1 }, (_, i) => from + i * 100);

/** Weights each family really has. Faces are declared in fonts.css. */
export const FONTS: Record<string, number[]> = {
  "system-ui": range(300, 700),
  "Bricolage Grotesque": range(200, 800),
  "DM Sans": range(100, 900),
  "Instrument Serif": [400],
  "Instrument Serif Italic": [400],
  Lexend: range(100, 900),
  Parkinsans: range(300, 800),
  "Playfair Display": range(400, 900),
};

export const WEIGHT_NAMES: Record<number, string> = {
  100: "Thin",
  200: "ExtraLight",
  300: "Light",
  400: "Regular",
  500: "Medium",
  600: "SemiBold",
  700: "Bold",
  800: "ExtraBold",
  900: "Black",
};

/** The weight a family has that is closest to the wanted one. */
export function closestWeight(family: string, wanted: string): string {
  const target = Number(wanted) || 400;
  const weights = FONTS[family] ?? [400, 700];
  return String(weights.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a)));
}

export type Shadow = Pick<Note, "shadowColor" | "shadowOpacity" | "shadowOffsetX" | "shadowOffsetY" | "shadowBlur">;

const shadow = (color: string, opacity: number, x: number, y: number, blur: number): Shadow => ({
  shadowColor: color,
  shadowOpacity: opacity,
  shadowOffsetX: x,
  shadowOffsetY: y,
  shadowBlur: blur,
});

/** "Glow" takes the colour of the text, so it is worked out per note. */
export const SHADOWS: Record<string, (note: Note) => Shadow> = {
  None: () => shadow("#000000", 0, 0, 0, 0),
  Soft: () => shadow("#000000", 0.7, 3, 3, 10),
  Crisp: () => shadow("#000000", 0.85, 3, 3, 0),
  Glow: (note) => shadow(note.color, 0.85, 0, 0, 24),
};

export type Look = Omit<Note, "id" | "visible" | "text" | "textAlign" | "verticalAlign" | "padding" | "maxWidth">;

const plain = { lineAlign: "auto" as const, letterSpacing: 0, lineHeight: 1.2, card: false, cardColor: "#17141c", cardOpacity: 0.6 };

/** One-click styles. They leave the words and the position alone. */
export const LOOKS: Record<string, Look> = {
  Clean: {
    ...plain, ...shadow("#000000", 0.7, 3, 3, 10),
    fontFamily: "system-ui", fontWeight: "700", fontSize: 48, color: "#ffffff",
  },
  Headline: {
    ...plain, ...shadow("#000000", 0.45, 0, 4, 24),
    fontFamily: "Bricolage Grotesque", fontWeight: "800", fontSize: 112, lineHeight: 0.95, letterSpacing: -3, color: "#ffffff",
  },
  Quote: {
    ...plain, ...shadow("#000000", 0.5, 0, 2, 16),
    fontFamily: "Instrument Serif Italic", fontWeight: "400", fontSize: 76, lineHeight: 1.1, color: "#fff4df",
  },
  Sticky: {
    ...plain, ...shadow("#000000", 0, 0, 0, 0),
    fontFamily: "Parkinsans", fontWeight: "500", fontSize: 28, lineHeight: 1.35, color: "#2f2a12",
    lineAlign: "left", card: true, cardColor: "#ffdf6b", cardOpacity: 1,
  },
  Smoke: {
    ...plain, ...shadow("#000000", 0, 0, 0, 0),
    fontFamily: "DM Sans", fontWeight: "500", fontSize: 30, lineHeight: 1.35, color: "#ffffff",
    lineAlign: "left", card: true, cardColor: "#17141c", cardOpacity: 0.62,
  },
  Neon: {
    ...plain, ...shadow("#ff4fc3", 0.9, 0, 0, 26),
    fontFamily: "Lexend", fontWeight: "300", fontSize: 64, letterSpacing: 1, color: "#ffd9f3",
  },
};

export const COLORS: Record<string, string> = {
  White: "#ffffff",
  Black: "#17141c",
  Cream: "#fff4df",
  Yellow: "#ffdf6b",
  Coral: "#ff8a73",
  Pink: "#ff9fd8",
  Violet: "#b79cf0",
  Blue: "#7fc4ff",
  Green: "#8fe0a8",
};

export const SPOT_NAMES = {
  left: "left",
  center: "center",
  right: "right",
  "flex-start": "Top",
  "flex-end": "Bottom",
} as const;
