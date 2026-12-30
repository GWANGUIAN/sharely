import {
  DEVICE_KINDS,
  DEVICE_NAME_LENGTH,
  INLINE_CIPHERTEXT_BYTES,
  RECOVERY_SIGNER,
} from "@sharely/core";
import * as z from "zod/mini";
import { fromBase64Url } from "./bytes.ts";

// Zod otherwise probes `new Function`, which the apps' content security policy reports as an attack.
z.config({ jitless: true });

const encodedLength = (bytes: number) => Math.ceil((bytes * 4) / 3);

/** Base64url text of `min` to `max` bytes. */
export const binary = (min: number, max: number) =>
  z.string().check(
    z.minLength(encodedLength(min)),
    z.maxLength(encodedLength(max)),
    z.refine((text) => fromBase64Url(text) !== null),
  );
export const binaryOf = (size: number) => binary(size, size);

/** Only the lower-case form, so that one ID has one spelling. */
export const id = z
  .string()
  .check(z.regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/));
export const count = z.int().check(z.nonnegative());
const positive = z.int().check(z.positive());
export const hash = binaryOf(32);
export const signature = binaryOf(64);
export const publicKey = binaryOf(65);

/** Nonce (12), text and tag (16). The limit covers all three. */
export const ciphertext = binary(28, INLINE_CIPHERTEXT_BYTES);
/** A sealed message: 65 bytes of sender key and at least a 16-byte tag. */
export const sealed = binary(81, 64 * 1024);
export const randomValue = binaryOf(32);

export const deviceSchema = z.object({
  deviceId: id,
  name: z.string().check(z.minLength(1), z.maxLength(DEVICE_NAME_LENGTH)),
  kind: z.enum(DEVICE_KINDS),
  signKey: publicKey,
  agreeKey: publicKey,
});

const signerId = z.union([id, z.literal(RECOVERY_SIGNER)]);

export const rosterSchema = z.object({
  spaceId: id,
  revision: positive,
  previous: z.nullable(hash),
  epoch: positive,
  keyCheck: hash,
  devices: z.array(deviceSchema).check(z.minLength(1), z.maxLength(100)),
  recovery: z.nullable(z.object({ signKey: publicKey, agreeKey: publicKey })),
  /** The wrapped key is a PKCS #8 file of about 140 bytes with a nonce and a tag. */
  inbox: z.nullable(z.object({ publicKey, wrappedPrivateKey: binary(60, 512) })),
  signerId,
});

/** `body` is the JSON of a roster. It stays as sent, because the signature covers those bytes. */
export const signedRosterSchema = z.object({ body: binary(2, 64 * 1024), signature });
export type SignedRoster = z.infer<typeof signedRosterSchema>;

/** A space key sealed for one device or for the recovery key. */
export const keyEnvelopeSchema = z.object({ epoch: positive, recipientId: signerId, sealed });
export type KeyEnvelope = z.infer<typeof keyEnvelopeSchema>;

export const itemSchema = z.object({
  itemId: id,
  senderId: id,
  targets: z.union([z.literal("all"), z.array(id).check(z.minLength(1), z.maxLength(100))]),
  epoch: positive,
  createdAt: count,
  expiresAt: count,
  blobId: z.nullable(id),
  ciphertext,
});
export type EncryptedItem = z.infer<typeof itemSchema>;

/**
 * Content from the iPhone shortcut, sealed by the relay for every device. It names an inbox key
 * instead of a sender, so it can never pass for an item of a device.
 */
export const inboxItemSchema = z.object({
  itemId: id,
  inboxKey: publicKey,
  createdAt: count,
  expiresAt: count,
  blobId: z.nullable(id),
  sealed,
});
export type InboxItem = z.infer<typeof inboxItemSchema>;
