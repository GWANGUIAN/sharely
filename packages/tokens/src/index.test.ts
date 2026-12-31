import { expect, test } from "vitest";
import {
  brandColors,
  contrastRatio,
  edgePairs,
  highContrastThemes,
  type ThemeColors,
  text,
  textPairs,
  themes,
} from "./index.ts";

const everyTheme = Object.entries({
  dark: themes.dark,
  light: themes.light,
  "dark, high contrast": highContrastThemes.dark,
  "light, high contrast": highContrastThemes.light,
});

function failures(colors: ThemeColors, pairs: typeof textPairs, minimum: number) {
  return Object.entries(pairs).flatMap(([front, backs]) =>
    backs.flatMap((back) => {
      const ratio = contrastRatio(colors[front as keyof ThemeColors], colors[back]);
      return ratio < minimum ? [`${front} on ${back}: ${ratio.toFixed(2)}`] : [];
    }),
  );
}

test("contrast ratio matches the WCAG reference values", () => {
  expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 5);
  expect(contrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
});

test.each(everyTheme)("text is readable: %s", (_, colors) => {
  expect(failures(colors, textPairs, 4.5)).toEqual([]);
});

test.each(everyTheme)("control edges are visible: %s", (_, colors) => {
  expect(failures(colors, edgePairs, 3)).toEqual([]);
});

test("every text colour lists its backgrounds", () => {
  const textColors = Object.keys(themes.dark).filter((name) =>
    /^(ink|muted|on-.*|.*-text)$/.test(name),
  );
  expect(Object.keys(textPairs).sort()).toEqual(textColors.sort());
});

test("the accent is the logo colour", () => {
  expect(brandColors).toEqual({ body: "#39AFFF", overlap: "#2899F3" });
  expect(themes.dark.accent).toBe(brandColors.body);
  expect(themes.dark["accent-press"]).toBe(brandColors.overlap);
});

test("no font size has the name of a colour", () => {
  // Both become `text-…` classes, and Tailwind silently takes the colour.
  const colors = Object.keys(themes.dark);
  expect(Object.keys(text).filter((name) => colors.includes(name))).toEqual([]);
});
