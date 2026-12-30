import { isExpired } from "@sharely/core";
import { sealItem } from "@sharely/crypto";
import type { Unsubscribe } from "@sharely/platform";
import type { ErrorCode, ProtocolError } from "@sharely/protocol";
import type { Connection } from "./connection.ts";
import type { ClientPorts } from "./ports.ts";
import type { ItemFailure, ItemRecord } from "./records.ts";
import type { Store } from "./store.ts";

/** Entries on their way at the same time. */
const WINDOW = 16;
const ANSWER_MS = 30_000;
/**
 * Slower than the relay allows (300 at once, then 20 each second), so that it never refuses one
 * entry and takes the next. The rest is for confirmations.
 */
const BURST = 200;
const PER_SECOND = 15;

const FAILURE: Partial<Record<ErrorCode, ItemFailure>> = {
  ITEM_EXPIRED: "expired",
  ITEM_TOO_LARGE: "too-large",
};

/**
 * Sends what is in the queue, in its order. An entry leaves the queue only when the relay confirms
 * it, so everything may be sent twice. The relay knows the ID and answers the same.
 */
export class Outbox {
  /** Entries that wait for their answer, with the space key that sealed them. */
  readonly #sent = new Map<number, { epoch: number }>();
  readonly #ports: ClientPorts;
  readonly #store: Store;
  readonly #connection: Connection;
  readonly #uploadAgain: (itemId: string) => void;
  #isPumping = false;
  /** Changes with each connection. */
  #round = 0;
  /** An entry has to go out again. Those behind it must not get ahead. */
  #isDraining = false;
  #budget = { left: BURST, at: 0 };
  #cancelPause: Unsubscribe | null = null;
  #cancelWatch: Unsubscribe = () => undefined;

  constructor(
    ports: ClientPorts,
    store: Store,
    connection: Connection,
    uploadAgain: (itemId: string) => void,
  ) {
    this.#ports = ports;
    this.#store = store;
    this.#connection = connection;
    this.#uploadAgain = uploadAgain;
  }

  /** The connection is gone, and all answers with it. */
  reset() {
    this.#round += 1;
    this.#sent.clear();
    this.#isDraining = false;
    this.#budget = { left: BURST, at: this.#ports.clock.now() };
    this.#cancelPause?.();
    this.#cancelPause = null;
    this.#cancelWatch();
  }

  /** Sends as much as possible. Call it whenever something has changed. */
  async pump(): Promise<void> {
    if (this.#isPumping) return;
    this.#isPumping = true;
    try {
      while (await this.#sendNext());
    } catch (error) {
      this.#ports.onProblem({ kind: "unexpected", error });
      this.#connection.drop();
    }
    this.#isPumping = false;
  }

  async #sendNext(): Promise<boolean> {
    const { state, epoch } = this.#store;
    if (!this.#connection.isReady || this.#cancelPause || !epoch) return false;
    if (this.#isDraining && this.#sent.size > 0) return false;
    this.#isDraining = false;
    // Entries with an old key will come back, and must go out before the next one.
    if ([...this.#sent.values()].some((sent) => sent.epoch !== epoch.key.epoch)) return false;
    const next = [...state.outbox].find(([number]) => !this.#sent.has(number));
    if (!next || this.#sent.size >= WINDOW || !this.#takeTurn()) return false;

    const [number, { type, itemId }] = next;
    const sent = { epoch: epoch.key.epoch };
    if (type === "delete") {
      this.#sent.set(number, sent);
      this.#connection.send({ type: "item.delete", itemId });
      this.#watch();
      return true;
    }
    const item = state.items.get(itemId);
    if (!item) return this.#skip(itemId);
    if (isExpired(item, this.#ports.clock.now())) return this.#fail(itemId, "expired");
    if (item.content.kind === "unknown") return this.#fail(itemId, "refused");

    const round = this.#round;
    const sealed = await sealItem(epoch.key, { ...item, senderId: state.deviceId }, item.content);
    if (!sealed.ok) return this.#fail(itemId, "too-large");
    // While it was sealed, the item, the key or the connection may have changed.
    const isCurrent = round === this.#round && this.#store.epoch?.key === epoch.key;
    if (!isCurrent || !state.outbox.has(number)) return true;
    this.#sent.set(number, sent);
    this.#connection.send({ type: "item.put", item: sealed.value });
    this.#watch();
    return true;
  }

  #takeTurn(): boolean {
    const { clock } = this.#ports;
    const now = clock.now();
    const earned = ((now - this.#budget.at) / 1000) * PER_SECOND;
    this.#budget = { left: Math.min(BURST, this.#budget.left + earned), at: now };
    if (this.#budget.left < 1) {
      this.#pause(((1 - this.#budget.left) / PER_SECOND) * 1000 + 1);
      return false;
    }
    this.#budget.left -= 1;
    return true;
  }

  #pause(ms: number) {
    this.#cancelPause?.();
    this.#cancelPause = this.#ports.clock.schedule(ms, () => {
      this.#cancelPause = null;
      void this.pump();
    });
  }

  /** The relay answers everything. If it does not, this connection is of no use. */
  #watch() {
    this.#cancelWatch();
    this.#cancelWatch = this.#ports.clock.schedule(ANSWER_MS, () => {
      if (this.#sent.size > 0) this.#connection.drop();
    });
  }

  async #skip(itemId: string): Promise<boolean> {
    const saved = await this.#store.commit((transaction) => transaction.dequeue(itemId));
    return this.#check(saved);
  }

  async #fail(itemId: string, reason: ItemFailure): Promise<boolean> {
    const saved = await this.#store.commit((transaction) => {
      transaction.dequeue(itemId);
      const item = transaction.item(itemId);
      if (item) transaction.putItem({ ...item, state: { step: "failed", reason } });
    });
    return this.#check(saved);
  }

  #check(saved: Awaited<ReturnType<Store["commit"]>>): boolean {
    if (saved.ok) return true;
    this.#ports.onProblem({ kind: "storage-failed", error: saved.error });
    this.#connection.drop();
    return false;
  }

