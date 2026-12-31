import { Button, Card, IconButton } from "@sharely/ui";
import { Check, Copy, Download, ExternalLink, FolderOpen, Share, X } from "lucide-react";
import type { AppContext } from "../app/context.ts";
import { useValue } from "../hooks.ts";
import { useText } from "../locale.tsx";
import type { Space } from "../state/space.ts";
import { isCopied, nameOfSender } from "../timeline/entry.ts";
import { EntryStatus, hasStatus } from "../timeline/entry-status.tsx";
import { titleOfEntry } from "../timeline/kinds.tsx";
import { useEntryActions } from "./use-entry-actions.ts";

/**
 * What came while the person was away, with one big button. A web app cannot copy by itself, so this
 * is the shortest way from a notification to the clipboard.
 */
export function OfferedItem({ app, space }: { app: AppContext; space: Space }) {
  const text = useText();
  const id = useValue(space.offeredId);
  const copiedId = useValue(space.copiedId);
  const entries = useValue(space.entries);
  const actions = useEntryActions(space);
  const entry = entries.find((other) => other.id === id);
  if (!entry) return null;

  const title = titleOfEntry(entry, text);
  const isDone = copiedId === entry.id;
  const { keepsFilesInside } = app.ports.capabilities;
  const use = () => actions.onUse(entry);
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-label text-muted">
            {text("offered.title", { device: nameOfSender(text, entry.sender) })}
          </h2>
          <p className="mt-1 line-clamp-4 text-body">{title}</p>
        </div>
        <IconButton label={text("common.close")} onClick={space.closeOffer} className="-mt-2 -mr-2">
          <X />
        </IconButton>
      </div>
      {entry.isAvailable && isCopied(entry) && (
        <Button variant="primary" size="lg" icon={isDone ? <Check /> : <Copy />} onClick={use}>
          {text(isDone ? "item.copied" : "item.copy")}
        </Button>
      )}
      {entry.isAvailable && !isCopied(entry) && (
        <Button
          variant="primary"
          size="lg"
          icon={keepsFilesInside ? <Share /> : <FolderOpen />}
          onClick={use}
        >
          {text(keepsFilesInside ? "item.save" : "item.open")}
        </Button>
      )}
      {entry.delivery.state === "offered" && (
        <Button
          variant="primary"
          size="lg"
          icon={<Download />}
          onClick={() => actions.onDownload(entry.id)}
        >
          {text("item.download")}
        </Button>
      )}
      {entry.delivery.state !== "offered" && hasStatus(entry) && (
        <EntryStatus {...{ entry, title, actions }} />
      )}
      {entry.kind === "link" && (
        <Button icon={<ExternalLink />} onClick={() => actions.onOpenLink(entry)}>
          {text("item.openLink")}
        </Button>
      )}
    </Card>
  );
}
