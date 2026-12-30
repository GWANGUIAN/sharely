import type { Entry, EntryKind } from "./entry.ts";

export interface EntryFilter {
  query: string;
  kind: EntryKind | null;
}

export const NO_FILTER: EntryFilter = { query: "", kind: null };
export const isFiltering = ({ query, kind }: EntryFilter) => query.trim() !== "" || kind !== null;

export function filterEntries(entries: readonly Entry[], { query, kind }: EntryFilter) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((entry) => {
    if (kind !== null && entry.kind !== kind) return false;
    const haystack = `${entry.body} ${entry.from}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

export interface EntryGroup {
  /** `"pinned"`, or how many days ago the items were sent. */
  day: "pinned" | number;
  entries: Entry[];
}

const startOfDay = (moment: number) => new Date(moment).setHours(0, 0, 0, 0);
const DAY = 86_400_000;

/** Pinned items first, then one group per day. Expects the newest item first. */
export function groupEntries(entries: readonly Entry[], now: number): EntryGroup[] {
  const pinned = entries.filter((entry) => entry.pinned);
  const groups: EntryGroup[] = pinned.length > 0 ? [{ day: "pinned", entries: pinned }] : [];
  for (const entry of entries) {
    if (entry.pinned) continue;
    // Rounded because a day has 23 or 25 hours when the clocks change.
    const day = Math.max(0, Math.round((startOfDay(now) - startOfDay(entry.at)) / DAY));
    const last = groups.at(-1);
    if (last?.day === day) last.entries.push(entry);
    else groups.push({ day, entries: [entry] });
  }
  return groups;
}
