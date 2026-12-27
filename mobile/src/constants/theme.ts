import { Platform } from "react-native";

// Dealt by craft-ui dna.mjs (dnaHash: 99f05ef2e9be)
// Palette: oat-plum | Type: manrope-source-code | Density: airy | Depth: flat/soft-elevated
export const COLORS = {
  bg: "#F7F4F1",            // Clean warm oatmeal canvas
  surface: "#EDE6E1",       // Soft stone-oatmeal surface
  card: "#FFFFFF",          // Pure crisp white card
  cardElevated: "#FFFFFF",
  recessed: "#FAF8F6",      // Subtle recessed quote/code strip
  ink: "#20171E",           // Deep plum-espresso ink
  muted: "#5F4F5B",         // Muted plum-taupe secondary text
  line: "#E2D9DF",          // Delicate 1px hairline border
  accent: "#6D2849",        // Deep Plum primary accent
  accentSoft: "rgba(109, 40, 73, 0.09)",
  accentInk: "#FFFFFF",
  sage: "#2A593E",          // Muted studio green for Paid / Active Reminder
  sageBg: "#EBF3EE",
  danger: "#B42318",
  dangerBg: "rgba(180, 35, 24, 0.08)",
} as const;

export const FONTS = {
  display: Platform.select({
    web: '"Manrope", -apple-system, BlinkMacSystemFont, sans-serif',
    ios: "System",
    android: "sans-serif",
    default: "sans-serif",
  }),
  body: Platform.select({
    web: '"Manrope", -apple-system, BlinkMacSystemFont, sans-serif',
    ios: "System",
    android: "sans-serif",
    default: "sans-serif",
  }),
  mono: Platform.select({
    web: '"Source Code Pro", ui-monospace, SFMono-Regular, Menlo, monospace',
    ios: "Menlo",
    android: "monospace",
    default: "monospace",
  }),
} as const;

export const SOFT_SHADOW = {
  shadowColor: "#20171E",
  shadowOffset: { width: 0, height: 6 },
  shadowOpacity: 0.05,
  shadowRadius: 16,
  elevation: 2,
} as const;

export const MANROPE_FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=Source+Code+Pro:wght@400;500;600&display=swap";
