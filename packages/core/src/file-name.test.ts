import { expect, test } from "vitest";
import { safeFileName } from "./file-name.ts";

test.each([
  ["보고서 (1).pdf", "보고서 (1).pdf"],
  ["../../etc/passwd", "_.._etc_passwd"],
  ["C:\\Windows\\a.exe", "C__Windows_a.exe"],
  ["..", "file"],
  ["name. ", "name"],
  ["CON.txt", "_CON.txt"],
  ["a\u202egnp.exe", "agnp.exe"],
  ["a\nb", "a_b"],
  ["\u1112\u1161\u11ab.txt", "한.txt"],
])("%j becomes %j", (name, safe) => {
  expect(safeFileName(name)).toBe(safe);
});

test("shortens a long name but keeps its extension", () => {
  const safe = safeFileName(`${"a".repeat(255)}.tar`);
  expect(safe).toHaveLength(200);
  expect(safe.endsWith(".tar")).toBe(true);
});
