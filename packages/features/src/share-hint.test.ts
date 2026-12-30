import { expect, test } from "vitest";
import { shareHint } from "./share-hint.ts";

test("depends on the capability, not on the platform name", () => {
  expect(shareHint({ autoShareOnCopy: true })).toBe("share.auto");
  expect(shareHint({ autoShareOnCopy: false })).toBe("share.manual");
});
