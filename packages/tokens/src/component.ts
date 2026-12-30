import { night, sky } from "./primitives.ts";
import type { SemanticColors } from "./semantic.ts";

/** Colours that belong to one component. Derived from a theme so both themes stay in step. */
export function componentColors(color: SemanticColors) {
  return {
    "field-bg": color.field,
    "field-line": color["line-strong"],
    "card-bg": color.surface,
    "dialog-bg": color.surface,
    "toast-bg": color.raised,
    /** Dark on light in both themes: some scanners cannot read an inverted code. */
    "qr-ink": night[950],
    "qr-paper": night[0],
    "logo-body": sky[400],
    "logo-overlap": sky[500],
    /** The connection card keeps the same look in both themes. */
    "brand-card-from": sky[600],
    "brand-card-to": sky[800],
    "brand-card-shape": "#0A387F80",
    "on-brand-card": night[0],
    "on-brand-card-muted": sky[100],
  };
}

export const radius = {
  key: "6px",
  button: "14px",
  toast: "14px",
  field: "16px",
  card: "18px",
  dialog: "20px",
  chip: "20px",
  "brand-card": "24px",
  full: "9999px",
} as const;

export const shadow = {
  dark: {
    card: "inset 0 1px 0 #FFFFFF0A, 0 1px 2px #00000040",
    raised: "inset 0 1px 0 #FFFFFF12, 0 12px 32px -8px #000000A6, 0 2px 6px #0000004D",
    dialog: "inset 0 1px 0 #FFFFFF12, 0 32px 80px -16px #000000CC, 0 4px 16px #00000059",
    button: "inset 0 1px 0 #FFFFFF59, 0 1px 2px #00000059",
  },
  light: {
    card: "0 1px 2px #0B1A2B0F, 0 4px 16px -8px #0B1A2B1A",
    raised: "0 12px 32px -8px #0B1A2B33, 0 2px 6px #0B1A2B14",
    dialog: "0 32px 80px -16px #0B1A2B4D, 0 4px 16px #0B1A2B1A",
    button: "inset 0 1px 0 #FFFFFF59, 0 1px 2px #0B1A2B26",
  },
} as const;
