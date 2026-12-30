import type { VerifiedRoster } from "@sharely/crypto";
import type { DatabaseWrite } from "@sharely/platform";
import type { Bytes } from "@sharely/protocol";
import type { Epoch } from "./epochs.ts";
import { type ClientSettings, type ItemRecord, KEYS, type OutboxRecord, write } from "./records.ts";

/** What the client knows. Only a transaction changes it, after the database has. */
export interface Memory {
  deviceId: string;
  roster: VerifiedRoster;
  epochs: Map<number, Epoch>;
  items: Map<string, ItemRecord>;
  /** In the order of sending. */
  outbox: Map<number, OutboxRecord>;
  acks: Set<string>;
  /** Items that are not in the list any more, and until when they could come again. */
  seen: Map<string, number>;
  /** The last event of the relay that is saved here. */
  cursor: number;
  settings: ClientSettings;
  unfinishedRecovery: readonly string[];
  lastPosition: number;
  lastEntry: number;
}

/** Collects changes that are saved together or not at all. Reads see what was changed before. */
export class Transaction {
  readonly writes: DatabaseWrite[] = [];
  changesItems = false;
  changesRoster = false;
  readonly #memory: Memory;
  readonly #effects: (() => void)[] = [];
  readonly #items = new Map<string, ItemRecord | null>();
  readonly #seen = new Set<string>();

  constructor(memory: Memory) {
    this.#memory = memory;
  }

  apply() {
    for (const effect of this.#effects) effect();
  }

  #put(key: string, value: Bytes, effect: () => void) {
    this.writes.push({ type: "put", key, value });
    this.#effects.push(effect);
  }

  #delete(key: string, effect: () => void) {
    this.writes.push({ type: "delete", key });
    this.#effects.push(effect);
  }

  item(itemId: string): ItemRecord | null {
    const changed = this.#items.get(itemId);
    return changed === undefined ? (this.#memory.items.get(itemId) ?? null) : changed;
  }

  /** Whether this item was here before, even if it is not any more. */
  knows(itemId: string): boolean {
    return this.item(itemId) !== null || this.#seen.has(itemId) || this.#memory.seen.has(itemId);
  }

  addItem(item: Omit<ItemRecord, "position">) {
    this.#memory.lastPosition += 1; // A number that a failed write skips does no harm.
    this.putItem({ ...item, position: this.#memory.lastPosition });
  }

  putItem(item: ItemRecord) {
    this.writes.push({ type: "put", key: KEYS.item(item.itemId), value: write(item) });
    this.showItem(item);
  }

  /** Changes an item without saving, for progress that a restart finds out again. */
  showItem(item: ItemRecord) {
    this.changesItems = true;
    this.#items.set(item.itemId, item);
    this.#effects.push(() => this.#memory.items.set(item.itemId, item));
  }

  /** Takes the item off this device, and remembers it until it cannot come again. */
  removeItem({ itemId, expiresAt, content }: ItemRecord) {
    this.changesItems = true;
    this.#items.set(itemId, null);
    this.#delete(KEYS.item(itemId), () => this.#memory.items.delete(itemId));
    if (content.kind === "text" && "file" in content) {
      for (let index = 0; index < content.file.chunks; index++) {
        this.writes.push({ type: "delete", key: KEYS.text(itemId, index) });
      }
    }
    this.dequeue(itemId);
    this.putSeen(itemId, expiresAt);
  }

  putText(itemId: string, index: number, bytes: Bytes) {
    this.writes.push({ type: "put", key: KEYS.text(itemId, index), value: bytes });
  }

  putSeen(itemId: string, until: number) {
    this.#seen.add(itemId);
    this.#put(KEYS.seen(itemId), write(until), () => this.#memory.seen.set(itemId, until));
  }

  dropSeen(itemId: string) {
    this.#delete(KEYS.seen(itemId), () => this.#memory.seen.delete(itemId));
  }

  putAck(itemId: string) {
    this.#put(KEYS.ack(itemId), write(true), () => this.#memory.acks.add(itemId));
  }

  dropAck(itemId: string) {
    this.#delete(KEYS.ack(itemId), () => this.#memory.acks.delete(itemId));
  }

  enqueue(entry: OutboxRecord) {
    this.#memory.lastEntry += 1;
    const number = this.#memory.lastEntry;
    this.#put(KEYS.outbox(number), write(entry), () => this.#memory.outbox.set(number, entry));
  }

  /** Takes everything about this item out of the queue. */
  dequeue(itemId: string) {
    for (const [number, entry] of this.#memory.outbox) {
      if (entry.itemId !== itemId) continue;
      this.#delete(KEYS.outbox(number), () => this.#memory.outbox.delete(number));
    }
  }

  setCursor(cursor: number) {
    if (cursor === this.#memory.cursor) return;
    this.#put(KEYS.cursor, write(cursor), () => {
      this.#memory.cursor = cursor;
    });
  }

  setRoster(roster: VerifiedRoster) {
    this.changesRoster = true;
    const { deviceId } = this.#memory;
    this.#put(KEYS.space, write({ deviceId, roster: roster.signed }), () => {
      this.#memory.roster = roster;
    });
  }

  putEpoch(epoch: Epoch) {
    const { key, ...record } = epoch;
    this.#put(KEYS.epoch(key.epoch), write(record), () =>
      this.#memory.epochs.set(key.epoch, epoch),
    );
  }

  dropEpoch(number: number) {
    this.#delete(KEYS.epoch(number), () => this.#memory.epochs.delete(number));
  }

  setUnfinishedRecovery(signKeys: readonly string[]) {
    this.changesRoster = true;
    this.#put(KEYS.unfinishedRecovery, write(signKeys), () => {
      this.#memory.unfinishedRecovery = signKeys;
    });
  }

  setSettings(settings: ClientSettings) {
    this.#put(KEYS.settings, write(settings), () => {
      this.#memory.settings = settings;
    });
  }
}
