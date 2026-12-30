import { DEFAULT_LIMITS } from "@sharely/core";
import type { Unsubscribe } from "@sharely/platform";
import type { ServerMessage, SyncEvent } from "@sharely/protocol";
import type { Connection } from "./connection.ts";
import type { Devices } from "./devices.ts";
import { type OpenedItem, openWith } from "./epochs.ts";
import type { Outbox } from "./outbox.ts";
import type { ClientPorts } from "./ports.ts";
import type { ItemRecord } from "./records.ts";
import { applyRosters } from "./roster-sync.ts";
import type { Store } from "./store.ts";
import type { Transaction } from "./transaction.ts";
import type { Downloads } from "./transfer/downloads.ts";

type Message<Type extends ServerMessage["type"]> = Extract<ServerMessage, { type: Type }>;
type ItemEvent = Extract<SyncEvent, { type: "item" }>;

const ACKS_PER_MESSAGE = 500;
/** Confirmations are collected for this long, because each message counts for the relay. */
const ACK_MS = 200;

export interface SyncParts {
  ports: ClientPorts;
  store: Store;
  connection: Connection;
  outbox: Outbox;
  downloads: Downloads;
  devices: Devices;
  /** An item is gone from this device: ends its transfer and deletes unfinished files. */
  onRemoved: (item: ItemRecord) => void;
}

/** Brings this device up to date and keeps it there. */
export class Sync {
  readonly #parts: SyncParts;
  /** What arrives live while older events are still on the way. */
  #early: ServerMessage[] | null = null;
  #sentAcks = new Set<string>();
  #newAcks = new Set<string>();
  #cancelAcks: Unsubscribe | null = null;

  constructor(parts: SyncParts) {
    this.#parts = parts;
  }

  start() {
    this.#early = [];
    // The relay may have missed them. If it did not, it ignores them.
    this.#sentAcks = new Set(this.#parts.store.state.acks);
    this.#sendAcks([...this.#sentAcks]);
    this.#request();
  }

  reset() {
    this.#early = null;
    this.#newAcks.clear();
    this.#cancelAcks?.();
    this.#cancelAcks = null;
  }

