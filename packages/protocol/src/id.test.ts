import { expect, test } from "vitest";
import { createId } from "./id.ts";

test("IDs are UUIDv7 and sort by time", () => {
  const now = Date.UTC(2026, 11, 31);
  const first = createId(now);
  expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(Number.parseInt(first.replaceAll("-", "").slice(0, 12), 16)).toBe(now);
  expect(createId(now + 1) > first).toBe(true);
  expect(createId(now)).not.toBe(first);
});
