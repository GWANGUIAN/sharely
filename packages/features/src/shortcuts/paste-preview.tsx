import { KeyCombo, Logo } from "@sharely/ui";
import type { ReactNode } from "react";
import { useLocale, useText } from "../locale.tsx";
import { type Entry, nameOfSender } from "../timeline/entry.ts";
import { formatSize, formatTime } from "../timeline/format.ts";
import { kindViews, titleOfEntry } from "../timeline/kinds.tsx";
import type { PanelEntry } from "./quick-panel.tsx";

export type PreviewEntry = PanelEntry & Pick<Entry, "picture" | "size">;

export interface PastePreviewProps {
  entry: PreviewEntry;
  /** Counted from the newest item. */
  index: number;
  count: number;
  now: number;
}

/**
 * In the middle of the screen while the paste shortcut is held. It always has the same size, so
 * that nothing jumps from one item to the next. The app behind it keeps the focus and all keys.
 */
export function PastePreview({ entry, index, count, now }: PastePreviewProps) {
  const text = useText();
  const locale = useLocale();
  return (
    <section
      aria-label={text("pastePreview.title")}
      className="w-110 max-w-full rounded-dialog border border-line bg-dialog-bg/90 p-4 text-ink shadow-dialog"
    >
      <header className="flex items-center justify-between gap-3 px-1">
        <Logo className="h-6" />
        <p className="text-label tabular-nums">
          {index + 1} / {count}
        </p>
      </header>
      <div
        role="status"
        className="mt-3 h-48 overflow-hidden rounded-button border border-line bg-bg/60 p-4"
      >
        <Content entry={entry} />
      </div>
      <p className="mt-3 truncate px-1 text-label">
        {nameOfSender(text, entry.sender)} ·{" "}
        {formatTime(entry.at, now, locale, true) ?? text("timeline.now")}
      </p>
      <footer className="mt-3 flex items-center gap-4 border-line border-t px-1 pt-3 text-label">
        <ArrowHint arrow="←" label={text("pastePreview.older")} isAtEnd={index === count - 1} />
        <ArrowHint arrow="→" label={text("pastePreview.newer")} isAtEnd={index === 0} />
        <p className="ml-auto">{text("pastePreview.release")}</p>
      </footer>
    </section>
  );
}

/** Fades when there is nothing further in its direction. */
const ArrowHint = (props: { arrow: string; label: string; isAtEnd: boolean }) => (
  <p
    data-end={props.isAtEnd || undefined}
    className="flex items-center gap-1.5 data-end:opacity-40"
  >
    <KeyCombo keys={[props.arrow]} />
    {props.label}
  </p>
);

function Content({ entry }: { entry: PreviewEntry }) {
  const text = useText();
  const locale = useLocale();
  if (entry.kind === "text" || entry.kind === "link") {
    // What is pasted is the address of a link and not its title.
    return <p className="line-clamp-6 whitespace-pre-wrap break-words text-body">{entry.body}</p>;
  }
  const name = titleOfEntry(entry, text);
  if (entry.kind === "image" && entry.picture) {
    return (
      <div className="flex h-full flex-col gap-2">
        <img src={entry.picture} alt="" className="min-h-0 flex-1 object-contain" />
        <Name>{name}</Name>
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3">
      <span aria-hidden="true" className="text-accent-text *:size-10">
        {kindViews[entry.kind].icon}
      </span>
      <Name>{name}</Name>
      {entry.size !== null && <p className="text-label">{formatSize(entry.size, locale)}</p>}
    </div>
  );
}

const Name = ({ children }: { children: ReactNode }) => (
  <p className="line-clamp-2 break-all text-center text-body">{children}</p>
);
