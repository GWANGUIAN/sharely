import type { Entry, EntryKind } from "./entry.ts";

/** What is looked at to find an item. */
export type Searchable = Pick<Entry, "kind" | "body" | "title" | "sender">;

export interface EntryFilter {
  query: string;
  kind: EntryKind | null;
}

export const NO_FILTER: EntryFilter = { query: "", kind: null };
export const isFiltering = ({ query, kind }: EntryFilter) => query.trim() !== "" || kind !== null;

// Rows keep their object while nothing changes, so each text is prepared once.
const haystacks = new WeakMap<Searchable, string>();

function haystackOf(entry: Searchable): string {
  const known = haystacks.get(entry);
  if (known !== undefined) return known;
  const { body, title, sender } = entry;
  const name = sender.kind === "device" ? sender.name : "";
  const haystack = `${body}\n${title ?? ""}\n${name}`.toLowerCase();
  haystacks.set(entry, haystack);
  return haystack;
}

export function filterEntries<Row extends Searchable>(
  entries: readonly Row[],
  filter: EntryFilter,
): readonly Row[] {
  if (!isFiltering(filter)) return entries;
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter(
    (entry) =>
      (filter.kind === null || entry.kind === filter.kind) &&
      words.every((word) => haystackOf(entry).includes(word)),
  );
}

export type TimelineRow =
  /** `day` is how many days ago the items below it came. */
  | { type: "heading"; key: string; day: "pinned" | number; at: number }
  /** `withDay` when the heading above does not say from which day it is. */
  | { type: "entry"; key: string; entry: Entry; withDay: boolean }
  | { type: "more-pinned"; key: string; count: number };

const startOfDay = (moment: number) => new Date(moment).setHours(0, 0, 0, 0);
const DAY = 86_400_000;

/**
 * One flat list, because only the rows on the screen are drawn. Pinned items come first, then one
 * heading per day. Expects the newest item first. `pinnedShown` folds the other pinned items.
 */
export function rowsOf(
  entries: readonly Entry[],
  now: number,
  pinnedShown = Number.POSITIVE_INFINITY,
): TimelineRow[] {
  const rows: TimelineRow[] = [];
  const pinned = entries.filter(({ isPinned }) => isPinned);
  if (pinned.length > 0) rows.push({ type: "heading", key: "pinned", day: "pinned", at: 0 });
  for (const entry of pinned.slice(0, pinnedShown)) {
    rows.push({ type: "entry", key: entry.id, entry, withDay: true });
  }
  if (pinned.length > pinnedShown) {
    rows.push({ type: "more-pinned", key: "more-pinned", count: pinned.length });
  }
  let last: number | null = null;
  for (const { entry, day, sentDay } of daysOf(entries, now)) {
    if (day !== last) rows.push({ type: "heading", key: `day-${day}`, day, at: entry.at });
    last = day;
    rows.push({ type: "entry", key: entry.id, entry, withDay: day !== sentDay });
  }
  return rows;
}

/**
 * An item that waited for a connection for days comes above newer ones. It belongs to the day of the
 * item below it, so that no day appears twice. A clock that runs ahead still means today.
 */
function daysOf(entries: readonly Entry[], now: number) {
  const today = startOfDay(now);
  let next = Number.POSITIVE_INFINITY;
  return entries
    .filter(({ isPinned }) => !isPinned)
    .reverse()
    .map((entry) => {
      // Rounded because a day has 23 or 25 hours when the clocks change.
      const sentDay = Math.max(0, Math.round((today - startOfDay(entry.at)) / DAY));
      next = Math.min(next, sentDay);
      return { entry, day: next, sentDay };
    })
    .reverse();
}
