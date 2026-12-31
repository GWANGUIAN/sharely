import { Button, Chip, EmptyState, IconButton, Input } from "@sharely/ui";
import { Inbox, Search, SearchX, X } from "lucide-react";
import { type ReactNode, useDeferredValue, useMemo, useState } from "react";
import { useLocale, useText } from "../locale.tsx";
import type { Entry, EntryKind } from "./entry.ts";
import { type EntryActions, EntryRow } from "./entry-row.tsx";
import { formatDay } from "./format.ts";
import {
  type EntryFilter,
  filterEntries,
  isFiltering,
  NO_FILTER,
  rowsOf,
  type TimelineRow,
} from "./group-entries.ts";
import { kindViews } from "./kinds.tsx";
import { VirtualRows } from "./virtual-rows.tsx";

const kinds: readonly EntryKind[] = ["text", "link", "image", "file"];
/** Pinned items stay above the newest one, so only a few may push it down. */
const PINNED_SHOWN = 2;

export interface TimelineProps {
  /** Newest first. */
  entries: readonly Entry[];
  now: number;
  copiedId: string | null;
  highlightedId: string | null;
  keepsFilesInside: boolean;
  actions: EntryActions;
  /** What to do when nothing was shared yet. */
  emptyAction: ReactNode;
}

export function Timeline({
  entries,
  now,
  copiedId,
  highlightedId,
  keepsFilesInside,
  actions,
  emptyAction,
}: TimelineProps) {
  const text = useText();
  // Undefined until it was open once. Null after that, so that the button takes the focus back.
  const [filter, setFilter] = useState<EntryFilter | null | undefined>();
  const [allPinned, setAllPinned] = useState(false);
  // Typing stays quick while a long list is filtered.
  const applied = useDeferredValue(filter ?? NO_FILTER);
  const found = useMemo(() => filterEntries(entries, applied), [entries, applied]);
  const isFolded = !allPinned && !isFiltering(applied);
  const rows = useMemo(
    () => rowsOf(found, now, isFolded ? PINNED_SHOWN : undefined),
    [found, now, isFolded],
  );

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
  const draw = (row: TimelineRow) => {
    switch (row.type) {
      case "heading":
        return <Heading {...{ row, now }} />;
      case "more-pinned":
        return (
          <Button variant="ghost" size="sm" onClick={() => setAllPinned(true)}>
            {text("timeline.allPinned", { count: row.count })}
          </Button>
        );
      case "entry": {
        const { entry, withDay } = row;
        return (
          <EntryRow
            {...{ entry, now, withDay, actions, keepsFilesInside }}
            copied={entry.id === copiedId}
            highlighted={entry.id === highlightedId}
          />
        );
      }
    }
  };
  return (
    <section aria-label={text("timeline.label")} className="flex flex-col gap-3">
      {filter ? (
        <SearchBar {...{ filter }} found={found.length} onChange={setFilter} />
      ) : (
        <Button
          variant="ghost"
          size="sm"
          icon={<Search />}
          className="self-end"
          autoFocus={filter === null}
          onClick={() => setFilter(NO_FILTER)}
        >
          {text("timeline.search")}
        </Button>
      )}
      <p role="status" className="sr-only">
        {copiedId !== null && text("item.copied")}
      </p>
      {found.length === 0 ? (
        <EmptyState
          image={<SearchX />}
          title={text("timeline.noMatchTitle")}
          description={text("timeline.noMatchBody")}
          action={<Button onClick={() => setFilter(NO_FILTER)}>{text("timeline.clear")}</Button>}
        />
      ) : (
        <VirtualRows rows={rows} target={highlightedId}>
          {draw}
        </VirtualRows>
      )}
    </section>
  );
}

interface SearchBarProps {
  filter: EntryFilter;
  found: number;
  /** Null closes the search. */
  onChange: (filter: EntryFilter | null) => void;
}

function SearchBar({ filter, found, onChange }: SearchBarProps) {
  const text = useText();
  return (
    <search
      className="flex flex-col gap-3"
      onKeyDown={(event) => event.key === "Escape" && onChange(null)}
    >
      <Input
        type="search"
        hideLabel
        autoFocus
        label={text("timeline.search")}
        placeholder={text("timeline.searchPlaceholder")}
        icon={<Search />}
        value={filter.query}
        onChange={(event) => onChange({ ...filter, query: event.target.value })}
        trailing={
          <IconButton size="sm" label={text("timeline.closeSearch")} onClick={() => onChange(null)}>
            <X />
          </IconButton>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        {kinds.map((kind) => {
          const { filterLabel } = kindViews[kind];
          return (
            filterLabel && (
              <Chip
                key={kind}
                selected={filter.kind === kind}
                onSelectedChange={(on) => onChange({ ...filter, kind: on ? kind : null })}
              >
                {text(filterLabel)}
              </Chip>
            )
          );
        })}
        <p role="status" className="ml-auto text-label text-muted">
          {isFiltering(filter) && text("timeline.count", { count: found })}
        </p>
      </div>
    </search>
  );
}

function Heading({ row, now }: { row: Extract<TimelineRow, { type: "heading" }>; now: number }) {
  const text = useText();
  const locale = useLocale();
  const { day, at } = row;
  const title =
    day === "pinned"
      ? text("timeline.pinned")
      : day === 0
        ? text("timeline.today")
        : day === 1
          ? text("timeline.yesterday")
          : formatDay(at, now, locale);
  return <h2 className="px-3.5 py-1.5 font-semibold text-label text-muted">{title}</h2>;
}
