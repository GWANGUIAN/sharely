import { err, ok, type Result } from "@sharely/core";
import * as z from "zod/mini";
import { parseJson } from "./content.ts";
import { ERROR_CODES, type ProtocolError, protocolError } from "./errors.ts";
import {
  count,
  deviceSchema,
  hash,
  id,
  inboxItemSchema,
  itemSchema,
  keyEnvelopeSchema,
  randomValue,
  sealed,
  signature,
  signedRosterSchema,
} from "./schema.ts";
import { checkVersion, MINIMUM_VERSION, PROTOCOL_VERSION } from "./version.ts";

const message = <Type extends string, Shape extends z.core.$ZodShape>(type: Type, shape: Shape) =>
  z.object({ type: z.literal(type), ...shape });

const seq = count;
/** What the server delivers: `inboxKey` tells the second kind. Devices can only send the first. */
const deliveredItem = z.union([itemSchema, inboxItemSchema]);

const clientMessage = z.discriminatedUnion("type", [
  message("auth", { spaceId: id, deviceId: id, signature }),
  message("sync.request", { afterSeq: seq, afterRevision: count }),
  message("item.put", { item: itemSchema }),
  message("item.ack", { itemIds: z.array(id).check(z.minLength(1), z.maxLength(500)) }),
  message("item.delete", { itemId: id }),
  message("roster.put", { roster: signedRosterSchema, envelopes: z.array(keyEnvelopeSchema) }),
  message("device.leave", {}),
]);

const syncEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("item"), seq, item: deliveredItem }),
  z.object({ type: z.literal("deleted"), seq, itemId: id }),
]);
/** An event of a newer version. Its `seq` still counts, so that syncing can move on. */
const unknownEvent = z.pipe(
  z.object({ type: z.string(), seq }).check(
    // A known event that is malformed must not pass as an unknown one.
    z.refine(({ type }) => type !== "item" && type !== "deleted"),
  ),
  z.transform((event) => ({ type: "unknown" as const, seq: event.seq })),
);

const serverMessage = z.discriminatedUnion("type", [
  message("auth.challenge", { challenge: randomValue, minimumVersion: count }),
  message("auth.ok", { seq, revision: count, token: z.string(), tokenExpiresAt: count }),
  message("sync.batch", {
    /** Oldest first. Apply them before opening the items. */
    rosters: z.array(signedRosterSchema),
    envelopes: z.array(keyEnvelopeSchema),
    events: z.array(z.union([syncEvent, unknownEvent])),
    hasMore: z.boolean(),
  }),
  message("item.new", { seq, item: deliveredItem }),
  message("item.stored", { seq, itemId: id }),
  message("item.delivered", { itemId: id, deviceIds: z.array(id) }),
  message("item.deleted", { seq, itemId: id }),
  message("roster.changed", {
    roster: signedRosterSchema,
    /** The new space key for this device, when the key changed. */
    envelope: z.nullable(keyEnvelopeSchema),
  }),
  message("presence", { online: z.array(id) }),
  message("error", {
    code: z.catch(z.enum(ERROR_CODES), "UNKNOWN"),
    retryable: z.boolean(),
    retryAfterMs: z.optional(count),
    ref: z.optional(z.string()),
  }),
]);

const pairingMessage = z.discriminatedUnion("type", [
  message("pair.join", { guest: deviceSchema, mac: hash }),
  message("pair.commit", { commitment: hash }),
  message("pair.host", { host: deviceSchema, nonce: randomValue }),
  message("pair.reveal", { guest: deviceSchema, nonce: randomValue }),
  message("pair.welcome", { sealed }),
  message("pair.abort", {}),
]);

export type ClientMessage = z.infer<typeof clientMessage>;
export type ServerMessage = z.infer<typeof serverMessage>;
export type PairingMessage = z.infer<typeof pairingMessage>;
export type SyncEvent = Extract<ServerMessage, { type: "sync.batch" }>["events"][number];

/** A type that this version does not know. Note it and carry on. */
export interface UnknownMessage {
  type: "unknown";
}

const envelope = z.object({ v: z.int(), type: z.string() });

function parser<Known extends { type: string }>(
  schema: z.ZodMiniType<Known>,
  types: ReadonlySet<unknown>,
) {
  return (
    text: string,
    minimum = MINIMUM_VERSION,
  ): Result<Known | UnknownMessage, ProtocolError> => {
    const value = parseJson(text);
    const outer = envelope.safeParse(value);
    if (!outer.success) return err(protocolError("INVALID_MESSAGE"));
    const version = checkVersion(outer.data.v, minimum);
    if (!version.ok) return version;
    if (!types.has(outer.data.type)) return ok({ type: "unknown" });
    const parsed = schema.safeParse(value);
    return parsed.success ? ok(parsed.data) : err(protocolError("INVALID_MESSAGE"));
  };
}

interface Tagged {
  shape: { type: { def: { values: readonly unknown[] } } };
}
const typesOf = (union: { def: { options: readonly Tagged[] } }) =>
  new Set(union.def.options.flatMap((option) => option.shape.type.def.values));

export const parseClientMessage = parser<ClientMessage>(clientMessage, typesOf(clientMessage));
export const parseServerMessage = parser<ServerMessage>(serverMessage, typesOf(serverMessage));
export const parsePairingMessage = parser<PairingMessage>(pairingMessage, typesOf(pairingMessage));

export function encodeMessage(content: ClientMessage | ServerMessage | PairingMessage): string {
  return JSON.stringify({ v: PROTOCOL_VERSION, ...content });
}
