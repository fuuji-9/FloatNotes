export type FontSources = {
  variable?: string;
  static?: Record<number, string>;
  italicStatic?: Record<number, string>;
};

export const FONT_MANIFEST: Record<string, FontSources> = {
  "Instrument Serif": {
    static: {
      400: "/fonts/Instrument_Serif/InstrumentSerif-Regular.ttf",
    },
  },
  "Instrument Serif Italic": {
    italicStatic: {
      400: "/fonts/Instrument_Serif/InstrumentSerif-Italic.ttf",
    },
  },
  "Lexend": {
    variable: "/fonts/Lexend/Lexend-VariableFont_wght.ttf",
    static: {
      100: "/fonts/Lexend/static/Lexend-Thin.ttf",
      200: "/fonts/Lexend/static/Lexend-ExtraLight.ttf",
      300: "/fonts/Lexend/static/Lexend-Light.ttf",
      400: "/fonts/Lexend/static/Lexend-Regular.ttf",
      500: "/fonts/Lexend/static/Lexend-Medium.ttf",
      600: "/fonts/Lexend/static/Lexend-SemiBold.ttf",
      700: "/fonts/Lexend/static/Lexend-Bold.ttf",
      800: "/fonts/Lexend/static/Lexend-ExtraBold.ttf",
      900: "/fonts/Lexend/static/Lexend-Black.ttf",
    },
  },
  "DM Sans": {
    variable: "/fonts/DM_Sans/DMSans-VariableFont_opsz,wght.ttf",
    static: {
      100: "/fonts/DM_Sans/static/DMSans-Thin.ttf",
      200: "/fonts/DM_Sans/static/DMSans-ExtraLight.ttf",
      300: "/fonts/DM_Sans/static/DMSans-Light.ttf",
      400: "/fonts/DM_Sans/static/DMSans-Regular.ttf",
      500: "/fonts/DM_Sans/static/DMSans-Medium.ttf",
      600: "/fonts/DM_Sans/static/DMSans-SemiBold.ttf",
      700: "/fonts/DM_Sans/static/DMSans-Bold.ttf",
      800: "/fonts/DM_Sans/static/DMSans-ExtraBold.ttf",
      900: "/fonts/DM_Sans/static/DMSans-Black.ttf",
    },
  },
  "Bricolage Grotesque": {
    variable: "/fonts/Bricolage_Grotesque/BricolageGrotesque-VariableFont_opsz,wdth,wght.ttf",
    static: {
      200: "/fonts/Bricolage_Grotesque/static/BricolageGrotesque-ExtraLight.ttf",
      300: "/fonts/Bricolage_Grotesque/static/BricolageGrotesque-Light.ttf",
      400: "/fonts/Bricolage_Grotesque/static/BricolageGrotesque-Regular.ttf",
      500: "/fonts/Bricolage_Grotesque/static/BricolageGrotesque-Medium.ttf",
      600: "/fonts/Bricolage_Grotesque/static/BricolageGrotesque-SemiBold.ttf",
      700: "/fonts/Bricolage_Grotesque/static/BricolageGrotesque-Bold.ttf",
      800: "/fonts/Bricolage_Grotesque/static/BricolageGrotesque-ExtraBold.ttf",
    },
  },
  "Playfair Display": {
    static: {
      400: "/fonts/Playfair_Display/static/PlayfairDisplay-Regular.ttf",
      500: "/fonts/Playfair_Display/static/PlayfairDisplay-Medium.ttf",
      600: "/fonts/Playfair_Display/static/PlayfairDisplay-SemiBold.ttf",
      700: "/fonts/Playfair_Display/static/PlayfairDisplay-Bold.ttf",
      800: "/fonts/Playfair_Display/static/PlayfairDisplay-ExtraBold.ttf",
      900: "/fonts/Playfair_Display/static/PlayfairDisplay-Black.ttf",
    },
  },
  "Parkinsans": {
    variable: "/fonts/Parkinsans/Parkinsans-VariableFont_wght.ttf",
    static: {
      300: "/fonts/Parkinsans/static/Parkinsans-Light.ttf",
      400: "/fonts/Parkinsans/static/Parkinsans-Regular.ttf",
      500: "/fonts/Parkinsans/static/Parkinsans-Medium.ttf",
      600: "/fonts/Parkinsans/static/Parkinsans-SemiBold.ttf",
      700: "/fonts/Parkinsans/static/Parkinsans-Bold.ttf",
      800: "/fonts/Parkinsans/static/Parkinsans-ExtraBold.ttf",
    },
  },
};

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
  display: "primary" | "secondary";
  shadowColor: string;
  shadowOpacity: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowBlur: number;
  clickThrough: boolean;
};

export const DEFAULTS: Settings = {
  text: "your text goes here",
  fontFamily: "system-ui",
  fontSize: 48,
  letterSpacing: 0,
  color: "#ffffff",
  fontWeight: "700",
  textAlign: "left",
  verticalAlign: "flex-start",
  padding: 20,
  display: "primary",
  shadowColor: "#000000",
  shadowOpacity: 0.7,
  shadowOffsetX: 3,
  shadowOffsetY: 3,
  shadowBlur: 10,
  clickThrough: true,
};
