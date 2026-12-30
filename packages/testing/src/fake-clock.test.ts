import { expect, test } from "vitest";
import { createFakeClock } from "./fake-clock.ts";

test("moves only when advanced", () => {
  const clock = createFakeClock(1_000);
  expect(clock.now()).toBe(1_000);
  clock.advance(500);
  expect(clock.now()).toBe(1_500);
});
