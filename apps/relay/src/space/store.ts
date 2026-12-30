import { chunkCount, type Roster } from "@sharely/core";
import {
  type EncryptedItem,
  type InboxItem,
  type KeyEnvelope,
  type PushAddress,
  readRoster,
  type SignedRoster,
} from "@sharely/protocol";
import { encryptedSize } from "../blob-storage.ts";
import type { CachedToken } from "../push/push-sender.ts";
import type { StoredRoster } from "../security/roster-check.ts";

const SCHEMA = `
  CREATE TABLE state (key TEXT PRIMARY KEY, value) WITHOUT ROWID;
  CREATE TABLE rosters (
    revision INTEGER PRIMARY KEY, epoch INTEGER NOT NULL,
    body TEXT NOT NULL, signature TEXT NOT NULL
  );
  CREATE TABLE envelopes (
    recipient_id TEXT, epoch INTEGER, sealed TEXT NOT NULL, PRIMARY KEY (recipient_id, epoch)
  ) WITHOUT ROWID;
  -- has_left: the device disconnected itself, but the others have not removed it yet.
  CREATE TABLE devices (
    device_id TEXT PRIMARY KEY, joined_seq INTEGER NOT NULL, has_left INTEGER NOT NULL DEFAULT 0
  ) WITHOUT ROWID;
  -- One row for each item. Deleting it moves the row to a new seq, so that devices hear about it.
  CREATE TABLE events (
    seq INTEGER PRIMARY KEY, item_id TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,       -- item, done (everyone has it) or deleted
    sender_id TEXT,           -- null for the iPhone shortcut
    payload TEXT,             -- the item, only for kind item
    pending TEXT NOT NULL,    -- devices that still need it, as JSON
    purge_at INTEGER NOT NULL
  );
  CREATE TABLE blobs (
    blob_id TEXT PRIMARY KEY, uploader_id TEXT, size INTEGER NOT NULL,
    received TEXT NOT NULL,   -- indexes of the chunks, as JSON
    item_id TEXT,             -- null while uploading
    purge_at INTEGER NOT NULL
  ) WITHOUT ROWID;
  CREATE TABLE inbox_tokens (
    token_id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) WITHOUT ROWID;
`;

/** Added after the first spaces were made, so it also has to work on a space that exists. */
const PUSH_SCHEMA = `
  CREATE TABLE IF NOT EXISTS push_addresses (
    device_id TEXT PRIMARY KEY, address TEXT NOT NULL,
    sent_at INTEGER NOT NULL DEFAULT 0   -- when the last push went out
  ) WITHOUT ROWID;
  -- At most one waiting push for each device, about the items from first_seq to last_seq.
  CREATE TABLE IF NOT EXISTS push_queue (
    device_id TEXT PRIMARY KEY, first_seq INTEGER NOT NULL, last_seq INTEGER NOT NULL,
    due_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS push_tokens (
    name TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER NOT NULL
  ) WITHOUT ROWID;
`;

export type StoredItem = EncryptedItem | InboxItem;

export interface ItemRow {
  seq: number;
  itemId: string;
  kind: "item" | "done" | "deleted";
  senderId: string | null;
  item: StoredItem | null;
  pending: string[];
}

export interface Blob {
  blobId: string;
  uploaderId: string | null;
  size: number;
  received: number[];
  itemId: string | null;
  purgeAt: number;
}

export interface QueuedPush {
  deviceId: string;
  firstSeq: number;
  lastSeq: number;
  /** How often it was tried before. */
  attempts: number;
}

type Row = Record<string, SqlStorageValue>;

// The columns below are written only by this file, so their types are known.
const itemRow = (row: Row): ItemRow => ({
  seq: row.seq as number,
  itemId: row.item_id as string,
  kind: row.kind as ItemRow["kind"],
  senderId: row.sender_id as string | null,
  item: row.payload === null ? null : (JSON.parse(row.payload as string) as StoredItem),
  pending: JSON.parse(row.pending as string) as string[],
});
const blobRow = (row: Row): Blob => ({
  blobId: row.blob_id as string,
  uploaderId: row.uploader_id as string | null,
  size: row.size as number,
  received: JSON.parse(row.received as string) as number[],
  itemId: row.item_id as string | null,
  purgeAt: row.purge_at as number,
});

/** Everything one space keeps. No rules here: they are in the callers. */
export class SpaceStore {
  readonly #storage: DurableObjectStorage;
  readonly #sql: SqlStorage;
  #current: StoredRoster | undefined;
  #seq: number | undefined;

