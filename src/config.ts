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
  italic: boolean;
  textAlign: "left" | "center" | "right";
  verticalAlign: "flex-start" | "center" | "flex-end";
  /** "auto" follows `textAlign`, which also picks the side of the screen. */
  lineAlign: "auto" | "left" | "center" | "right";
  /** Placed by hand at `x` and `y`. The two alignments then say which side of the
      note is held at that point. */
  free: boolean;
  /** Fractions of the screen's size. */
  x: number;
  y: number;
  /** Untick every item when a new day starts. */
  daily: boolean;
  padding: number;
  maxWidth: number;
  card: boolean;
  cardColor: string;
  cardOpacity: number;
  cardPadX: number;
  cardPadY: number;
  cardRadius: number;
  cardBorder: number;
  cardBorderColor: string;
  cardShadow: number;
  shadowColor: string;
  shadowOpacity: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowBlur: number;
};

export type ThemeMode = "system" | "light" | "dark";

export type Layout = { id: string; name: string; notes: Note[] };

/** Shortcuts that work in any app, such as "Ctrl+Alt+N". Empty for none. */
export type Keys = { add: string; peek: string; edit: string; toggle: string };

/** Mirrors `Doc` in src-tauri/src/settings.rs. */
export type Doc = {
  /** The notes of the current layout, whose own list is only a copy of these. */
  notes: Note[];
  layouts: Layout[];
  /** Id of the current layout. */
  layout: string;
  hidden: boolean;
  display: string;
  theme: ThemeMode;
  shortcuts: boolean;
  keys: Keys;
  /** Sparks when an item is ticked. */
  celebrate: boolean;
  day: string;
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

/** An installed font family, and the weights it really has. */
export type Family = { name: string; weights: number[] };

/** The fonts that come with the app, and their weights. Faces are declared in fonts.css. */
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

/** The one of `weights` that is closest to the wanted one. */
export function closestWeight(weights: number[], wanted: string): string {
  const target = Number(wanted) || 400;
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

export type Look = Omit<
  Note,
  "id" | "visible" | "text" | "textAlign" | "verticalAlign" | "free" | "x" | "y" | "daily" | "padding" | "maxWidth"
>;

const plain = {
  italic: false, lineAlign: "auto" as const, letterSpacing: 0, lineHeight: 1.2,
  card: false, cardColor: "#17141c", cardOpacity: 0.6, cardPadX: 28, cardPadY: 24, cardRadius: 14,
  cardBorder: 0, cardBorderColor: "#ffffff", cardShadow: 0,
};
const noShadow = shadow("#000000", 0, 0, 0, 0);

/** One-click styles. They leave the words and the position alone. */
export const LOOKS = {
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
  Ink: {
    ...plain, ...noShadow,
    fontFamily: "Playfair Display", fontWeight: "600", fontSize: 60, lineHeight: 1.15, color: "#1b1a22",
  },
  Paper: {
    ...plain, ...noShadow,
    fontFamily: "DM Sans", fontWeight: "500", fontSize: 28, lineHeight: 1.4, color: "#23212b", lineAlign: "left",
    card: true, cardColor: "#ffffff", cardOpacity: 0.96, cardRadius: 6, cardPadX: 32, cardPadY: 30, cardShadow: 0.35,
  },
  Sticky: {
    ...plain, ...noShadow,
    fontFamily: "Parkinsans", fontWeight: "500", fontSize: 28, lineHeight: 1.35, color: "#2f2a12", lineAlign: "left",
    card: true, cardColor: "#ffdf6b", cardOpacity: 1, cardRadius: 4, cardShadow: 0.25,
  },
  Smoke: {
    ...plain, ...noShadow,
    fontFamily: "DM Sans", fontWeight: "500", fontSize: 30, lineHeight: 1.35, color: "#ffffff", lineAlign: "left",
    card: true, cardOpacity: 0.62, cardRadius: 20,
  },
  Outline: {
    ...plain, ...shadow("#000000", 0.4, 0, 1, 8),
    fontFamily: "Lexend", fontWeight: "400", fontSize: 32, lineHeight: 1.35, color: "#ffffff",
    card: true, cardOpacity: 0.12, cardRadius: 60, cardPadX: 40, cardBorder: 2,
  },
  Neon: {
    ...plain, ...shadow("#ff4fc3", 0.9, 0, 0, 26),
    fontFamily: "Lexend", fontWeight: "300", fontSize: 64, letterSpacing: 1, color: "#ffd9f3",
  },
} satisfies Record<string, Look>;

/** Two rows in the editor: light colours for dark wallpapers, then the reverse. */
export const COLORS: Record<string, string> = {
  White: "#ffffff",
  Cream: "#fff4df",
  Yellow: "#ffdf6b",
  Peach: "#ffc09a",
  Coral: "#ff8a73",
  Pink: "#ff9fd8",
  Violet: "#b79cf0",
  Blue: "#7fc4ff",
  Mint: "#8fe0a8",
  Silver: "#c3c1cc",
  Black: "#17141c",
  Slate: "#4a4d5c",
  Navy: "#1c2f63",
  Teal: "#0d5563",
  Forest: "#1e4f38",
  Olive: "#5c5a1c",
  Rust: "#a2401c",
  Burgundy: "#6f1c36",
  Plum: "#4b2872",
};

const KEY_NAMES: Record<string, string> = {
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Comma: ",", Period: ".", Slash: "/", Semicolon: ";",
  Quote: "'", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Minus: "-", Equal: "=", Backquote: "`",
};
const MAC_NAMES: Record<string, string> = { Ctrl: "⌃", Alt: "⌥", Cmd: "⌘", Shift: "⇧" };

/** What is printed on each key of a shortcut. */
export const keyNames = (combo: string, mac: boolean) =>
  combo.split("+").map((key) => (mac && MAC_NAMES[key]) || KEY_NAMES[key] || key);

export const SPOT_NAMES = {
  left: "left",
  center: "center",
  right: "right",
  "flex-start": "Top",
  "flex-end": "Bottom",
} as const;
