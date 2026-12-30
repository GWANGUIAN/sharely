import type { Translate } from "@sharely/i18n";
import { File, Image, Link, PackageOpen, Type } from "lucide-react";
import type { ReactNode } from "react";
import type { Entry, EntryKind } from "./entry.ts";

type Named = Pick<Entry, "kind" | "body" | "title">;

/** How one kind of item looks. A new kind only needs a new line in `kindViews`. */
export interface KindView {
  icon: ReactNode;
  /** Null when nobody would look for this kind. */
  filterLabel: `timeline.${"text" | "link" | "image" | "file"}` | null;
  titleOf: (entry: Named, text: Translate) => string;
  /** A second line below the title. */
  detailOf?: (entry: Named) => string | null;
}

/** Two lines are shown, so more would only slow the list down. */
const TITLE_LENGTH = 300;
const oneLine = (body: string) => body.slice(0, TITLE_LENGTH).replace(/\s+/g, " ").trim();

function hostOf(address: string): string {
  return URL.canParse(address) ? new URL(address).host : address;
}

export const kindViews: Record<EntryKind, KindView> = {
  text: {
    icon: <Type />,
    filterLabel: "timeline.text",
    // A text of only spaces still needs something to press.
    titleOf: ({ body }) => oneLine(body) || "␣",
  },
  link: {
    icon: <Link />,
    filterLabel: "timeline.link",
    titleOf: ({ body, title }) => oneLine(title ?? "") || oneLine(body),
    detailOf: ({ body, title }) => (title ? hostOf(body) : null),
  },
  image: {
    icon: <Image />,
    filterLabel: "timeline.image",
    titleOf: ({ body }) => oneLine(body),
  },
  file: {
    icon: <File />,
    filterLabel: "timeline.file",
    titleOf: ({ body }) => oneLine(body),
  },
  unknown: {
    icon: <PackageOpen />,
    filterLabel: null,
    titleOf: (_, text) => text("item.unknown"),
  },
};

export const titleOfEntry = (entry: Named, text: Translate) =>
  kindViews[entry.kind].titleOf(entry, text);
