import { expect, test } from "vitest";
import { messages, translate } from "./index.ts";

test("every locale has the same keys and no empty text", () => {
  const keys = Object.keys(messages.ko).sort();
  for (const table of Object.values(messages)) {
    expect(Object.keys(table).sort()).toEqual(keys);
    expect(Object.values(table).every((text) => text.trim() !== "")).toBe(true);
  }
});

test("picks the text of the requested locale", () => {
  expect(translate("en", "share.manual")).toBe(messages.en["share.manual"]);
  expect(translate("ko", "share.manual")).toBe(messages.ko["share.manual"]);
});
