import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
  ListRow,
} from "@sharely/ui";
import {
  Check,
  Copy,
  Ellipsis,
  ExternalLink,
  File,
  FolderOpen,
  Image,
  Link,
  Pin,
  PinOff,
  Trash,
  Type,
} from "lucide-react";
import { memo, type ReactNode } from "react";
import { useLocale, useText } from "../locale.tsx";
import { type Entry, isAvailable, isDelivered } from "./entry.ts";
import { type EntryActions, EntryStatus } from "./entry-status.tsx";
import { formatSize, formatTime } from "./format.ts";

const icons = { text: <Type />, link: <Link />, image: <Image />, file: <File /> };

export interface EntryRowActions extends EntryActions {
  /** Text and links go to the clipboard, images and files open. */
  onUse: (id: string) => void;
  onOpenLink: (id: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  onDelete: (id: string) => void;
}

export interface EntryRowProps {
  entry: Entry;
  now: number;
  /** Shows that this item was the last one copied. */
  copied: boolean;
  /** Draws attention to an item, for example the one from a notification. */
  highlighted?: boolean;
  actions: EntryRowActions;
}

/** Memoized because a timeline can hold hundreds of these. */
export const EntryRow = memo(function EntryRow({
  entry,
  now,
  copied,
  highlighted = false,
  actions,
}: EntryRowProps) {
  const text = useText();
  const locale = useLocale();
  const { id, kind, body, pinned } = entry;
  const copies = kind === "text" || kind === "link";
  const available = isAvailable(entry);
  const use = () => actions.onUse(id);
  const useLabel = text(copies ? (copied ? "item.copied" : "item.copy") : "item.open");
  const useIcon = copies ? copied ? <Check /> : <Copy /> : <FolderOpen />;
  const details = [
    entry.mine ? text("timeline.me") : entry.from,
    formatTime(entry.at, now, locale, pinned) ?? text("timeline.now"),
    ...(entry.size === undefined ? [] : [formatSize(entry.size, locale)]),
    ...(isDelivered(entry) ? [text("item.arrived")] : []),
  ].join(" · ");

  const menu: { icon: ReactNode; label: string; run: () => void; danger?: boolean }[] = [
    ...(available ? [{ icon: useIcon, label: useLabel, run: use }] : []),
    ...(kind === "link"
      ? [
          {
            icon: <ExternalLink />,
            label: text("item.openLink"),
            run: () => actions.onOpenLink(id),
          },
        ]
      : []),
    {
      icon: pinned ? <PinOff /> : <Pin />,
      label: text(pinned ? "item.unpin" : "item.pin"),
      run: () => actions.onPin(id, !pinned),
    },
    {
      icon: <Trash />,
      label: text("item.delete"),
      run: () => actions.onDelete(id),
      danger: true,
    },
  ];
  const items = (Item: typeof DropdownMenuItem | typeof ContextMenuItem) =>
    menu.map(({ icon, label, run, danger }) => (
      <Item key={label} icon={icon} onSelect={run} tone={danger ? "danger" : "default"}>
        {label}
      </Item>
    ));

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div>
          <ListRow
            {...(available ? { onPress: use } : {})}
            // The kind icon leaves on phones to give the text more room.
            className={`max-sm:*:first:hidden ${highlighted ? "outline-1 outline-accent-text" : ""}`}
            leading={
              <span
                aria-hidden="true"
                className="grid size-10 place-items-center rounded-button bg-raised text-accent-text *:size-5"
              >
                {icons[kind]}
              </span>
            }
            title={body}
            description={details}
            trailing={
              <>
                {available && (
                  <IconButton label={`${useLabel}: ${body}`} onClick={use}>
                    {useIcon}
                  </IconButton>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <IconButton label={`${text("item.more")}: ${body}`}>
                      <Ellipsis />
                    </IconButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>{items(DropdownMenuItem)}</DropdownMenuContent>
                </DropdownMenu>
              </>
            }
          >
            {entry.delivery.state !== "received" && !isDelivered(entry) && (
              <EntryStatus {...{ entry, actions }} />
            )}
          </ListRow>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>{items(ContextMenuItem)}</ContextMenuContent>
    </ContextMenu>
  );
});
