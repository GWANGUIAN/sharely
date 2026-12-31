import { expect, test } from "vitest";
import { languageOf } from "./language.ts";

test("the language that was chosen before wins", () => {
  expect(languageOf("en", ["ko-KR", "ko"])).toBe("en");
});

test("the browser decides on the first visit", () => {
  expect(languageOf(null, ["fr", "ko-KR", "en"])).toBe("ko");
  expect(languageOf(null, ["fr"])).toBe("en");
});

test("ignores a value that is no language of ours", () => {
  expect(languageOf("../evil", ["ko"])).toBe("ko");
});
