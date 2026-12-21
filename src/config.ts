/** Mirrors `Settings` in src-tauri/src/settings.rs, which owns defaults and limits. */
export type Settings = {
  text: string;
  fontFamily: string;
  fontSize: number;
  letterSpacing: number;
  color: string;
  fontWeight: string;
  textAlign: "left" | "center" | "right";
  verticalAlign: "flex-start" | "center" | "flex-end";
  padding: number;
  display: string;
  shadowColor: string;
  shadowOpacity: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowBlur: number;
};

export type ThemeMode = "system" | "light" | "dark";

export type Monitor = { id: string; primary: boolean; width: number; height: number };

export type AppState = {
  settings: Settings;
  theme: ThemeMode;
  monitors: Monitor[];
  autostart: boolean;
  version: string;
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
