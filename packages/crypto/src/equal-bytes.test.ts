import { expect, test } from "vitest";
import { equalBytes } from "./equal-bytes.ts";

test("compares length and content", () => {
  const value = Uint8Array.of(1, 2, 3);
  expect(equalBytes(value, Uint8Array.of(1, 2, 3))).toBe(true);
  expect(equalBytes(value, Uint8Array.of(9, 2, 3))).toBe(false);
  expect(equalBytes(value, Uint8Array.of(1, 2))).toBe(false);
});
