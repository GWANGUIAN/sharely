import { expect, test } from "vitest";
import { readStartEntry } from "./start-entry.ts";

test.each(["482913", "482 913", " 482-913 "])("reads %j as a connection code", (text) => {
  expect(readStartEntry(text)).toEqual({ kind: "code", code: "482913" });
});

test.each(["SHRL-ABCD-EFGH-JKMN-PQRS", "shrl abcd efgh jkmn pqrs", "abcdefghjkmnpqrs"])(
  "reads %j as a registration key",
  (text) => {
    expect(readStartEntry(text)).toEqual({ kind: "key", key: "SHRL-ABCD-EFGH-JKMN-PQRS" });
  },
);

test("reads a key made of digits as a key", () => {
  expect(readStartEntry("SHRL-2345-6789-2345-6789").kind).toBe("key");
  expect(readStartEntry("2345678923456789").kind).toBe("key");
});

test("says what is wrong", () => {
  expect(readStartEntry("  ")).toEqual({ kind: "empty" });
  expect(readStartEntry("48291")).toEqual({ kind: "code-length" });
  expect(readStartEntry("SHRL-ABCD-EFGH-JKMN-PQ")).toEqual({ kind: "key-length", missing: 2 });
  expect(readStartEntry("SHRL-ABCD-EFGH-JKMN-PQRST")).toEqual({ kind: "key-too-long" });
  expect(readStartEntry("SHRL-ABCD-EFGH-JKMN-PQ0O")).toEqual({
    kind: "key-characters",
    characters: "0, O",
  });
});

test("tells a recovery code from a registration key", () => {
  const code = "SRCV-ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2-3456";
  expect(readStartEntry(code)).toEqual({ kind: "recovery", code });
  expect(readStartEntry(` ${code.toLowerCase().replaceAll("-", " ")}`)).toEqual({
    kind: "recovery",
    code,
  });
  expect(readStartEntry("SRCV-ABCD")).toEqual({ kind: "recovery-length", missing: 24 });
  expect(readStartEntry(`${code}7`)).toEqual({ kind: "recovery-too-long" });
  expect(readStartEntry("SRCV-ABC0")).toEqual({ kind: "recovery-characters", characters: "0" });
});
