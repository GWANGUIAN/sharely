import { expect, test } from "vitest";
import { brandColors } from "./index.ts";

test("brand colours are six-digit hex values", () => {
  for (const color of Object.values(brandColors)) {
    expect(color).toMatch(/^#[0-9A-F]{6}$/);
  }
});
