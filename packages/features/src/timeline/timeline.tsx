import { Button, Chip, EmptyState, IconButton, Input } from "@sharely/ui";
import { Inbox, Search, SearchX, X } from "lucide-react";
import { type ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useText } from "../locale.tsx";
import type { Entry, EntryKind } from "./entry.ts";
import { EntryRow, type EntryRowActions } from "./entry-row.tsx";
import { formatDay } from "./format.ts";
import {
  type EntryFilter,
  type EntryGroup,
  filterEntries,
  groupEntries,
  isFiltering,
  NO_FILTER,
} from "./group-entries.ts";

const kinds: readonly EntryKind[] = ["text", "link", "image", "file"];
/** Rows added each time the end comes near. Searching always covers every item. */
const PAGE = 60;
/** Pinned items stay above the newest one, so only a few may push it down. */
const PINNED_SHOWN = 2;

export interface TimelineProps {
  /** Newest first. */
  entries: readonly Entry[];
  now: number;
  copiedId: string | null;
  highlightedId?: string | null;
  actions: EntryRowActions;
  /** What to do when nothing was shared yet. */
  emptyAction: ReactNode;
}

export function Timeline({
  entries,
  now,
  copiedId,
  highlightedId,
  actions,
  emptyAction,
}: TimelineProps) {
  const text = useText();
  const [searching, setSearching] = useState(false);
  const [filter, setFilter] = useState<EntryFilter>(NO_FILTER);
  const [allPinned, setAllPinned] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  // Typing stays quick while a long list is filtered.
  const applied = useDeferredValue(filter);
  const found = useMemo(() => filterEntries(entries, applied), [entries, applied]);
  const groups = useMemo(() => groupEntries(found.slice(0, limit), now), [found, limit, now]);
  const change = (next: Partial<EntryFilter>) => {
    setFilter((current) => ({ ...current, ...next }));
    setLimit(PAGE);
  };
  const close = () => {
    setSearching(false);
    change(NO_FILTER);
  };

  if (entries.length === 0) {
    return (
      <EmptyState
        image={<Inbox />}
        title={text("timeline.emptyTitle")}
        description={text("timeline.emptyBody")}
        action={emptyAction}
      />
    );
  }
  return (
    <section aria-label={text("timeline.label")} className="flex flex-col gap-3">
      {searching ? (
        <search
          className="flex flex-col gap-3"
          onKeyDown={(event) => event.key === "Escape" && close()}
        >
          <Input
            type="search"
            hideLabel
            autoFocus
            label={text("timeline.search")}
            placeholder={text("timeline.searchPlaceholder")}
            icon={<Search />}
            value={filter.query}
            onChange={(event) => change({ query: event.target.value })}
            trailing={
              <IconButton size="sm" label={text("timeline.closeSearch")} onClick={close}>
                <X />
              </IconButton>
            }
          />
          <div className="flex flex-wrap items-center gap-2">
            {kinds.map((kind) => (
              <Chip
                key={kind}
                selected={filter.kind === kind}
                onSelectedChange={(on) => change({ kind: on ? kind : null })}
              >
                {text(`timeline.${kind}`)}
              </Chip>
            ))}
            <p role="status" className="ml-auto text-label text-muted">
              {isFiltering(filter) && text("timeline.count", { count: found.length })}
            </p>
          </div>
        </search>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          icon={<Search />}
          className="self-end"
          onClick={() => setSearching(true)}
        >
          {text("timeline.search")}
        </Button>
      )}
      <p role="status" className="sr-only">
        {copiedId !== null && text("item.copied")}
      </p>
      {found.length === 0 && (
        <EmptyState
          image={<SearchX />}
          title={text("timeline.noMatchTitle")}
          description={text("timeline.noMatchBody")}
          action={<Button onClick={() => change(NO_FILTER)}>{text("timeline.clear")}</Button>}
        />
      )}
      {groups.map((group) => {
        const folded =
          group.day === "pinned" &&
          !allPinned &&
          !isFiltering(applied) &&
          group.entries.length > PINNED_SHOWN;
        const shown = folded ? group.entries.slice(0, PINNED_SHOWN) : group.entries;
        return (
          <Group key={group.day} group={group}>
            <ul>
              {shown.map((entry) => (
                <li key={entry.id}>
                  <EntryRow
                    {...{ entry, now, actions }}
                    copied={entry.id === copiedId}
                    highlighted={entry.id === highlightedId}
                  />
                </li>
              ))}
            </ul>
            {folded && (
              <Button variant="ghost" size="sm" onClick={() => setAllPinned(true)}>
                {text("timeline.allPinned", { count: group.entries.length })}
              </Button>
            )}
          </Group>
        );
      })}
      {found.length > limit && (
        <EndMarker onNear={() => setLimit((current) => current + PAGE)} key={limit} />
      )}
    </section>
  );
}

function Group({ group, children }: { group: EntryGroup; children: ReactNode }) {
  const text = useText();
  const locale = useLocale();
  const { day, entries } = group;
  const title =
    day === "pinned"
      ? text("timeline.pinned")
      : day === 0
        ? text("timeline.today")
        : day === 1
          ? text("timeline.yesterday")
          : formatDay(entries[0]?.at ?? 0, locale);
  return (
    <div>
      <h2 className="px-3.5 py-1.5 font-semibold text-label text-muted">{title}</h2>
      {children}
    </div>
  );
}

function EndMarker({ onNear }: { onNear: () => void }) {
  const marker = useRef<HTMLDivElement>(null);
  const near = useRef(onNear);
  useEffect(() => {
    if (!marker.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => entry?.isIntersecting && near.current(),
      { rootMargin: "1200px" },
    );
    observer.observe(marker.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={marker} aria-hidden="true" className="h-px" />;
}
