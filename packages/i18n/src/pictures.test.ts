import { expect, test } from "vitest";
import { pictureOf } from "./pictures.ts";

const numbers = Array.from({ length: 256 }, (_, number) => number);

test("there are 256 pictures, and no two share an emoji or a name", () => {
  for (const locale of ["ko", "en"] as const) {
    const pictures = numbers.map((number) => pictureOf(number, locale));
    expect(new Set(pictures.map(({ emoji }) => emoji)).size).toBe(256);
    expect(new Set(pictures.map(({ name }) => name.toLowerCase())).size).toBe(256);
  }
  expect(() => pictureOf(256, "ko")).toThrow(RangeError);
});

/** If this fails, put the pictures back: older apps would show other ones for the same numbers. */
test("the order never changes", () => {
  let hash = 0;
  for (const number of numbers) {
    for (const character of pictureOf(number, "en").emoji) {
      hash = (Math.imul(hash, 31) + (character.codePointAt(0) ?? 0)) | 0;
    }
  }
  expect(hash).toBe(-1637784249);
});
