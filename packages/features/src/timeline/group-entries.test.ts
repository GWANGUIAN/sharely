import { expect, test } from "vitest";
import type { Entry } from "./entry.ts";
import { filterEntries, groupEntries, NO_FILTER } from "./group-entries.ts";

const now = new Date(2026, 11, 30, 9).getTime();
const entry = (id: string, change: Partial<Entry> = {}): Entry => ({
  id,
  kind: "text",
  body: id,
  mine: false,
  from: "MacBook Air",
  at: now,
  pinned: false,
  delivery: { state: "received" },
  ...change,
});

test("puts pinned items first and splits the rest by calendar day", () => {
  const lateYesterday = new Date(2026, 11, 29, 23, 59).getTime();
  const groups = groupEntries(
    [entry("a"), entry("b", { pinned: true }), entry("c", { at: lateYesterday })],
    now,
  );
  expect(groups.map(({ day, entries }) => [day, entries.map(({ id }) => id)])).toEqual([
    ["pinned", ["b"]],
    [0, ["a"]],
    [1, ["c"]],
  ]);
});

test("an item from a clock that runs ahead still counts as today", () => {
  expect(groupEntries([entry("a", { at: now + 86_400_000 })], now)[0]?.day).toBe(0);
});

test("matches every word in the text or the device name", () => {
  const entries = [entry("Meeting link"), entry("Meeting notes", { from: "Galaxy" })];
  const found = (query: string) =>
    filterEntries(entries, { ...NO_FILTER, query }).map(({ body }) => body);
  expect(found("meeting galaxy")).toEqual(["Meeting notes"]);
  expect(found("  ")).toHaveLength(2);
  expect(found("photo")).toEqual([]);
});

test("filters by kind", () => {
  const entries = [entry("a"), entry("b", { kind: "file" })];
  expect(filterEntries(entries, { query: "", kind: "file" }).map(({ id }) => id)).toEqual(["b"]);
});
