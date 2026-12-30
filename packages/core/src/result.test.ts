import { expect, test } from "vitest";
import { err, ok, type Result } from "./result.ts";

function parsePort(text: string): Result<number, "not-a-number"> {
  const port = Number(text);
  return Number.isInteger(port) ? ok(port) : err("not-a-number");
}

test("carries either a value or an error", () => {
  expect(parsePort("8080")).toEqual({ ok: true, value: 8080 });
  expect(parsePort("abc")).toEqual({ ok: false, error: "not-a-number" });
});
