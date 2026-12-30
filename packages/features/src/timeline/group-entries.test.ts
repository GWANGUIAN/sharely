import { expect, test } from "vitest";
import type { Entry } from "./entry.ts";
import { filterEntries, NO_FILTER, rowsOf } from "./group-entries.ts";

const now = new Date(2026, 11, 30, 9).getTime();
const entry = (id: string, change: Partial<Entry> = {}): Entry => ({
  id,
  kind: "text",
  body: id,
  title: null,
  picture: null,
  size: null,
  sender: { kind: "device", name: "MacBook Air" },
  at: now,
  isPinned: false,
  isAvailable: true,
  delivery: { state: "received" },
  ...change,
});
const summary = (entries: readonly Entry[], pinnedShown?: number) =>
  rowsOf(entries, now, pinnedShown).map((row) =>
    row.type === "heading" ? row.day : row.type === "entry" ? row.entry.id : `+${row.count}`,
  );

test("puts pinned items first and splits the rest by calendar day", () => {
  const lateYesterday = new Date(2026, 11, 29, 23, 59).getTime();
  const entries = [entry("a"), entry("b", { isPinned: true }), entry("c", { at: lateYesterday })];
  expect(summary(entries)).toEqual(["pinned", "b", 0, "a", 1, "c"]);
});

test("folds all but a few pinned items", () => {
  const entries = ["a", "b", "c"].map((id) => entry(id, { isPinned: true }));
  expect(summary(entries, 2)).toEqual(["pinned", "a", "b", "+3"]);
  expect(summary(entries, 3)).toEqual(["pinned", "a", "b", "c"]);
});

test("no day appears twice when clocks are wrong or an item came late", () => {
  const ahead = entry("ahead", { at: now + 86_400_000 });
  const late = entry("late", { at: now - 3 * 86_400_000 });
  const old = entry("old", { at: now - 2 * 86_400_000 });
  const entries = [ahead, late, entry("a"), old];
  expect(summary(entries)).toEqual([0, "ahead", "late", "a", 2, "old"]);
  const withDay = rowsOf(entries, now).flatMap((row) =>
    row.type === "entry" && row.withDay ? [row.entry.id] : [],
  );
  expect(withDay).toEqual(["late"]);
});

test("matches every word in the text, the title or the device name", () => {
  const entries = [
    entry("Meeting link"),
    entry("Meeting notes", { sender: { kind: "device", name: "Galaxy" } }),
    entry("https://example.com", { kind: "link", title: "Team meeting" }),
  ];
  const found = (query: string) =>
    filterEntries(entries, { ...NO_FILTER, query }).map(({ body }) => body);
  expect(found("meeting galaxy")).toEqual(["Meeting notes"]);
  expect(found("team")).toEqual(["https://example.com"]);
  expect(found("  ")).toHaveLength(3);
  expect(found("photo")).toEqual([]);
});

test("filters by kind", () => {
  const entries = [entry("a"), entry("b", { kind: "file" })];
  expect(filterEntries(entries, { query: "", kind: "file" }).map(({ id }) => id)).toEqual(["b"]);
});
