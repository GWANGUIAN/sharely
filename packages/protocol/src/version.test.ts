import { expect, test } from "vitest";
import { checkVersion } from "./version.ts";

test("accepts the minimum version and newer", () => {
  expect(checkVersion(2, 2)).toEqual({ ok: true, value: 2 });
  expect(checkVersion(3, 2)).toEqual({ ok: true, value: 3 });
});

test("asks older versions to upgrade", () => {
  expect(checkVersion(1, 2)).toEqual({
    ok: false,
    error: { code: "UPGRADE_REQUIRED", retryable: false },
  });
});
