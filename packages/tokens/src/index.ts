import { componentColors } from "./component.ts";
import { highContrastColors, semanticColors, type ThemeName } from "./semantic.ts";

export { radius, shadow } from "./component.ts";
export { contrastRatio, edgePairs, textPairs } from "./contrast.ts";
export { brandColors } from "./primitives.ts";
export { breakpoint, dots, ease, font, fontWeight, motion, text } from "./scale.ts";
export { type SemanticColors, semanticColors, type ThemeName } from "./semantic.ts";

function resolve(theme: ThemeName, highContrast = false) {
  const semantic = {
    ...semanticColors[theme],
    ...(highContrast ? highContrastColors[theme] : {}),
  };
  return { ...semantic, ...componentColors(semantic) };
}

export type ThemeColors = ReturnType<typeof resolve>;

/** Every colour of a theme as plain values, for native windows and tests. */
export const themes: Record<ThemeName, ThemeColors> = {
  dark: resolve("dark"),
  light: resolve("light"),
};

export const highContrastThemes: Record<ThemeName, ThemeColors> = {
  dark: resolve("dark", true),
  light: resolve("light", true),
};
