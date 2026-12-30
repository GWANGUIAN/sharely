import type { ThemeColors } from "./index.ts";

function luminance(hex: string): number {
  if (!/^#[0-9A-F]{6}$/.test(hex)) throw new Error(`Expected an opaque hex colour, got ${hex}`);
  const channel = (start: number) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG 2 contrast ratio of two opaque `#RRGGBB` colours. */
export function contrastRatio(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

type Name = keyof ThemeColors;

/** Every text colour with the backgrounds it may sit on. A pair that is not here is not allowed. */
export const textPairs: Partial<Record<Name, readonly Name[]>> = {
  ink: ["bg", "surface", "raised", "raised-hover", "field-bg", "accent-soft", "danger-soft"],
  muted: ["bg", "surface", "raised", "raised-hover", "field-bg"],
  "accent-text": ["bg", "surface", "raised", "raised-hover", "accent-soft"],
  "danger-text": ["bg", "surface", "raised", "raised-hover", "danger-soft"],
  "success-text": ["bg", "surface", "raised", "success-soft"],
  "warning-text": ["bg", "surface", "raised", "warning-soft"],
  "coral-text": ["bg", "surface", "raised", "coral-soft"],
  "on-accent": ["accent", "accent-hover", "accent-press"],
  "on-danger": ["danger", "danger-hover", "danger-press"],
  "on-brand-card": ["brand-card-from", "brand-card-to"],
  "on-brand-card-muted": ["brand-card-from", "brand-card-to"],
};

/** Control edges and focus rings, which need 3:1. */
export const edgePairs: Partial<Record<Name, readonly Name[]>> = {
  "field-line": ["bg", "surface", "field-bg"],
  "line-strong": ["bg", "surface", "raised"],
  focus: ["bg", "surface", "raised"],
  "accent-text": ["field", "bg", "surface"],
  "qr-ink": ["qr-paper"],
};
