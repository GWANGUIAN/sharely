import { err, ok, type Result } from "@sharely/core";
import {
  type Bytes,
  canonicalBytes,
  fromBase64Url,
  type KeyEnvelope,
  toBase64Url,
} from "@sharely/protocol";
import { ECDH, importPublicKey } from "./device-keys.ts";
import { hpkeOpen, hpkeSeal } from "./hpke.ts";
import { deriveBytes, KEY_BYTES, type RandomBytes, randomBytes } from "./primitives.ts";

export interface SpaceKey {
  spaceId: string;
  epoch: number;
  secret: Bytes;
}

export function createSpaceKey(
  spaceId: string,
  epoch = 1,
  random: RandomBytes = randomBytes,
): SpaceKey {
  return { spaceId, epoch, secret: random(KEY_BYTES) };
}

export const nextSpaceKey = (current: SpaceKey, random: RandomBytes = randomBytes) =>
  createSpaceKey(current.spaceId, current.epoch + 1, random);

/** Value in the signed roster that shows whether a key is the one the signer made. */
export async function keyCheckOf(key: SpaceKey): Promise<string> {
  const info = canonicalBytes("key-check", key.spaceId, key.epoch);
  return toBase64Url(await deriveBytes(key.secret, info));
}

const envelopeInfo = (spaceId: string, epoch: number, recipientId: string) =>
  canonicalBytes("space-key", spaceId, epoch, recipientId);

export async function sealSpaceKey(
  key: SpaceKey,
  recipientId: string,
  agreeKey: string,
  ephemeral?: CryptoKeyPair,
): Promise<Result<KeyEnvelope, "invalid-key">> {
  const recipient = await importPublicKey(ECDH, agreeKey);
  if (!recipient.ok) return recipient;
  const info = envelopeInfo(key.spaceId, key.epoch, recipientId);
  const sealed = await hpkeSeal(recipient.value, key.secret, { info, ephemeral });
  return ok({ epoch: key.epoch, recipientId, sealed: toBase64Url(sealed) });
}

export type SpaceKeyError = "decrypt-failed" | "key-check-mismatch";

/**
 * Anyone can seal a key for this device, so the result counts only if it matches `keyCheck` of the
 * verified roster for that epoch.
 */
export async function openSpaceKey(
  spaceId: string,
  envelope: KeyEnvelope,
  agree: CryptoKeyPair,
  keyCheck: string,
): Promise<Result<SpaceKey, SpaceKeyError>> {
  const sealed = fromBase64Url(envelope.sealed);
  if (sealed === null) return err("decrypt-failed");
  const { epoch, recipientId } = envelope;
  const info = envelopeInfo(spaceId, epoch, recipientId);
  const secret = await hpkeOpen(agree, sealed, { info });
  if (!secret.ok) return secret;
  if (secret.value.length !== KEY_BYTES) return err("decrypt-failed");
  const key = { spaceId, epoch, secret: secret.value };
  return (await keyCheckOf(key)) === keyCheck ? ok(key) : err("key-check-mismatch");
}
