import type { Device, ItemHeader } from "@sharely/core";
import { type Bytes, concatBytes, toUtf8 } from "./bytes.ts";
import type { InboxItem } from "./schema.ts";

export type Field = string | number | Uint8Array | readonly Field[];

/**
 * The one byte form of a list of values that are signed, hashed or authenticated. Each value carries
 * its length, so two different lists never give the same bytes. `purpose` keeps bytes made for one
 * use from being accepted in another.
 */
export function canonicalBytes(purpose: string, ...fields: readonly Field[]): Bytes {
  return concatBytes(...[`sharely/v1/${purpose}`, ...fields].map(encodeField));
}

function encodeField(field: Field): Bytes {
  if (typeof field === "number") return encodeNumber(field);
  if (typeof field === "string") return withLength(toUtf8(field));
  if (field instanceof Uint8Array) return withLength(field);
  return concatBytes(encodeNumber(field.length), ...field.map(encodeField));
}

function encodeNumber(value: number): Bytes {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError("not a whole number");
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(value));
  return bytes;
}

function withLength(content: Uint8Array): Bytes {
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, content.length);
  return concatBytes(length, content);
}

const optional = (value: string | null): readonly Field[] => (value === null ? [] : [value]);

/** Authenticated with an item's ciphertext, so that the server cannot change the header. */
export function itemBytes(spaceId: string, header: ItemHeader): Bytes {
  return canonicalBytes(
    "item",
    spaceId,
    header.itemId,
    header.senderId,
    header.targets === "all" ? ["all"] : ["list", header.targets],
    header.epoch,
    header.createdAt,
    header.expiresAt,
    optional(header.blobId),
  );
}

/** Bound to what the relay seals. */
export function inboxItemBytes(spaceId: string, header: Omit<InboxItem, "sealed">): Bytes {
  return canonicalBytes(
    "inbox-item",
    spaceId,
    header.itemId,
    header.inboxKey,
    header.createdAt,
    header.expiresAt,
    optional(header.blobId),
  );
}

export function chunkBytes(blobId: string, index: number, isLast: boolean): Bytes {
  return canonicalBytes("chunk", blobId, index, isLast ? 1 : 0);
}

/** What a device signs to connect. `audience` is the host name of the relay. */
export function authBytes(auth: {
  audience: string;
  spaceId: string;
  deviceId: string;
  challenge: string;
}): Bytes {
  return canonicalBytes("auth", auth.audience, auth.spaceId, auth.deviceId, auth.challenge);
}

/** What a roster signature covers: the exact bytes that were sent. */
export const rosterBytes = (body: Uint8Array): Bytes => canonicalBytes("roster", body);

export const deviceFields = (device: Device): readonly Field[] => [
  device.deviceId,
  device.name,
  device.kind,
  device.signKey,
  device.agreeKey,
];
