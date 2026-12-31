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
  FolderOpen,
  Pin,
  PinOff,
  Share,
  Trash,
  X,
} from "lucide-react";
import { memo, type ReactNode } from "react";
import { useLocale, useText } from "../locale.tsx";
import { type Entry, isCopied, isMine, nameOfSender } from "./entry.ts";
import { EntryStatus, type EntryStatusActions, hasStatus } from "./entry-status.tsx";
import { formatSize, formatTime } from "./format.ts";
import { kindViews, titleOfEntry } from "./kinds.tsx";

export interface EntryActions extends EntryStatusActions {
  /** Text and links go to the clipboard, images and files open. */
  onUse: (entry: Entry) => void;
  onOpenLink: (entry: Entry) => void;
  onPin: (id: string, isPinned: boolean) => void;
  onDelete: (entry: Entry) => void;
}

export interface EntryRowProps {
  entry: Entry;
  now: number;
  /** Shows the day as well, where nothing above the row says it. */
  withDay: boolean;
  /** Shows that this item was the last one copied. */
  copied: boolean;
  /** Draws attention to an item, for example the one from a notification. */
  highlighted?: boolean;
  /** Received files are not in a folder of the system, so they are saved or shared from here. */
  keepsFilesInside?: boolean;
  actions: EntryActions;
}

/** Memoized, so that a change to one item does not draw the others again. */
export const EntryRow = memo(function EntryRow({
  entry,
  now,
  withDay,
  copied,
  highlighted = false,
  keepsFilesInside = false,
  actions,
}: EntryRowProps) {
  const text = useText();
  const { isAvailable } = entry;
  const title = titleOfEntry(entry, text);
  const { icon, label } = usage(entry, copied, keepsFilesInside);
  const use = () => actions.onUse(entry);
  const menu = menuOf(entry, actions, { icon, label });
  const items = (Item: typeof DropdownMenuItem | typeof ContextMenuItem) =>
    menu.map((item) => (
      <Item
        key={item.label}
        icon={item.icon}
        onSelect={item.run}
        tone={item.isDanger ? "danger" : "default"}
      >
        {text(item.label)}
      </Item>
    ));

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div>
          <ListRow
            {...(isAvailable ? { onPress: use } : {})}
            // The kind icon leaves on phones to give the text more room. A picture stays.
            className={`${entry.picture ? "" : "max-sm:*:first:hidden"} ${highlighted ? "outline-1 outline-accent-text" : ""}`}
            leading={<Leading entry={entry} />}
            title={title}
            description={<Description {...{ entry, now, withDay }} />}
            trailing={
              <>
                {isAvailable && (
                  <IconButton label={`${text(label)}: ${title}`} onClick={use}>
                    {icon}
                  </IconButton>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <IconButton label={`${text("item.more")}: ${title}`}>
                      <Ellipsis />
                    </IconButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>{items(DropdownMenuItem)}</DropdownMenuContent>
                </DropdownMenu>
              </>
            }
          >
            {hasStatus(entry) && <EntryStatus {...{ entry, title, actions }} />}
          </ListRow>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>{items(ContextMenuItem)}</ContextMenuContent>
    </ContextMenu>
  );
});

function Leading({ entry }: { entry: Entry }) {
  if (entry.picture) {
    // Decorative: the name of the file is next to it.
    return (
      <img
        src={entry.picture}
        alt=""
        className="size-10 rounded-button border border-line object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="grid size-10 place-items-center rounded-button bg-raised text-accent-text *:size-5"
    >
      {kindViews[entry.kind].icon}
    </span>
  );
}

function Description({ entry, now, withDay }: Pick<EntryRowProps, "entry" | "now" | "withDay">) {
  const text = useText();
  const locale = useLocale();
  const { sender, at, size, delivery } = entry;
  const parts = [
    kindViews[entry.kind].detailOf?.(entry),
    nameOfSender(text, sender),
    formatTime(at, now, locale, withDay) ?? text("timeline.now"),
    size === null ? null : formatSize(size, locale),
    delivery.state === "sent" && !hasStatus(entry)
      ? text(delivery.isEverywhere ? "item.arrived" : "item.sent")
      : null,
  ];
  return parts.filter(Boolean).join(" · ");
}

function usage(entry: Entry, copied: boolean, keepsFilesInside: boolean) {
  if (!isCopied(entry)) {
    return keepsFilesInside
      ? ({ icon: <Share />, label: "item.save" } as const)
      : ({ icon: <FolderOpen />, label: "item.open" } as const);
  }
  return copied
    ? ({ icon: <Check />, label: "item.copied" } as const)
    : ({ icon: <Copy />, label: "item.copy" } as const);
}

type MenuLabel =
  `item.${"copy" | "copied" | "open" | "save" | "openLink" | "pin" | "unpin" | "delete" | "cancelSending"}`;

interface MenuEntry {
  icon: ReactNode;
  label: MenuLabel;
  run: () => void;
  isDanger?: boolean;
}

function menuOf(
  entry: Entry,
  actions: EntryActions,
  use: { icon: ReactNode; label: MenuLabel },
): MenuEntry[] {
  const { id, kind, isPinned, isAvailable, delivery } = entry;
  const isLeaving = isMine(entry) && delivery.state === "moving";
  return [
    ...(isAvailable ? [{ ...use, run: () => actions.onUse(entry) }] : []),
    ...(kind === "link"
      ? [
          {
            icon: <ExternalLink />,
            label: "item.openLink" as const,
            run: () => actions.onOpenLink(entry),
          },
        ]
      : []),
    {
      icon: isPinned ? <PinOff /> : <Pin />,
      label: isPinned ? "item.unpin" : "item.pin",
      run: () => actions.onPin(id, !isPinned),
    },
    {
      icon: isLeaving ? <X /> : <Trash />,
      label: isLeaving ? "item.cancelSending" : "item.delete",
      run: () => actions.onDelete(entry),
      isDanger: true,
    },
  ];
}
