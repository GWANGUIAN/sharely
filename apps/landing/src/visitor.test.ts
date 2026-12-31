import { expect, test } from "vitest";
import { platformOf } from "./visitor.ts";

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";

test.each([
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0", 0, "windows"],
  ["Mozilla/5.0 (Linux; Android 13; SM-G986N) Chrome/140.0 Mobile", 5, "android"],
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Safari/604.1", 5, "iphone"],
  [MAC, 0, "mac"],
  ["Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0", 0, null],
])("%s", (userAgent, touchPoints, platform) => {
  expect(platformOf({ userAgent, touchPoints })).toBe(platform);
});

test("an iPad is not a Mac", () => {
  expect(platformOf({ userAgent: MAC, touchPoints: 5 })).toBeNull();
});
