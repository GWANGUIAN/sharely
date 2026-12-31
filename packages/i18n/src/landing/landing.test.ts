import { expect, test } from "vitest";
import { landingMessages } from "./index.ts";

test("both languages say the same things and leave nothing empty", () => {
  expect(Object.keys(landingMessages.en)).toEqual(Object.keys(landingMessages.ko));
  for (const messages of Object.values(landingMessages)) {
    for (const [key, message] of Object.entries(messages)) {
      expect(message.trim(), key).not.toBe("");
    }
  }
});
