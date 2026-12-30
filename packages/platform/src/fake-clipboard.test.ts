import { expect, test } from "vitest";
import { createFakeClipboard } from "./fake-clipboard.ts";

test("starts empty and returns what was written", async () => {
  const clipboard = createFakeClipboard();
  expect(await clipboard.read()).toEqual({ ok: false, error: "empty" });
  await clipboard.write({ kind: "text", text: "hello" });
  expect(await clipboard.read()).toEqual({ ok: true, value: { kind: "text", text: "hello" } });
});
