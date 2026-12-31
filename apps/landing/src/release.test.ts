import { expect, test } from "vitest";
import { describeRelease } from "./release.ts";

test.each([
  ["ko", "1.0.0 · 6.7MB"],
  ["en", "1.0.0 · 6.7 MB"],
])("tells the version and the size in %s", (locale, expected) => {
  expect(describeRelease(locale, "1.0.0", 6_694_672)).toBe(expected);
});