  constructor(storage: DurableObjectStorage) {
    this.#storage = storage;
    this.#sql = storage.sql;
    if (this.hasSchema()) this.#sql.exec(PUSH_SCHEMA);
  }

  /** False as well while the last device has left and the rest is being deleted. */
  exists(): boolean {
    return this.hasSchema() && this.getState("deleting") === null;
  }

  /** Looks without writing: anyone can ask for a space that does not exist. */
  hasSchema(): boolean {
    const tables = this.#sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'rosters'");
    return tables.toArray().length > 0;
  }

  create(spaceId: string, first: StoredRoster, signed: SignedRoster, envelopes: KeyEnvelope[]) {
    this.transaction(() => {
      this.#sql.exec(SCHEMA);
      this.#sql.exec(PUSH_SCHEMA);
      this.setState("space_id", spaceId);
      this.addRoster(first, signed, envelopes);
    });
  }

  getState(key: string): SqlStorageValue {
    return this.#sql.exec("SELECT value FROM state WHERE key = ?", key).toArray()[0]?.value ?? null;
  }

  setState(key: string, value: string | number) {
    this.#sql.exec("INSERT OR REPLACE INTO state (key, value) VALUES (?, ?)", key, value);
  }

  get databaseSize() {
    return this.#sql.databaseSize;
  }

  // Rosters and devices

  current(): StoredRoster {
    if (!this.#current) {
      const [row] = this.#sql
        .exec("SELECT body, signature FROM rosters ORDER BY revision DESC LIMIT 1")
        .toArray();
      const read = readRoster({ body: String(row?.body), signature: String(row?.signature) });
      if (!read.ok) throw new Error("the stored roster cannot be read");
      this.#current = read.value;
    }
    return this.#current;
  }

  currentSigned(): SignedRoster {
    const [signed] = this.rostersAfter(this.current().roster.revision - 1);
    if (!signed) throw new Error("the current roster is missing");
    return signed;
  }

  rostersAfter(revision: number): SignedRoster[] {
    return this.#sql
      .exec<{ body: string; signature: string }>(
        "SELECT body, signature FROM rosters WHERE revision > ? ORDER BY revision",
        revision,
      )
      .toArray();
  }

  /** Which recovery key a roster named. */
  recoveryKeyOf(revision: number): string | null {
    const [row] = this.#sql
      .exec<{ body: string; signature: string }>(
        "SELECT body, signature FROM rosters WHERE revision = ?",
        revision,
      )
      .toArray();
    const read = row && readRoster(row);
    return read?.ok ? (read.value.roster.recovery?.signKey ?? null) : null;
  }

  epochOf(revision: number): number {
    const [row] = this.#sql
      .exec("SELECT epoch FROM rosters WHERE revision = ?", revision)
      .toArray();
    return (row?.epoch as number | undefined) ?? 0;
  }

