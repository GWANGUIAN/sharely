import { expect, test } from "vitest";
import { messages, resolveLocale, translate } from "./index.ts";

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

test("every locale uses the same values in a message", () => {
  const names = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
  for (const [key, text] of Object.entries(messages.ko)) {
    expect(names(messages.en[key as keyof typeof messages.en])).toEqual(names(text));
  }
});

test("fills in values without reading them as patterns", () => {
  expect(translate("ko", "share.sentToMany", { device: "$& {count}", count: 2 })).toBe(
    "$& {count} 외 2대로 보냄",
  );
});

test("uses the first supported language and falls back to English", () => {
  expect(resolveLocale(["fr-FR", "ko-KR", "en"])).toBe("ko");
  expect(resolveLocale(["en-GB", "ko"])).toBe("en");
  expect(resolveLocale(["fr"])).toBe("en");
  expect(resolveLocale([])).toBe("en");
});
