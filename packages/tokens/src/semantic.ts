import { amber, coral, green, night, red, sky } from "./primitives.ts";

/** What a colour is for. Each theme must fill in every name. */
export interface SemanticColors {
  /** Page background. */
  bg: string;
  /** Cards and dialogs. */
  surface: string;
  /** Anything that floats above a surface: toasts, menus, secondary buttons. */
  raised: string;
  "raised-hover": string;
  /** Inside of text fields. */
  field: string;
  /** Decorative separators. */
  line: string;
  /** Edges that identify a control. At least 3:1 against its surroundings. */
  "line-strong": string;
  ink: string;
  muted: string;
  /** Filled with the logo colour. Text on it is `on-accent`, never white. */
  accent: string;
  "accent-hover": string;
  "accent-press": string;
  "on-accent": string;
  /** Accent as a text or icon colour. */
  "accent-text": string;
  "accent-soft": string;
  danger: string;
  "danger-hover": string;
  "danger-press": string;
  "on-danger": string;
  "danger-text": string;
  "danger-soft": string;
  "success-text": string;
  "success-soft": string;
  "warning-text": string;
  "warning-soft": string;
  "coral-text": string;
  "coral-soft": string;
  /** Gradient of the product name in the logo, from the colour of the mark. */
  "logo-title-from": string;
  "logo-title-to": string;
  focus: string;
  /** Behind dialogs. */
  scrim: string;
  /** One dot of the background pattern. */
  dot: string;
  /** Light caught by the top edge of a surface. */
  sheen: string;
}

export type ThemeName = "dark" | "light";

const filled = {
  accent: sky[400],
  "accent-hover": sky[300],
  "accent-press": sky[500],
  "on-accent": night[950],
  danger: red[400],
  "danger-hover": red[300],
  "danger-press": red[500],
  "on-danger": night[950],
};

export const semanticColors: Record<ThemeName, SemanticColors> = {
  dark: {
    ...filled,
    bg: night[900],
    surface: night[850],
    raised: night[800],
    "raised-hover": night[750],
    field: night[900],
    line: night[700],
    "line-strong": night[500],
    ink: night[100],
    muted: night[400],
    "accent-text": sky[300],
    "accent-soft": sky[900],
    "danger-text": red[300],
    "danger-soft": red[900],
    "success-text": green[300],
    "success-soft": green[900],
    "warning-text": amber[300],
    "warning-soft": amber[900],
    "coral-text": coral[300],
    "coral-soft": coral[900],
    "logo-title-from": sky[400],
    "logo-title-to": "#8FD3FF",
    focus: sky[300],
    scrim: "#05080CB8",
    dot: "#4AA9FF26",
    sheen: "#FFFFFF0D",
  },
  light: {
    ...filled,
    bg: night[50],
    surface: night[0],
    raised: night[0],
    "raised-hover": sky[50],
    field: night[0],
    line: night[200],
    "line-strong": night[500],
    ink: night[950],
    muted: night[600],
    "accent-text": sky[700],
    "accent-soft": sky[100],
    "danger-text": red[700],
    "danger-soft": red[100],
    "success-text": green[700],
    "success-soft": green[100],
    "warning-text": amber[700],
    "warning-soft": amber[100],
    "coral-text": coral[700],
    "coral-soft": coral[100],
    "logo-title-from": sky[400],
    "logo-title-to": "#1565C0",
    focus: sky[700],
    scrim: "#0B1A2B73",
    dot: "#1976D229",
    sheen: "#FFFFFF00",
  },
};

/** Changes applied when the system asks for more contrast. */
export const highContrastColors: Record<ThemeName, Partial<SemanticColors>> = {
  dark: { line: night[400], "line-strong": night[300], muted: night[200], dot: "#00000000" },
  light: { line: night[500], "line-strong": night[600], muted: night[700], dot: "#00000000" },
};
