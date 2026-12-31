import { landingMessages } from "@sharely/i18n/landing";
import { expect, test } from "vitest";
import { describeRelease } from "./release.ts";

test.each([
  ["ko", "버전 1.0.0 · 6.7MB"],
  ["en", "Version 1.0.0 · 6.7 MB"],
] as const)("tells the version and the size in %s", (locale, expected) => {
  const template = landingMessages[locale]["download.release"];
  expect(describeRelease(template, locale, "1.0.0", 6_694_672)).toBe(expected);
});
