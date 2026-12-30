import { isTarget, type Roster } from "@sharely/core";
import type { EncryptedItem, ServerMessage, SyncEvent } from "@sharely/protocol";
import { type FakeSpace, fail, type Outcome, type StoredItem } from "./fake-space.ts";

const BATCH_EVENTS = 100;
const CLOCK_SKEW_MS = 60 * 60 * 1000;

interface Row {
  seq: number;
  itemId: string;
  kind: "item" | "done" | "deleted";
  senderId: string | null;
  item: StoredItem;
  pending: Set<string>;
  purgeAt: number;
}

/** The items of one space of the fake relay. */
export class FakeItems {
  lastSeq = 0;
  readonly #space: FakeSpace;
  readonly #rows = new Map<string, Row>();
  readonly #joinedSeq = new Map<string, number>();
  #isDamaging = false;

  constructor(space: FakeSpace) {
    this.#space = space;
  }

  /** How many items still wait for a device. */
  get waiting() {
    return [...this.#rows.values()].filter(({ kind }) => kind === "item").length;
  }

  /** IDs in the order in which the relay took them. */
  get order() {
    return [...this.#rows.keys()];
  }

  /** Sends an item again to everyone it was for, as a broken or hostile relay might. */
  repeat(itemId: string) {
    const row = this.#rows.get(itemId);
    if (!row) throw new Error("there is no such item");
    const { item, senderId } = row;
    this.lastSeq += 1;
    const others = this.#space.online.filter((deviceId) => deviceId !== senderId);
    this.#space.broadcast({ type: "item.new", seq: this.lastSeq, item }, others);
  }

  /** Changes the ciphertext of the next item. */
  damageNext() {
    this.#isDamaging = true;
  }

  addDevices({ devices }: Roster) {
    for (const { deviceId } of devices) {
      if (!this.#joinedSeq.has(deviceId)) this.#joinedSeq.set(deviceId, this.lastSeq);
    }
  }

  put(deviceId: string, item: EncryptedItem): Outcome<ServerMessage> {
    const { itemId, blobId } = item;
    const { limits, now } = this.#space.options;
    const known = this.#rows.get(itemId);
    if (item.senderId !== deviceId || (known && known.senderId !== deviceId)) {
      return fail("INVALID_MESSAGE", itemId);
    }
    if (known) {
      const type = known.kind === "deleted" ? "item.deleted" : "item.stored";
      return { ok: true, value: { type, seq: known.seq, itemId } };
    }
    if (item.epoch !== this.#space.current.epoch) return fail("EPOCH_OUTDATED", itemId);
    if (item.expiresAt <= now()) return fail("ITEM_EXPIRED", itemId);
    const lifetime = blobId === null ? limits.textMs : limits.fileMs;
    if (item.createdAt > now() + CLOCK_SKEW_MS || item.expiresAt > item.createdAt + lifetime) {
      return fail("INVALID_MESSAGE", itemId);
    }
    if (blobId !== null) {
      const blob = this.#space.uploading(deviceId, blobId);
      if (!blob || !this.#space.isComplete(blob)) return fail("BLOB_NOT_FOUND", itemId);
    }
    const damaged = { ...item, ciphertext: "A".repeat(item.ciphertext.length) };
    const seq = this.store(this.#isDamaging ? damaged : item, deviceId);
    this.#isDamaging = false;
    return { ok: true, value: { type: "item.stored", seq, itemId } };
  }

  store(item: StoredItem, senderId: string | null): number {
    const { itemId, blobId } = item;
    const blob = blobId === null ? undefined : this.#space.blobs.get(blobId);
    if (blob) blob.itemId = itemId;
    this.lastSeq += 1;
    const seq = this.lastSeq;
    const receivers = this.#space
      .activeDevices()
      .filter((device) => "inboxKey" in item || isTarget(item, device));
    const pending = new Set(receivers);
    const purgeAt = item.expiresAt;
    this.#rows.set(itemId, { seq, itemId, kind: "item", senderId, item, pending, purgeAt });
    const online = receivers.filter((device) => this.#space.online.includes(device));
    this.#space.broadcast({ type: "item.new", seq, item }, online);
    this.finishReceived();
    return seq;
  }

  acknowledge(deviceId: string, itemIds: readonly string[]) {
    for (const itemId of itemIds) {
      const row = this.#rows.get(itemId);
      if (row?.kind !== "item" || !row.pending.delete(deviceId)) continue;
      if (row.senderId !== null) {
        this.#space.send(row.senderId, { type: "item.delivered", itemId, deviceIds: [deviceId] });
      }
    }
    this.finishReceived();
  }

  finishReceived() {
    const active = this.#space.activeDevices();
    for (const row of this.#rows.values()) {
      if (row.kind !== "item" || active.some((device) => row.pending.has(device))) continue;
      row.kind = "done";
      this.#dropBlob(row);
    }
  }

  #dropBlob({ item }: Row) {
    if (item.blobId !== null) this.#space.blobs.delete(item.blobId);
  }

  delete(deviceId: string, itemId: string) {
    const row = this.#rows.get(itemId);
    if (!row || row.kind === "deleted") {
      const seq = row?.seq ?? this.lastSeq;
      return this.#space.send(deviceId, { type: "item.deleted", seq, itemId });
    }
    this.lastSeq += 1;
    row.seq = this.lastSeq;
    row.kind = "deleted";
    this.#dropBlob(row);
    this.#space.broadcast({ type: "item.deleted", seq: row.seq, itemId });
  }

  after(deviceId: string, seq: number): { events: SyncEvent[]; hasMore: boolean } {
    const now = this.#space.options.now();
    const from = Math.max(seq, this.#joinedSeq.get(deviceId) ?? Number.MAX_SAFE_INTEGER);
    const events: SyncEvent[] = [];
    for (const row of [...this.#rows.values()].sort((a, b) => a.seq - b.seq)) {
      if (row.seq <= from || row.purgeAt <= now) continue;
      const { kind, item, itemId } = row;
      const isMine = "inboxKey" in item || isTarget(item, deviceId);
      if (kind === "done" || (kind === "item" && !isMine)) continue;
      if (events.length >= BATCH_EVENTS) return { events, hasMore: true };
      if (kind === "deleted") events.push({ type: "deleted", seq: row.seq, itemId });
      else events.push({ type: "item", seq: row.seq, item });
    }
    return { events, hasMore: false };
  }
}
