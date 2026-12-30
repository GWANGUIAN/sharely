import { createComputed, type Item, type Observable, type SharelyClient } from "@sharely/client";
import type { Entry } from "../timeline/entry.ts";
import { type EntryContext, entryOf, isSameEntry } from "./entries.ts";
import { TransferMeter } from "./transfer-meter.ts";

const isMoving = ({ state }: Item) => "phase" in state && state.phase === "running";

export interface Deliveries {
  /** Newest first, without the ones that are being deleted. */
  entries: Observable<readonly Entry[]>;
  setHidden(id: string, isHidden: boolean): void;
  close(): void;
}

/** Turns the items of the client into rows. A row stays the same object while it looks the same. */
export function trackDeliveries(
  client: SharelyClient,
  { isOnline, now }: { isOnline: Observable<boolean>; now: () => number },
): Deliveries {
  const meter = new TransferMeter(now);
  const absent = new Map<string, ReadonlySet<string>>();
  const hidden = new Set<string>();
  /** Items on their way when this started. Nobody saw which devices were on when older ones left. */
  let steps = new Map(client.items.get().map((item) => [item.itemId, item.state.step]));
  let known = new Map<string, { item: Item; context: EntryContext; entry: Entry }>();
  let context = createContext();

  function createContext(): EntryContext {
    return { devices: client.devices.get(), isOnline: isOnline.get(), absent, meter };
  }

  const look = () => {
    const next = new Map<string, Item["state"]["step"]>();
    for (const item of client.items.get()) {
      const { itemId, state } = item;
      next.set(itemId, state.step);
      if (!isMoving(item)) meter.forget(itemId);
      if (state.step !== "sent" || steps.get(itemId) === "sent") continue;
      const off = client.devices.get().filter((device) => !device.isSelf && !device.isOnline);
      absent.set(itemId, new Set(off.map(({ deviceId }) => deviceId)));
    }
    steps = next;
  };

  const entries = createComputed<readonly Entry[]>(() => {
    const next: typeof known = new Map();
    const list: Entry[] = [];
    for (const item of client.items.get()) {
      const before = known.get(item.itemId);
      let row = before;
      if (!row || row.item !== item || row.context !== context) {
        const entry = entryOf(item, context);
        const isSame = before !== undefined && isSameEntry(before.entry, entry);
        row = { item, context, entry: isSame ? before.entry : entry };
      }
      next.set(item.itemId, row);
      if (!hidden.has(item.itemId)) list.push(row.entry);
    }
    known = next;
    return list;
  });
  const changeContext = () => {
    context = createContext();
    entries.invalidate();
  };
  const unsubscribe = [
    client.items.subscribe(() => {
      look();
      entries.invalidate();
    }),
    client.devices.subscribe(changeContext),
    isOnline.subscribe(changeContext),
  ];
  return {
    entries,
    setHidden(id, isHidden) {
      if (isHidden) hidden.add(id);
      else hidden.delete(id);
      entries.invalidate();
    },
    close() {
      for (const stop of unsubscribe) stop();
    },
  };
}
