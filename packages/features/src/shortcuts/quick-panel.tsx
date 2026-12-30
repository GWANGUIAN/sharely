import { Input } from "@sharely/ui";
import { Search } from "lucide-react";
import { type KeyboardEvent, type MouseEvent, useId, useRef, useState } from "react";
import { useLocale, useText } from "../locale.tsx";
import { type Entry, nameOfSender } from "../timeline/entry.ts";
import { formatTime } from "../timeline/format.ts";
import { filterEntries } from "../timeline/group-entries.ts";
import { titleOfEntry } from "../timeline/kinds.tsx";

const SHOWN = 6;

/** What the panel shows of an item. */
export type PanelEntry = Pick<Entry, "id" | "kind" | "body" | "title" | "sender" | "at">;

export interface QuickPanelProps {
  /** Items that can be pasted, newest first. */
  entries: readonly PanelEntry[];
  now: number;
  onPick: (id: string) => void;
  onClose: () => void;
}

/**
 * Opens near the pointer to paste something older than the latest item. It starts on the second
 * item, because the latest one has its own shortcut.
 */
export function QuickPanel({ entries, now, onPick, onClose }: QuickPanelProps) {
  const text = useText();
  const locale = useLocale();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(1);
  const found = filterEntries(entries, { query, kind: null }).slice(0, SHOWN);
  const active = Math.min(index, found.length - 1);

  /** A window that opens under a resting pointer also gets an event. That is no choice. */
  const pointer = useRef<string | null>(null);
  const handleMove = ({ screenX, screenY }: MouseEvent, position: number) => {
    const place = `${screenX} ${screenY}`;
    if (pointer.current !== null && pointer.current !== place) setIndex(position);
    pointer.current = place;
  };

  const handleKey = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    const moves: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };
    const move = moves[event.key];
    if (move !== undefined && found.length > 0) {
      event.preventDefault();
      setIndex((active + move + found.length) % found.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const entry = found[active];
      if (entry) onPick(entry.id);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-label={text("panel.title")}
      className="w-88 max-w-full rounded-dialog border border-line bg-dialog-bg p-3 text-ink shadow-dialog"
    >
      <Input
        hideLabel
        autoFocus
        label={text("panel.search")}
        placeholder={text("panel.search")}
        icon={<Search />}
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={found[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setIndex(0);
        }}
        onKeyDown={handleKey}
        onBlur={onClose}
      />
      <div id={listId} role="listbox" aria-label={text("panel.title")} className="mt-1">
        {found.map((entry, position) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the field above handles the keys.
          <div
            key={entry.id}
            id={`${listId}-${position}`}
            role="option"
            tabIndex={-1}
            aria-selected={position === active}
            // Keeps the focus in the field, so the panel stays open until the click.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(entry.id)}
            onMouseMove={(event) => handleMove(event, position)}
            className="cursor-pointer rounded-key px-3 py-2 -outline-offset-1 aria-selected:bg-raised-hover aria-selected:outline-1 aria-selected:outline-focus"
          >
            <p className="truncate text-body">{titleOfEntry(entry, text)}</p>
            <p className="text-caption text-muted">
              {nameOfSender(text, entry.sender)} ·{" "}
              {formatTime(entry.at, now, locale, true) ?? text("timeline.now")}
            </p>
          </div>
        ))}
      </div>
      <p role="status" className="px-3 py-4 text-center text-label text-muted empty:hidden">
        {found.length === 0 && text("panel.none")}
      </p>
      <p className="mt-1 px-3 text-caption text-muted">{text("panel.hint")}</p>
    </div>
  );
}
