import { expect, test } from "vitest";
import { reconnectDelay } from "./reconnect-delay.ts";

test("stays between 1 and 60 seconds", () => {
  expect(reconnectDelay(0, () => 0)).toBe(1_000);
  expect(reconnectDelay(0, () => 1)).toBe(2_000);
  expect(reconnectDelay(100, () => 0)).toBe(1_000);
  expect(reconnectDelay(100, () => 1)).toBe(60_000);
});
