import { expect, test } from "vitest";
import { createFakeClock } from "./fake-clock.ts";

test("moves only when advanced", async () => {
  const clock = createFakeClock(1_000);
  expect(clock.now()).toBe(1_000);
  await clock.advance(500);
  expect(clock.now()).toBe(1_500);
});

test("runs timers in order, also those that other timers add", async () => {
  const clock = createFakeClock();
  const seen: [string, number][] = [];
  const note = (name: string) => () => seen.push([name, clock.now()]);
  clock.schedule(30, note("late"));
  clock.schedule(10, () => {
    note("early")();
    clock.schedule(10, note("added"));
  });
  clock.schedule(5, note("cancelled"))();
  await clock.advance(25);
  expect(seen).toEqual([
    ["early", 10],
    ["added", 20],
  ]);
  await clock.runUntil(() => seen.length === 3);
  expect(clock.now()).toBe(30);
  await expect(clock.runUntil(() => false)).rejects.toThrow("still not done");
});
