import { INLINE_CIPHERTEXT_BYTES, isTarget } from "@sharely/core";
import type { EncryptedItem, ServerMessage } from "@sharely/protocol";
import { CLOCK_SKEW_MS, SPACE_DATABASE_BYTES } from "../config.ts";
import { fail, type Outcome } from "../outcome.ts";
import type { SpaceContext } from "./context.ts";
import type { SpacePush } from "./push.ts";
import { type ItemRow, isComplete, type StoredItem } from "./store.ts";

type SyncBatch = Extract<ServerMessage, { type: "sync.batch" }>;

const BATCH_EVENTS = 100;
const BATCH_BYTES = 1024 * 1024;
const ACK_DELAY_MS = 2_000;

/** Takes, hands out and forgets the items of one space. */
export class SpaceItems {
  readonly #space: SpaceContext;
  readonly #push: Pick<SpacePush, "announce">;
  /** Received, but not stored yet. Losing them only means that an item is kept until it expires. */
  readonly #acks = new Map<string, Set<string>>();
  #flushing = false;

  constructor(space: SpaceContext, push: Pick<SpacePush, "announce">) {
    this.#space = space;
    this.#push = push;
  }

  /** Returns what to tell the sender. */
  put(deviceId: string, item: EncryptedItem): Outcome<ServerMessage> {
    const { store, limits, now } = this.#space;
    const ref = item.itemId;
    if (item.senderId !== deviceId) return fail("INVALID_MESSAGE", { ref });

    const known = store.findItem(item.itemId);
    if (known) {
      if (known.senderId !== deviceId) return fail("INVALID_MESSAGE", { ref });
      const type = known.kind === "deleted" ? "item.deleted" : "item.stored";
      return { ok: true, value: { type, seq: known.seq, itemId: item.itemId } };
    }
    if (item.epoch !== store.current().roster.epoch) return fail("EPOCH_OUTDATED", { ref });

    const lifetime = item.blobId === null ? limits.textMs : limits.fileMs;
    if (item.expiresAt <= now()) return fail("ITEM_EXPIRED", { ref });
    if (item.createdAt > now() + CLOCK_SKEW_MS || item.expiresAt > item.createdAt + lifetime) {
      return fail("INVALID_MESSAGE", { ref });
    }
    if (store.databaseSize > SPACE_DATABASE_BYTES) return fail("QUOTA_EXCEEDED", { ref });

    const purgeAt = Math.min(item.expiresAt, now() + lifetime);
    if (item.blobId !== null) {
      const blob = store.findBlob(item.blobId);
      const isReady = blob?.uploaderId === deviceId && blob.itemId === null && blob.purgeAt > now();
      if (!isReady || !isComplete(blob)) return fail("BLOB_NOT_FOUND", { ref });
    }
    const receivers = store.activeDevices().filter((device) => isTarget(item, device));
    const seq = store.transaction(() => {
      if (item.blobId !== null) store.attachBlob(item.blobId, item.itemId, purgeAt);
      return store.addItem(item, deviceId, receivers, purgeAt);
    });
    this.#deliver(seq, item, receivers, purgeAt);
    this.#push.announce(seq, receivers);
    return { ok: true, value: { type: "item.stored", seq, itemId: item.itemId } };
  }