  /** Run inside `transaction` when it replaces another roster. Returns the removed devices. */
  addRoster(next: StoredRoster, signed: SignedRoster, envelopes: readonly KeyEnvelope[]): string[] {
    const { revision, epoch, devices } = next.roster;
    this.#sql.exec(
      "INSERT INTO rosters (revision, epoch, body, signature) VALUES (?, ?, ?, ?)",
      revision,
      epoch,
      signed.body,
      signed.signature,
    );
    for (const envelope of envelopes) {
      this.#sql.exec(
        "INSERT OR REPLACE INTO envelopes (recipient_id, epoch, sealed) VALUES (?, ?, ?)",
        envelope.recipientId,
        envelope.epoch,
        envelope.sealed,
      );
    }
    const before = this.#deviceRows().map(({ deviceId }) => deviceId);
    const members = new Set(devices.map(({ deviceId }: Roster["devices"][number]) => deviceId));
    for (const deviceId of members) {
      if (before.includes(deviceId)) continue;
      const sql = "INSERT INTO devices (device_id, joined_seq) VALUES (?, ?)";
      this.#sql.exec(sql, deviceId, this.lastSeq());
    }
    const removed = before.filter((deviceId) => !members.has(deviceId));
    for (const deviceId of removed) {
      this.#sql.exec("DELETE FROM devices WHERE device_id = ?", deviceId);
      this.#sql.exec("DELETE FROM envelopes WHERE recipient_id = ?", deviceId);
      this.removePushAddress(deviceId);
      // That device may know the token.
      this.#sql.exec("DELETE FROM inbox_tokens WHERE created_by = ?", deviceId);
    }
    if (next.roster.inbox === null) this.#sql.exec("DELETE FROM inbox_tokens");
    this.#current = next;
    return removed;
  }

  transaction<Value>(work: () => Value): Value {
    try {
      return this.#storage.transactionSync(work);
    } catch (error) {
      this.#current = undefined; // The rows went back, so the copies in memory must too.
      this.#seq = undefined;
      throw error;
    }
  }

  envelopesFor(recipientId: string, afterEpoch: number): KeyEnvelope[] {
    return this.#sql
      .exec<{ recipientId: string; epoch: number; sealed: string }>(
        `SELECT recipient_id AS recipientId, epoch, sealed FROM envelopes
         WHERE recipient_id = ? AND epoch > ? ORDER BY epoch`,
        recipientId,
        afterEpoch,
      )
      .toArray();
  }

  #deviceRows() {
    return this.#sql
      .exec<{ deviceId: string; joinedSeq: number; hasLeft: number }>(
        "SELECT device_id AS deviceId, joined_seq AS joinedSeq, has_left AS hasLeft FROM devices",
      )
      .toArray();
  }

  /** Devices that may connect. */
  activeDevices(): string[] {
    return this.#deviceRows()
      .filter(({ hasLeft }) => !hasLeft)
      .map(({ deviceId }) => deviceId);
  }

  leftDevices(): string[] {
    return this.#deviceRows()
      .filter(({ hasLeft }) => hasLeft)
      .map(({ deviceId }) => deviceId);
  }

  joinedSeq(deviceId: string): number {
    const row = this.#deviceRows().find((device) => device.deviceId === deviceId);
    return row?.joinedSeq ?? Number.MAX_SAFE_INTEGER;
  }

  markLeft(deviceId: string) {
    this.#sql.exec("UPDATE devices SET has_left = 1 WHERE device_id = ?", deviceId);
    this.removePushAddress(deviceId);
    this.#sql.exec("DELETE FROM inbox_tokens WHERE created_by = ?", deviceId);
  }

  // Items

  lastSeq(): number {
    if (this.#seq === undefined) {
      const [row] = this.#sql.exec("SELECT MAX(seq) AS seq FROM events").toArray();
      const highest = (row?.seq as number | null | undefined) ?? 0;
      this.#seq = Math.max(highest, Number(this.getState("purged_seq") ?? 0));
    }
    return this.#seq;
  }

  #nextSeq(): number {
    this.#seq = this.lastSeq() + 1;
    return this.#seq;
  }

  findItem(itemId: string): ItemRow | null {
    const [row] = this.#sql.exec("SELECT * FROM events WHERE item_id = ?", itemId).toArray();
    return row ? itemRow(row) : null;
  }

  /** From the oldest. Stop reading as soon as there is enough. */
  *itemsAfter(seq: number, now: number): Generator<ItemRow> {
    const sql = "SELECT * FROM events WHERE seq > ? AND purge_at > ? ORDER BY seq";
    for (const row of this.#sql.exec(sql, seq, now)) yield itemRow(row);
  }

  pendingItems(): ItemRow[] {
    const sql = "SELECT * FROM events WHERE kind = 'item'";
    return this.#sql.exec(sql).toArray().map(itemRow);
  }

  addItem(item: StoredItem, senderId: string | null, pending: string[], purgeAt: number): number {
    const seq = this.#nextSeq();
    this.#sql.exec(
      `INSERT INTO events (seq, item_id, kind, sender_id, payload, pending, purge_at)
       VALUES (?, ?, 'item', ?, ?, ?, ?)`,
      seq,
      item.itemId,
      senderId,
      JSON.stringify(item),
      JSON.stringify(pending),
      purgeAt,
    );
    return seq;
  }

  /** From the newest. `pending` does not know yet what was confirmed a moment ago. */
  *waitingItems(fromSeq: number, now: number) {
    const sql = `SELECT item_id, pending, purge_at FROM events
      WHERE kind = 'item' AND seq >= ? AND purge_at > ? ORDER BY seq DESC`;
    for (const row of this.#sql.exec(sql, fromSeq, now)) {
      const pending = JSON.parse(row.pending as string) as string[];
      yield { itemId: row.item_id as string, pending, expiresAt: row.purge_at as number };
    }
  }

  setPending(itemId: string, pending: readonly string[]) {
    const sql = "UPDATE events SET pending = ? WHERE item_id = ?";
    this.#sql.exec(sql, JSON.stringify(pending), itemId);
  }

  finishItem(itemId: string) {
    this.#sql.exec(
      "UPDATE events SET kind = 'done', payload = NULL, pending = '[]' WHERE item_id = ?",
      itemId,
    );
  }

  deleteItem(itemId: string): number {
    const seq = this.#nextSeq();
    this.#sql.exec(
      `UPDATE events SET seq = ?, kind = 'deleted', payload = NULL, pending = '[]'
       WHERE item_id = ?`,
      seq,
      itemId,
    );
    return seq;
  }

  purgeItems(now: number) {
    // Numbers must never be used twice, also after the newest row is gone.
    if (this.lastSeq() > Number(this.getState("purged_seq") ?? 0)) {
      this.setState("purged_seq", this.lastSeq());
    }
    this.#sql.exec("DELETE FROM events WHERE purge_at <= ?", now);
  }

  // Files

  findBlob(blobId: string): Blob | null {
    const [row] = this.#sql.exec("SELECT * FROM blobs WHERE blob_id = ?", blobId).toArray();
    return row ? blobRow(row) : null;
  }

  blobs(): Blob[] {
    return this.#sql.exec("SELECT * FROM blobs").toArray().map(blobRow);
  }

  /** Bytes in the bucket once every upload is complete. */
  storedBytes(): number {
    return this.blobs().reduce((sum, { size }) => sum + encryptedSize(size), 0);
  }

  addBlob(blob: Blob) {
    this.#sql.exec(
      `INSERT INTO blobs (blob_id, uploader_id, size, received, item_id, purge_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      blob.blobId,
      blob.uploaderId,
      blob.size,
      JSON.stringify(blob.received),
      blob.itemId,
      blob.purgeAt,
    );
  }

  addChunk(blob: Blob, index: number) {
    const received = [...new Set([...blob.received, index])].sort((a, b) => a - b);
    const sql = "UPDATE blobs SET received = ? WHERE blob_id = ?";
    this.#sql.exec(sql, JSON.stringify(received), blob.blobId);
  }

  attachBlob(blobId: string, itemId: string, purgeAt: number) {
    const sql = "UPDATE blobs SET item_id = ?, purge_at = ? WHERE blob_id = ?";
    this.#sql.exec(sql, itemId, purgeAt, blobId);
  }

  /** The alarm deletes the chunks first and then the row, so nothing is lost if it fails. */
  expireBlobOf(itemId: string): boolean {
    const sql = "UPDATE blobs SET purge_at = 0 WHERE item_id = ?";
    return this.#sql.exec(sql, itemId).rowsWritten > 0;
  }

  expireBlob(blobId: string) {
    this.#sql.exec("UPDATE blobs SET purge_at = 0 WHERE blob_id = ?", blobId);
  }

  removeBlob(blobId: string) {
    this.#sql.exec("DELETE FROM blobs WHERE blob_id = ?", blobId);
  }

  nextPurge(): number | null {
    const [row] = this.#sql
      .exec(
        `SELECT MIN(purge_at) AS next FROM
         (SELECT purge_at FROM events UNION ALL SELECT purge_at FROM blobs)`,
      )
      .toArray();
    return (row?.next as number | null | undefined) ?? null;
  }

  // Tokens of the iPhone shortcut

  inboxTokens() {
    return this.#sql
      .exec<{ tokenId: string; createdBy: string; createdAt: number }>(
        `SELECT token_id AS tokenId, created_by AS createdBy, created_at AS createdAt
         FROM inbox_tokens ORDER BY created_at`,
      )
      .toArray();
  }

  addInboxToken(token: { tokenId: string; hash: string; createdBy: string; createdAt: number }) {
    this.#sql.exec(
      "INSERT INTO inbox_tokens (token_id, token_hash, created_by, created_at) VALUES (?, ?, ?, ?)",
      token.tokenId,
      token.hash,
      token.createdBy,
      token.createdAt,
    );
  }

  /** The device that made this token, or null when there is no such token. */
  inboxTokenOwner(hash: string): string | null {
    const sql = "SELECT created_by FROM inbox_tokens WHERE token_hash = ?";
    const [row] = this.#sql.exec(sql, hash).toArray();
    return (row?.created_by as string | undefined) ?? null;
  }

  removeInboxToken(tokenId: string) {
    this.#sql.exec("DELETE FROM inbox_tokens WHERE token_id = ?", tokenId);
  }

  // Pushes

  putPushAddress(deviceId: string, address: PushAddress) {
    const text = JSON.stringify(address);
    if (this.#pushAddressText(deviceId) === text) return; // Apps send it at every start.
    this.transaction(() => {
      // A phone that joined again is a new device with the same address.
      this.#sql.exec("DELETE FROM push_addresses WHERE address = ?", text);
      const sql = "INSERT OR REPLACE INTO push_addresses (device_id, address) VALUES (?, ?)";
      this.#sql.exec(sql, deviceId, text);
    });
  }

  removePushAddress(deviceId: string) {
    this.#sql.exec("DELETE FROM push_addresses WHERE device_id = ?", deviceId);
    this.#sql.exec("DELETE FROM push_queue WHERE device_id = ?", deviceId);
  }

  /** Unless the device has registered another one meanwhile. */
  forgetPushAddress(deviceId: string, address: PushAddress) {
    if (this.#pushAddressText(deviceId) === JSON.stringify(address)) {
      this.removePushAddress(deviceId);
    }
  }

  #pushAddressText(deviceId: string): string | null {
    const sql = "SELECT address FROM push_addresses WHERE device_id = ?";
    const [row] = this.#sql.exec(sql, deviceId).toArray();
    return (row?.address as string | undefined) ?? null;
  }

  pushAddress(deviceId: string): PushAddress | null {
    const text = this.#pushAddressText(deviceId);
    return text === null ? null : (JSON.parse(text) as PushAddress);
  }

  /** Devices that can be woken, with the time of their last push. */
  pushTimes(): { deviceId: string; sentAt: number }[] {
    return this.#sql
      .exec<{ deviceId: string; sentAt: number }>(
        "SELECT device_id AS deviceId, sent_at AS sentAt FROM push_addresses",
      )
      .toArray();
  }

  /** Joins a push that is waiting already. One that is being tried keeps its time. */
  queuePush(deviceId: string, seq: number, dueAt: number) {
    this.#sql.exec(
      `INSERT INTO push_queue (device_id, first_seq, last_seq, due_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (device_id) DO UPDATE SET last_seq = excluded.last_seq,
         due_at = CASE WHEN attempts > 0 THEN due_at ELSE MIN(due_at, excluded.due_at) END`,
      deviceId,
      seq,
      seq,
      dueAt,
    );
  }

  duePushes(now: number): QueuedPush[] {
    const sql = `SELECT device_id AS deviceId, first_seq AS firstSeq, last_seq AS lastSeq, attempts
      FROM push_queue WHERE due_at <= ?`;
    return this.#sql
      .exec<{ deviceId: string; firstSeq: number; lastSeq: number; attempts: number }>(sql, now)
      .toArray();
  }

  nextPush(): number | null {
    const [row] = this.#sql.exec("SELECT MIN(due_at) AS next FROM push_queue").toArray();
    return (row?.next as number | null | undefined) ?? null;
  }

  /** Counts the attempt before it starts, so that a crash can not repeat it forever. */
  startPush(deviceId: string, now: number, retryAt: number) {
    const sql = "UPDATE push_queue SET attempts = attempts + 1, due_at = ? WHERE device_id = ?";
    this.#sql.exec(sql, retryAt, deviceId);
    this.#sql.exec("UPDATE push_addresses SET sent_at = ? WHERE device_id = ?", now, deviceId);
  }

  retryPush(deviceId: string, dueAt: number) {
    this.#sql.exec("UPDATE push_queue SET due_at = ? WHERE device_id = ?", dueAt, deviceId);
  }

  /** What arrived while the push was on its way gets one of its own. */
  finishPush({ deviceId, lastSeq }: QueuedPush, nextDueAt: number) {
    const sql = "DELETE FROM push_queue WHERE device_id = ? AND last_seq <= ?";
    this.#sql.exec(sql, deviceId, lastSeq);
    this.#sql.exec(
      "UPDATE push_queue SET first_seq = ?, due_at = ?, attempts = 0 WHERE device_id = ?",
      lastSeq + 1,
      nextDueAt,
      deviceId,
    );
  }

  pushToken(name: string): CachedToken | null {
    const [token] = this.#sql
      .exec<{ value: string; expiresAt: number }>(
        "SELECT value, expires_at AS expiresAt FROM push_tokens WHERE name = ?",
        name,
      )
      .toArray();
    return token ?? null;
  }

  putPushToken(name: string, { value, expiresAt }: CachedToken) {
    const sql = "INSERT OR REPLACE INTO push_tokens (name, value, expires_at) VALUES (?, ?, ?)";
    this.#sql.exec(sql, name, value, expiresAt);
  }
}

export const isComplete = (blob: Blob) => blob.received.length === chunkCount(blob.size);