  #forget(itemId: string) {
    for (const [number, entry] of this.#store.state.outbox) {
      if (entry.itemId === itemId) this.#sent.delete(number);
    }
  }

  /** The relay has the item. */
  async stored(itemId: string): Promise<void> {
    const entry = [...this.#store.state.outbox].find(
      ([, { type, itemId: id }]) => type === "put" && id === itemId,
    );
    if (!entry) return;
    const saved = await this.#store.commit((transaction) => {
      transaction.dequeue(itemId);
      const item = transaction.item(itemId);
      if (item?.state.step === "queued") {
        transaction.putItem({ ...item, state: { step: "sent", deliveredTo: [] } });
      }
    });
    this.#sent.delete(entry[0]);
    if (this.#check(saved)) await this.pump();
  }

  /** The item is deleted everywhere, whoever asked for it. The caller takes it off this device. */
  deleted(itemId: string) {
    this.#forget(itemId);
  }

  /** Returns whether the error was about an entry of this queue. */
  async refused({ code, ref, retryAfterMs }: ProtocolError): Promise<boolean> {
    const { outbox, items } = this.#store.state;
    const entry = [...outbox].find(
      ([number, { itemId }]) => itemId === ref && this.#sent.has(number),
    );
    if (!entry) return false;
    const [number, { itemId }] = entry;
    const epoch = this.#sent.get(number)?.epoch;
    this.#sent.delete(number);
    if (code === "EPOCH_OUTDATED") {
      this.#isDraining = true;
      // The new key comes before this answer. If it did not, something got lost.
      if (this.#store.epoch?.key.epoch === epoch) this.#connection.drop();
    } else if (code === "RATE_LIMITED" || code === "UNAVAILABLE") {
      this.#isDraining = true;
      this.#pause(retryAfterMs ?? 1_000);
    } else if (code === "BLOB_NOT_FOUND" && items.has(itemId)) {
      this.#check(await this.#store.commit((transaction) => requeueUpload(transaction, itemId)));
      this.#uploadAgain(itemId);
    } else {
      await this.#fail(itemId, FAILURE[code] ?? "refused");
    }
    await this.pump();
    return true;
  }
}

function requeueUpload(transaction: Parameters<Parameters<Store["commit"]>[0]>[0], itemId: string) {
  transaction.dequeue(itemId);
  const item: ItemRecord | null = transaction.item(itemId);
  if (!item) return;
  const state = { step: "uploading", phase: "waiting", transferred: 0 } as const;
  transaction.putItem({ ...item, state });
}