  /** For content that the relay sealed itself. `owner` most likely is the phone that sent it. */
  putSealed(item: StoredItem, owner: string) {
    const { store } = this.#space;
    const receivers = store.activeDevices();
    const seq = store.transaction(() => {
      if (item.blobId !== null) store.attachBlob(item.blobId, item.itemId, item.expiresAt);
      return store.addItem(item, null, receivers, item.expiresAt);
    });
    this.#deliver(seq, item, receivers, item.expiresAt);
    this.#push.announce(
      seq,
      receivers.filter((deviceId) => deviceId !== owner),
    );
  }

  #deliver(seq: number, item: StoredItem, receivers: string[], purgeAt: number) {
    this.#space.connections.broadcast({ type: "item.new", seq, item }, receivers);
    this.#space.wakeAt(purgeAt);
    if (receivers.length === 0) this.#finish(item.itemId);
  }

  acknowledge(deviceId: string, itemIds: readonly string[]) {
    const { store, connections } = this.#space;
    for (const itemId of itemIds) {
      const row = store.findItem(itemId);
      const known = this.#acks.get(itemId) ?? new Set<string>();
      if (row?.kind !== "item" || !row.pending.includes(deviceId) || known.has(deviceId)) continue;
      this.#acks.set(itemId, known.add(deviceId));
      if (row.senderId !== null) {
        const delivered: ServerMessage = { type: "item.delivered", itemId, deviceIds: [deviceId] };
        connections.broadcast(delivered, [row.senderId]);
      }
      this.#finishIfReceived(row);
    }
    if (this.#acks.size > 0 && !this.#flushing) {
      // Several devices usually confirm within a moment. One write is enough for all of them.
      this.#flushing = true;
      setTimeout(() => this.flush(), ACK_DELAY_MS);
    }
  }

  flush() {
    this.#flushing = false;
    const { store } = this.#space;
    if (!store.hasSchema()) return this.#acks.clear(); // The space was deleted meanwhile.
    for (const [itemId, devices] of this.#acks) {
      const row = store.findItem(itemId);
      if (row?.kind !== "item") continue;
      store.setPending(
        itemId,
        row.pending.filter((deviceId) => !devices.has(deviceId)),
      );
    }
    this.#acks.clear();
  }

  /** The newest item since `fromSeq` that this device has not confirmed. */
  newestWaiting(deviceId: string, fromSeq: number): { itemId: string; expiresAt: number } | null {
    const { store, now } = this.#space;
    for (const { itemId, pending, expiresAt } of store.waitingItems(fromSeq, now())) {
      const isWaiting = pending.includes(deviceId) && !this.#acks.get(itemId)?.has(deviceId);
      if (isWaiting) return { itemId, expiresAt };
    }
    return null;
  }

  /** After a device is gone, some items may only have waited for that one. */
  finishReceived() {
    for (const row of this.#space.store.pendingItems()) this.#finishIfReceived(row);
  }

  #finishIfReceived({ itemId, pending }: ItemRow) {
    const active = this.#space.store.activeDevices();
    const received = this.#acks.get(itemId);
    const isWaiting = (deviceId: string) => active.includes(deviceId) && !received?.has(deviceId);
    if (!pending.some(isWaiting)) this.#finish(itemId);
  }

  #finish(itemId: string) {
    const { store, wakeAt, now } = this.#space;
    this.#acks.delete(itemId);
    const hadBlob = store.transaction(() => {
      store.finishItem(itemId);
      return store.expireBlobOf(itemId);
    });
    if (hadBlob) wakeAt(now());
  }

  /** Any device may delete any item: they all belong to one person. */
  delete(itemId: string): Outcome<{ message: ServerMessage; isNews: boolean }> {
    const { store, wakeAt, now } = this.#space;
    const row = store.findItem(itemId);
    if (!row || row.kind === "deleted") {
      // It expired, or another device was faster. For this device the result is the same.
      const seq = row?.seq ?? store.lastSeq();
      return { ok: true, value: { message: { type: "item.deleted", seq, itemId }, isNews: false } };
    }
    this.#acks.delete(itemId);
    const { seq, hadBlob } = store.transaction(() => ({
      hadBlob: store.expireBlobOf(itemId),
      seq: store.deleteItem(itemId),
    }));
    if (hadBlob) wakeAt(now());
    return { ok: true, value: { message: { type: "item.deleted", seq, itemId }, isNews: true } };
  }

  sync(deviceId: string, afterSeq: number, afterRevision: number): SyncBatch {
    const { store, now } = this.#space;
    const events: SyncBatch["events"] = [];
    let hasMore = false;
    let bytes = 0;
    const from = Math.max(afterSeq, store.joinedSeq(deviceId));
    for (const { seq, itemId, kind, item } of store.itemsAfter(from, now())) {
      if (kind === "item" && item && isFor(item, deviceId)) {
        if (events.length >= BATCH_EVENTS || bytes > BATCH_BYTES) {
          hasMore = true;
          break;
        }
        events.push({ type: "item", seq, item });
        bytes += "ciphertext" in item ? item.ciphertext.length : INLINE_CIPHERTEXT_BYTES;
      } else if (kind === "deleted") {
        if (events.length >= BATCH_EVENTS) {
          hasMore = true;
          break;
        }
        events.push({ type: "deleted", seq, itemId });
      }
    }
    return {
      type: "sync.batch",
      rosters: store.rostersAfter(afterRevision),
      envelopes: store.envelopesFor(deviceId, store.epochOf(afterRevision)),
      events,
      hasMore,
    };
  }
}

const isFor = (item: StoredItem, deviceId: string) =>
  "inboxKey" in item || isTarget(item, deviceId);
