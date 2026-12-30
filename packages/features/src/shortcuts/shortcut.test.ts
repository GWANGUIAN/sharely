import { expect, test } from "vitest";
import { type KeyPress, nameOf, overlapsOf, readShortcut } from "./shortcut.ts";

function press(keys: string): KeyPress {
  const parts = keys.split("+");
  return {
    ctrlKey: parts.includes("Ctrl"),
    altKey: parts.includes("Alt"),
    shiftKey: parts.includes("Shift"),
    metaKey: parts.includes("Win"),
    code: parts.at(-1) ?? "",
  };
}

test.each([
  ["Ctrl+Shift+KeyC", "Ctrl+Shift+C"],
  ["Alt+Digit1", "Alt+1"],
  ["Ctrl+Alt+F5", "Ctrl+Alt+F5"],
  ["Ctrl+Shift+Space", "Ctrl+Shift+Space"],
])("accepts %s", (keys, name) => {
  const reading = readShortcut(press(keys));
  expect(reading.kind === "shortcut" && nameOf(reading.shortcut)).toBe(name);
});

test("waits while only modifiers are held", () => {
  expect(readShortcut(press("Ctrl+ControlLeft"))).toEqual({ kind: "partial", modifiers: ["Ctrl"] });
});

test.each([
  ["KeyC", "needsModifier"],
  ["Shift+KeyC", "needsModifier"],
  ["Win+KeyV", "windowsKey"],
  ["Win+MetaLeft", "windowsKey"],
  ["Ctrl+KeyC", "reserved"],
  ["Ctrl+Shift+F12", "reserved"],
  ["Alt+F4", "reserved"],
])("refuses %s because of %s", (keys, problem) => {
  expect(readShortcut(press(keys))).toMatchObject({ kind: "problem", problem });
});

test("knows which programs use the default keys", () => {
  expect(overlapsOf({ modifiers: ["Ctrl", "Shift"], key: "C" })).toContain("Chrome");
  expect(overlapsOf({ modifiers: ["Ctrl", "Alt"], key: "C" })).toEqual([]);
});
