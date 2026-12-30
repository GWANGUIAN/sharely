import { err, ok, type Result } from "@sharely/core";
import {
  type Bytes,
  decodeContent,
  fromUtf8,
  type ItemContent,
  keyEnvelopeSchema,
  parseBody,
  signedRosterSchema,
  toUtf8,
  type UnknownContent,
} from "@sharely/protocol";
import * as z from "zod/mini";

// What the client keeps in its database, as JSON. Read back only through these schemas.

const FAILURES = [
  /** It waited longer than the relay keeps items, or the relay has thrown the file away. */
  "expired",
  "file-changed",
  /** The file cannot be opened any more. Sending needs the file again. */
  "file-missing",
  "file-denied",
  "disk-full",
  "too-large",
  /** The space or the relay has no room for more files at the moment. */
  "relay-full",
  /** The file arrived, but is not what the sender encrypted. */
  "damaged",
  /** The relay does not take it, because the clock of this device is wrong, for example. */
  "refused",
] as const;
export type ItemFailure = (typeof FAILURES)[number];

const amount = z.number().check(z.nonnegative());
/** `waiting` for the connection, for its turn, or for the next attempt. */
const phase = z.enum(["waiting", "running", "paused"]);

const itemState = z.discriminatedUnion("step", [
  z.object({ step: z.literal("uploading"), phase, transferred: amount }),
  z.object({ step: z.literal("queued") }),
  /** Devices confirm only while this one is connected, so `deliveredTo` can miss some. */
  z.object({ step: z.literal("sent"), deliveredTo: z.array(z.string()) }),
  /** A large file that waits for the person. */
  z.object({ step: z.literal("offered") }),
  z.object({
    step: z.literal("downloading"),
    phase,
    transferred: amount,
    /** Chunks that are in the unfinished file. */
    done: z.array(z.int()),
  }),
  z.object({ step: z.literal("received") }),
  z.object({ step: z.literal("failed"), reason: z.enum(FAILURES) }),
]);
/** The one state of an item. It is never spread over several fields. */
export type ItemState = z.infer<typeof itemState>;

const itemRecord = z.object({
  itemId: z.string(),
  /** Order on this device. Times are not enough: clocks differ, and two items can share one. */
  position: z.int(),
  direction: z.enum(["sent", "received"]),
  /** Null for the iPhone shortcut. */
  senderId: z.nullable(z.string()),
  targets: z.union([z.literal("all"), z.array(z.string())]),
  createdAt: z.number(),
  expiresAt: z.number(),
  savedAt: z.number(),
  isPinned: z.boolean(),
  blobId: z.nullable(z.string()),
  /** The file on this device. `ref` is null when it cannot be opened again after a restart. */
  local: z.nullable(z.object({ ref: z.nullable(z.string()), modifiedAt: z.nullable(z.number()) })),
  state: itemState,
  content: z.unknown(),
});

export type ItemRecord = Omit<z.infer<typeof itemRecord>, "content"> & {
  content: ItemContent | UnknownContent;
};

export function readItem(bytes: Bytes): Result<ItemRecord, "damaged"> {
  const record = read(itemRecord, bytes);
  if (!record.ok) return record;
  const content = decodeContent(toUtf8(JSON.stringify(record.value.content ?? null)));
  return content.ok ? ok({ ...record.value, content: content.value }) : err("damaged");
}

export const spaceRecord = z.object({ deviceId: z.string(), roster: signedRosterSchema });

/** A space key with everything that it opens. The key itself is sealed for this device. */
export const epochRecord = z.object({
  envelope: keyEnvelopeSchema,
  keyCheck: z.string(),
  /** Keys of the iPhone shortcut from the time of this space key. */
  inboxes: z.array(z.object({ publicKey: z.string(), wrappedPrivateKey: z.string() })),
  /** When the next key came. Items with the old one can still arrive until they expire. */
  replacedAt: z.nullable(z.number()),
});

export const outboxRecord = z.object({ type: z.enum(["put", "delete"]), itemId: z.string() });
export type OutboxRecord = z.infer<typeof outboxRecord>;

/** While this exists, the relay has not confirmed the new space. */
export const pendingRecord = z.object({ envelopes: z.array(keyEnvelopeSchema) });

export const settingsRecord = z.object({
  /** How long this device keeps items that are not pinned. Null means until they are deleted. */
  keepMs: z.nullable(z.number()),
  /** Larger files wait until the person asks for them. */
  autoDownloadBytes: z.number(),
});
export type ClientSettings = z.infer<typeof settingsRecord>;

const DAY = 24 * 60 * 60 * 1000;
export const DEFAULT_SETTINGS: ClientSettings = {
  keepMs: 30 * DAY,
  autoDownloadBytes: 20 * 1024 * 1024,
};

/** Public keys of recovery codes that this device began to make. */
export const unfinishedRecoveryRecord = z.array(z.string());

export const numberRecord = z.number();

export const write = (value: unknown): Bytes => toUtf8(JSON.stringify(value));

export function read<Value>(schema: z.ZodMiniType<Value>, bytes: Bytes): Result<Value, "damaged"> {
  const parsed = parseBody(schema, fromUtf8(bytes) ?? "");
  return parsed.ok ? parsed : err("damaged");
}

const padded = (value: number, length: number) => String(value).padStart(length, "0");

/** Names of the entries in the database. */
export const KEYS = {
  space: "space",
  pending: "pending",
  cursor: "cursor",
  settings: "settings",
  unfinishedRecovery: "unfinished-recovery",
  item: (itemId: string) => `item/${itemId}`,
  /** Received, but the relay may not know yet. */
  ack: (itemId: string) => `ack/${itemId}`,
  /** Tells an item that comes again from a new one, although it is not in the list any more. */
  seen: (itemId: string) => `seen/${itemId}`,
  epoch: (epoch: number) => `epoch/${epoch}`,
  /** Padded, so that the database lists them in order. */
  outbox: (number: number) => `outbox/${padded(number, 16)}`,
  /** Long text, in the same parts as its encrypted file. */
  text: (itemId: string, index: number) => `text/${itemId}/${padded(index, 4)}`,
} as const;