  #request() {
    const { cursor, roster } = this.#parts.store.state;
    const { revision } = roster.roster;
    const request = { type: "sync.request", afterSeq: cursor, afterRevision: revision } as const;
    this.#parts.connection.send(request);
  }

  /** Handles a message. It must be finished before the next one starts. */
  async receive(message: ServerMessage): Promise<void> {
    const { outbox, devices, connection } = this.#parts;
    if (message.type === "sync.batch") return this.#applyBatch(message);
    if (message.type === "error") {
      if (await outbox.refused(message)) return;
      if (devices.refused(message.code)) return;
      // It is not clear what failed. Starting over finds out what is missing.
      this.#parts.ports.onProblem({ kind: "relay-error", code: message.code });
      return connection.drop({ waitMs: message.retryAfterMs });
    }
    if (this.#early) this.#early.push(message);
    else await this.#applyLive(message);
  }

  async #applyLive(message: ServerMessage): Promise<void> {
    const { outbox, devices } = this.#parts;
    switch (message.type) {
      case "item.new":
        await this.#applyEvents([{ type: "item", seq: message.seq, item: message.item }]);
        return;
      case "item.deleted": {
        const { seq, itemId } = message;
        await this.#applyEvents([{ type: "deleted", seq, itemId }]);
        return;
      }
      case "item.stored":
        return outbox.stored(message.itemId);
      case "item.delivered":
        return this.#noteDelivery(message);
      case "roster.changed": {
        const envelopes = message.envelope ? [message.envelope] : [];
        if (await applyRosters(this.#parts, [message.roster], envelopes)) await outbox.pump();
        return;
      }
      case "device.left":
        return devices.setLeft(message.deviceIds);
      case "presence":
        return devices.setOnline(message.online);
      default:
        return;
    }
  }

  async #applyBatch({ rosters, envelopes, events, hasMore }: Message<"sync.batch">): Promise<void> {
    const { connection, store } = this.#parts;
    const before = store.state.cursor;
    if (!(await applyRosters(this.#parts, rosters, envelopes))) return;
    if (!(await this.#applyEvents(events))) return;
    if (hasMore) {
      // An answer that does not get any further would repeat itself for ever.
      if (store.state.cursor === before) return connection.drop();
      connection.extendSync();
      return this.#request();
    }
    const confirmed = [...this.#sentAcks].filter((itemId) => store.state.acks.has(itemId));
    if (confirmed.length > 0) {
      const saved = await store.commit((transaction) => {
        for (const itemId of confirmed) transaction.dropAck(itemId);
      });
      if (!saved.ok) this.#parts.ports.onProblem({ kind: "storage-failed", error: saved.error });
    }
    // One of them can end the connection, which empties the list.
    while (this.#early && this.#early.length > 0) {
      const next = this.#early.shift();
      if (next) await this.#applyLive(next);
    }
    if (!this.#early) return;
    this.#early = null;
    connection.markReady();
  }

  #cannotSave(error: "full" | "unavailable"): false {
    const { ports, connection } = this.#parts;
    ports.onProblem({ kind: "storage-failed", error });
    // Nothing was confirmed, so the relay sends all of it again.
    connection.drop();
    return false;
  }

  /** Saves items and deletions, and how far this device has come, in one step. */
  async #applyEvents(events: readonly SyncEvent[]): Promise<boolean> {
    const { store, ports, downloads, outbox } = this.#parts;
    const now = ports.clock.now();
    const { epochs, items, seen } = store.state;
    const opened = new Map<ItemEvent, OpenedItem>();
    await Promise.all(
      events.map(async (event) => {
        if (event.type !== "item") return;
        const { itemId } = event.item;
        // Opening is the slow part, so it is not done for what is here already.
        if (items.has(itemId) || seen.has(itemId)) return;
        opened.set(event, await openWith(epochs, event.item, now));
      }),
    );

    const removed: ItemRecord[] = [];
    const unreadable: { itemId: string; reason: string }[] = [];
    const saved = await store.commit((transaction) => {
      for (const event of events) {
        if (event.type === "deleted") {
          const item = transaction.item(event.itemId);
          if (item) {
            removed.push(item);
            transaction.removeItem(item);
          } else {
            transaction.dequeue(event.itemId);
            transaction.putSeen(event.itemId, now + DEFAULT_LIMITS.textMs);
          }
          outbox.deleted(event.itemId);
        } else if (event.type === "item") {
          const reason = this.#saveItem(transaction, event, opened.get(event), now);
          if (reason) unreadable.push({ itemId: event.item.itemId, reason });
        }
      }
      const last = Math.max(store.state.cursor, ...events.map(({ seq }) => seq));
      transaction.setCursor(last);
    });
    if (!saved.ok) return this.#cannotSave(saved.error);

    for (const problem of unreadable) ports.onProblem({ kind: "item-unreadable", ...problem });
    for (const item of removed) this.#parts.onRemoved(item);
    for (const event of events) {
      if (event.type !== "item") continue;
      const { itemId } = event.item;
      if (store.state.acks.has(itemId)) this.acknowledge(itemId);
      else downloads.start(itemId);
    }
    if (events.some(({ type }) => type === "deleted")) await outbox.pump();
    return true;
  }

  /** Returns why the item could not be read. */
  #saveItem(
    transaction: Transaction,
    { item }: ItemEvent,
    opened: OpenedItem | undefined,
    now: number,
  ): string | null {
    const { itemId, createdAt, expiresAt, blobId } = item;
    if (transaction.knows(itemId)) {
      // The relay missed the confirmation. There is none yet for a file that is still missing.
      const step = transaction.item(itemId)?.state.step;
      if (step === undefined || step === "received") transaction.putAck(itemId);
      return null;
    }
    if (!opened) return null;
    if (!opened.ok) {
      transaction.putSeen(itemId, expiresAt);
      return opened.error;
    }
    const content = opened.value;
    const state = this.#parts.downloads.firstState(content);
    transaction.addItem({
      itemId,
      direction: "received",
      senderId: "inboxKey" in item ? null : item.senderId,
      targets: "inboxKey" in item ? "all" : item.targets,
      createdAt,
      expiresAt,
      savedAt: now,
      isPinned: false,
      blobId,
      local: null,
      state,
      content,
    });
    if (state.step === "received") transaction.putAck(itemId);
    return null;
  }

  async #noteDelivery({ itemId, deviceIds }: Message<"item.delivered">): Promise<void> {
    await this.#parts.store.update(itemId, (item) => {
      if (item.state.step !== "sent" && item.state.step !== "queued") return null;
      const before = item.state.step === "sent" ? item.state.deliveredTo : [];
      const deliveredTo = [...new Set([...before, ...deviceIds])];
      return { ...item, state: { step: "sent", deliveredTo } };
    });
  }

  /** Tells the relay soon that this item is saved. If that fails, the next sync tells it. */
  acknowledge(itemId: string) {
    this.#newAcks.add(itemId);
    this.#cancelAcks ??= this.#parts.ports.clock.schedule(ACK_MS, () => {
      this.#cancelAcks = null;
      if (this.#parts.connection.state.get().step === "stopped") return;
      this.#sendAcks([...this.#newAcks]);
      this.#newAcks.clear();
    });
  }

  #sendAcks(itemIds: string[]) {
    for (let from = 0; from < itemIds.length; from += ACKS_PER_MESSAGE) {
      const part = itemIds.slice(from, from + ACKS_PER_MESSAGE);
      this.#parts.connection.send({ type: "item.ack", itemIds: part });
    }
  }
}
