import { err, ok, type Result } from "@sharely/core";
import { type DeviceKeys, openSpaceKey, verifyOwnSignature } from "@sharely/crypto";
import type { DatabasePort, StorageError } from "@sharely/platform";
import type { Bytes } from "@sharely/protocol";
import type * as z from "zod/mini";
import type { Epoch } from "./epochs.ts";
import { type Item, viewItem } from "./item-view.ts";
import { createComputed, type Observable } from "./observable.ts";
import type { Problem } from "./ports.ts";
import {
  DEFAULT_SETTINGS,
  epochRecord,
  type ItemRecord,
  KEYS,
  numberRecord,
  outboxRecord,
  read,
  readItem,
  settingsRecord,
  spaceRecord,
  unfinishedRecoveryRecord,
} from "./records.ts";
import { createSerial } from "./serial.ts";
import { type Memory, Transaction } from "./transaction.ts";

export type OpenStoreError = StorageError | "no-space" | "damaged";

/** Everything the client keeps, in memory for reading and in the database for the next start. */
export class Store {
  readonly state: Readonly<Memory>;
  readonly items: Observable<readonly Item[]>;
  readonly rosterChanges: Observable<Memory["roster"]>;
  readonly #memory: Memory;
  readonly #database: DatabasePort;
  readonly #oneByOne = createSerial();
  readonly #notify: { items: () => void; roster: () => void };

  private constructor(database: DatabasePort, memory: Memory) {
    this.#database = database;
    this.#memory = memory;
    this.state = memory;
    const views = new WeakMap<ItemRecord, Item>();
    const viewOf = (record: ItemRecord) => {
      const view = views.get(record) ?? viewItem(record);
      views.set(record, view);
      return view;
    };
    const newestFirst = (a: ItemRecord, b: ItemRecord) => b.position - a.position;
    const items = createComputed(() => [...memory.items.values()].sort(newestFirst).map(viewOf));
    const roster = createComputed(() => memory.roster);
    this.items = items;
    this.rosterChanges = roster;
    this.#notify = { items: items.invalidate, roster: roster.invalidate };
  }

  static async open(
    database: DatabasePort,
    keys: DeviceKeys,
    onProblem: (problem: Problem) => void,
  ): Promise<Result<Store, OpenStoreError>> {
    const memory = await load(database, keys, onProblem);
    return memory.ok ? ok(new Store(database, memory.value)) : memory;
  }

  /** The space key for new items. Null when the device that made it gave this one no copy. */
  get epoch(): Epoch | null {
    return this.state.epochs.get(this.state.roster.roster.epoch) ?? null;
  }

  /**
   * Saves all changes together, then shows them. Transactions run one after another, so each one
   * sees the result of those before it.
   */
  commit(change: (transaction: Transaction) => void): Promise<Result<void, StorageError>> {
    return this.#oneByOne(async () => {
      const transaction = new Transaction(this.#memory);
      change(transaction);
      if (transaction.writes.length > 0) {
        const written = await this.#database.write(transaction.writes);
        if (!written.ok) return written;
      }
      transaction.apply();
      if (transaction.changesRoster) this.#notify.roster();
      if (transaction.changesItems) this.#notify.items();
      return ok(undefined);
    });
  }

  /** Changes an item if it is still there. `change` returns null to leave it as it is. */
  update(itemId: string, change: (item: ItemRecord) => ItemRecord | null) {
    return this.commit((transaction) => {
      const item = transaction.item(itemId);
      const changed = item && change(item);
      if (changed) transaction.putItem(changed);
    });
  }

  /**
   * Reads again what another part of the app has changed. Waits for the changes that were under way,
   * and makes the later ones wait.
   */
  reload(
    keys: DeviceKeys,
    onProblem: (problem: Problem) => void,
  ): Promise<Result<void, OpenStoreError>> {
    return this.#oneByOne(async () => {
      const loaded = await load(this.#database, keys, onProblem);
      if (!loaded.ok) return loaded;
      Object.assign(this.#memory, loaded.value);
      this.#notify.roster();
      this.#notify.items();
      return ok(undefined);
    });
  }

  readText(itemId: string, index: number): Promise<Result<Bytes | null, StorageError>> {
    return this.#database.get(KEYS.text(itemId, index));
  }
}

async function load(
  database: DatabasePort,
  keys: DeviceKeys,
  onProblem: (problem: Problem) => void,
): Promise<Result<Memory, OpenStoreError>> {
  const listed = await database.list("");
  if (!listed.ok) return listed;
  const entries = new Map(listed.value);
  const one = <Value>(key: string, schema: z.ZodMiniType<Value>): Value | null => {
    const bytes = entries.get(key);
    if (!bytes) return null;
    const value = read(schema, bytes);
    if (value.ok) return value.value;
    onProblem({ kind: "entry-damaged", key });
    return null;
  };
  const all = function* <Value>(prefix: string, readOne: (bytes: Bytes) => Result<Value, unknown>) {
    for (const [key, bytes] of listed.value) {
      if (!key.startsWith(prefix)) continue;
      const value = readOne(bytes);
      if (value.ok) yield [key.slice(prefix.length), value.value] as const;
      else onProblem({ kind: "entry-damaged", key });
    }
  };

  if (!entries.has(KEYS.space) || entries.has(KEYS.pending)) return err("no-space");
  const space = one(KEYS.space, spaceRecord);
  const roster = space && (await verifyOwnSignature(space.roster));
  if (!roster?.ok) return err("damaged");

  const epochs = new Map<number, Epoch>();
  for (const [, record] of all("epoch/", (bytes) => read(epochRecord, bytes))) {
    const { envelope, keyCheck } = record;
    const { spaceId } = roster.value.roster;
    const key = await openSpaceKey(spaceId, envelope, keys.agree, keyCheck);
    if (key.ok) epochs.set(envelope.epoch, { ...record, key: key.value });
    else onProblem({ kind: "space-key-missing", epoch: envelope.epoch });
  }

  const items = new Map([...all("item/", readItem)].map(([id, item]) => [id, asWaiting(item)]));
  const outbox = new Map(
    [...all("outbox/", (bytes) => read(outboxRecord, bytes))].map(([key, entry]) => [
      Number(key),
      entry,
    ]),
  );
  return ok({
    deviceId: space?.deviceId ?? "",
    roster: roster.value,
    epochs,
    items,
    outbox,
    acks: new Set(
      [...entries.keys()].filter((key) => key.startsWith("ack/")).map((k) => k.slice(4)),
    ),
    seen: new Map(all("seen/", (bytes) => read(numberRecord, bytes))),
    cursor: one(KEYS.cursor, numberRecord) ?? 0,
    settings: one(KEYS.settings, settingsRecord) ?? DEFAULT_SETTINGS,
    unfinishedRecovery: one(KEYS.unfinishedRecovery, unfinishedRecoveryRecord) ?? [],
    lastPosition: Math.max(0, ...[...items.values()].map(({ position }) => position)),
    lastEntry: Math.max(0, ...outbox.keys()),
  });
}

/** Nothing runs right after a start, whatever was going on when the app ended. */
function asWaiting(item: ItemRecord): ItemRecord {
  const { state } = item;
  if (!("phase" in state) || state.phase !== "running") return item;
  return { ...item, state: { ...state, phase: "waiting" } };
}
