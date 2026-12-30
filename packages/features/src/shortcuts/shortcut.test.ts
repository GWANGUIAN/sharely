import { expect, test } from "vitest";
import {
  acceleratorOf,
  type Keyboard,
  type KeyPress,
  nameOf,
  overlapsOf,
  readShortcut,
} from "./shortcut.ts";

function press(keys: string): KeyPress {
  const parts = keys.split("+");
  return {
    ctrlKey: parts.includes("Ctrl"),
    altKey: parts.includes("Alt"),
    shiftKey: parts.includes("Shift"),
    metaKey: parts.includes("Win") || parts.includes("Cmd"),
    code: parts.at(-1) ?? "",
  };
}

function nameAfter(keys: string, keyboard: Keyboard) {
  const reading = readShortcut(press(keys), keyboard);
  return reading.kind === "shortcut" && nameOf(reading.shortcut, keyboard);
}

test.each([
  ["Cmd+Shift+KeyC", "⇧⌘C"],
  ["Ctrl+Alt+Digit1", "⌃⌥1"],
  ["Cmd+Shift+Space", "⇧⌘Space"],
  ["Ctrl+Cmd+ArrowUp", "⌃⌘↑"],
  ["Cmd+F12", "⌘F12"],
])("accepts %s on a Mac", (keys, name) => {
  expect(nameAfter(keys, "mac")).toBe(name);
});

test.each([
  ["Alt+KeyC", "needsModifier"],
  ["Alt+Shift+KeyC", "needsModifier"],
  ["Cmd+KeyC", "reserved"],
  ["Cmd+Shift+Digit4", "reserved"],
  ["Ctrl+KeyC", "reserved"],
  ["Ctrl+Cmd+KeyQ", "reserved"],
])("refuses %s on a Mac because of %s", (keys, problem) => {
  expect(readShortcut(press(keys), "mac")).toMatchObject({ kind: "problem", problem });
});

test("the system gets the same keys that were pressed", () => {
  const reading = readShortcut(press("Cmd+Shift+KeyV"), "mac");
  expect(reading.kind === "shortcut" && acceleratorOf(reading.shortcut)).toBe("Shift+Meta+KeyV");
});

test.each([
  ["Ctrl+Shift+KeyC", "Ctrl+Shift+C"],
  ["Alt+Digit1", "Alt+1"],
  ["Ctrl+Alt+F5", "Ctrl+Alt+F5"],
  ["Ctrl+Shift+Space", "Ctrl+Shift+Space"],
])("accepts %s", (keys, name) => {
  expect(nameAfter(keys, "pc")).toBe(name);
});

test("waits while only modifiers are held", () => {
  expect(readShortcut(press("Ctrl+ControlLeft"), "pc")).toEqual({
    kind: "partial",
    modifiers: ["Ctrl"],
  });
  expect(readShortcut(press("Shift+Cmd+MetaLeft"), "mac")).toEqual({
    kind: "partial",
    modifiers: ["Shift", "Meta"],
  });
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
  expect(readShortcut(press(keys), "pc")).toMatchObject({ kind: "problem", problem });
});

test("knows which programs use the default keys", () => {
  expect(overlapsOf({ modifiers: ["Ctrl", "Shift"], key: "C" })).toContain("Chrome");
  expect(overlapsOf({ modifiers: ["Shift", "Meta"], key: "C" })).toContain("Safari");
  expect(overlapsOf({ modifiers: ["Ctrl", "Alt"], key: "C" })).toEqual([]);
});
