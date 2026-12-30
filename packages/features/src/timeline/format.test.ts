import { expect, test } from "vitest";
import { formatDay, formatDuration, formatSize, formatTime } from "./format.ts";

test("keeps sizes short", () => {
  expect(formatSize(640, "en")).toBe("640 bytes");
  expect(formatSize(2_400_000, "en")).toBe("2.4 MB");
  expect(formatSize(48_300_000, "en")).toBe("48 MB");
});

test("says how long something takes in one unit", () => {
  expect(formatDuration(1, "en")).toBe("1 second");
  expect(formatDuration(59, "ko")).toBe("59초");
  expect(formatDuration(61, "ko")).toBe("2분");
  expect(formatDuration(4000, "en")).toBe("2 hours");
});

test("moves from minutes to the time of day", () => {
  const now = new Date(2026, 11, 30, 14, 0).getTime();
  expect(formatTime(now - 30_000, now, "en")).toBeNull();
  expect(formatTime(now - 5 * 60_000, now, "ko")).toBe("5분 전");
  expect(formatTime(now - 90 * 60_000, now, "en")).toMatch(/^12:30\sPM$/);
  expect(formatTime(now - 3 * 86_400_000, now, "ko", true)).toBe("12월 27일 (일)");
});

test("adds the year to a day of another year", () => {
  const now = new Date(2027, 0, 2).getTime();
  expect(formatDay(new Date(2026, 11, 27).getTime(), now, "ko")).toBe("2026년 12월 27일");
  expect(formatDay(now, now, "en")).toBe("Sat, January 2");
});
