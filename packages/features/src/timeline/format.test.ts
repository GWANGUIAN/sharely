import { expect, test } from "vitest";
import { formatSize, formatTime } from "./format.ts";

test("keeps sizes short", () => {
  expect(formatSize(640, "en")).toBe("640 byte");
  expect(formatSize(2_400_000, "en")).toBe("2.4 MB");
  expect(formatSize(48_300_000, "en")).toBe("48 MB");
});

test("moves from minutes to the time of day", () => {
  const now = new Date(2026, 11, 30, 14, 0).getTime();
  expect(formatTime(now - 30_000, now, "en")).toBeNull();
  expect(formatTime(now - 5 * 60_000, now, "ko")).toBe("5분 전");
  expect(formatTime(now - 90 * 60_000, now, "en")).toMatch(/^12:30\sPM$/);
  expect(formatTime(now - 3 * 86_400_000, now, "ko", true)).toBe("12월 27일 (일)");
});
