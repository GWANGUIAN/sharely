import type { Item, Observable, SharelyClient } from "@sharely/client";
import { type Locale, type Translate, translator } from "@sharely/i18n";
import type { AppNotification } from "@sharely/platform";
import { nameOfSender, type Sender } from "../timeline/entry.ts";
import type { AppPorts } from "./ports.ts";
import type { PreferenceStore } from "./preferences.ts";

export interface ReceivingParts {
  ports: AppPorts;
  client: SharelyClient;
  preferences: PreferenceStore;
  locale: Observable<Locale>;
  /** Whether the person looks at the app right now. */
  isInFront: () => boolean;
  /** This is the newest item that came while the person was away. */
  onMissed: (id: string) => void;
  /** Puts the text of an item on the clipboard. */
  copy: (id: string) => Promise<unknown>;
}

/** Longer texts are cut by the system anyway. */
const BODY_LENGTH = 200;

/**
 * Copies and announces what arrives. After a time without a connection only the newest item counts:
 * nobody wants ten notifications, or an old text on the clipboard.
 */
export function watchArrivals(parts: ReceivingParts): () => void {
  const { client, ports, preferences, isInFront, onMissed, copy } = parts;
  const seen = new Set(client.items.get().map(({ itemId }) => itemId));
  const fresh = new Set<string>();
  let shown: string | null = null;
  /** Until the first connection after a start or a return has brought what was missed. */
  let wasAway = true;

  const announce = async (item: Item) => {
    const isText = item.body.kind === "text" || item.body.kind === "link";
    const { autoCopy } = preferences.get();
    const canCopy = ports.capabilities.backgroundClipboardWrite || isInFront();
    if (isText && autoCopy && canCopy) await copy(item.itemId);
    if (isInFront()) return;
    const before = shown;
    shown = item.itemId;
    if (before) await ports.notifications.dismiss(before);
    // Without permission nothing is shown. The settings say how to change that.
    await ports.notifications.show(describe(item, parts));
  };
  const look = () => {
    const items = client.items.get();
    // Without a connection only another part of the app adds items, and that one told about them.
    const isOld = client.connection.get().step === "stopped";
    for (const { itemId, direction } of items) {
      if (seen.has(itemId)) continue;
      seen.add(itemId);
      if (direction === "received" && !isOld) fresh.add(itemId);
    }
    if (client.connection.get().step !== "ready") return;
    if (fresh.size === 0) {
      wasAway &&= !isInFront();
      return;
    }
    const newest = items.find(({ itemId }) => fresh.has(itemId));
    // A long text is only useful once all of it is here.
    if (newest?.body.kind === "text" && newest.state.step === "downloading") return;
    fresh.clear();
    if (newest) void announce(newest);
    if (newest && wasAway && isInFront()) onMissed(newest.itemId);
    wasAway &&= !isInFront();
  };
  const unsubscribe = [
    client.items.subscribe(look),
    client.connection.subscribe(look),
    ports.client.lifecycle.subscribe((event) => {
      if (event === "paused") wasAway = true;
    }),
  ];
  return () => {
    for (const stop of unsubscribe) stop();
  };
}

function describe(item: Item, parts: ReceivingParts): AppNotification {
  const { client, ports, preferences, locale } = parts;
  const { itemId, body, senderId } = item;
  const text = translator(locale.get());
  const sender = client.devices.get().find(({ deviceId }) => deviceId === senderId);
  const from: Sender = sender
    ? { kind: "device", name: sender.name }
    : { kind: senderId === null ? "shortcut" : "gone" };
  const isText = body.kind === "text" || body.kind === "link";
  const copiesOnOpen = isText && ports.capabilities.backgroundClipboardWrite;
  const content = preferences.get().preview ? contentOf(item) : null;
  return {
    id: itemId,
    title: titleOf(text, item, nameOfSender(text, from)),
    body: content ?? (copiesOnOpen ? text("notice.tapToCopy") : ""),
  };
}

const titleOf = (text: Translate, { body }: Item, device: string) =>
  text(`notice.${body.kind}`, { device });

function contentOf({ body }: Item): string | null {
  switch (body.kind) {
    case "text":
      return body.text.slice(0, BODY_LENGTH);
    case "link":
      return body.title ?? body.url;
    case "unknown":
      return null;
    default:
      return body.name;
  }
}
