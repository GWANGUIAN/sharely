import { err, type Result } from "@sharely/core";
import { type Bytes, concatBytes, toUtf8 } from "@sharely/protocol";
import { ECDH, importPublicKey } from "./device-keys.ts";
import { aesDecrypt, aesEncrypt, type DecryptError, hmac } from "./primitives.ts";

/**
 * HPKE (RFC 9180) for a single message: DHKEM(P-256, HKDF-SHA256), HKDF-SHA256, AES-256-GCM, in
 * base mode or, with `psk`, in PSK mode. Function names follow the RFC. `hpke.test.ts` exchanges
 * messages with another implementation.
 */

export interface PreSharedKey {
  /** At least 32 random bytes. */
  key: Bytes;
  id: Bytes;
}

interface SealOptions {
  info: Bytes;
  psk?: PreSharedKey | undefined;
  /** Only for test vectors. Using one twice breaks the encryption. */
  ephemeral?: CryptoKeyPair | undefined;
}

const EMPTY = new Uint8Array(0);
/** An empty salt means a block of zeros (RFC 5869). WebCrypto refuses an empty HMAC key. */
const ZERO_SALT = new Uint8Array(32);
const PUBLIC_KEY_BYTES = 65;

const i2osp = (value: number, length: 1 | 2) =>
  length === 1 ? Uint8Array.of(value) : Uint8Array.of(value >> 8, value & 0xff);

const VERSION = toUtf8("HPKE-v1");
const KEM_SUITE = concatBytes(toUtf8("KEM"), i2osp(0x0010, 2));
const HPKE_SUITE = concatBytes(
  toUtf8("HPKE"),
  i2osp(0x0010, 2), // DHKEM(P-256, HKDF-SHA256)
  i2osp(0x0001, 2), // HKDF-SHA256
  i2osp(0x0002, 2), // AES-256-GCM
);

const labeledExtract = (suite: Bytes, salt: Bytes, label: string, ikm: Bytes) =>
  hmac(salt.length === 0 ? ZERO_SALT : salt, concatBytes(VERSION, suite, toUtf8(label), ikm));

/** HKDF-Expand for at most one hash block, which is all that this suite needs. */
async function labeledExpand(
  suite: Bytes,
  prk: Bytes,
  label: string,
  info: Bytes,
  length: 12 | 32,
): Promise<Bytes> {
  const labeledInfo = concatBytes(i2osp(length, 2), VERSION, suite, toUtf8(label), info);
  return (await hmac(prk, concatBytes(labeledInfo, i2osp(1, 1)))).slice(0, length);
}

const serialize = async (key: CryptoKey) =>
  new Uint8Array(await crypto.subtle.exportKey("raw", key));

async function sharedSecret(
  privateKey: CryptoKey,
  publicKey: CryptoKey,
  enc: Bytes,
  recipient: Bytes,
): Promise<Bytes> {
  const algorithm = { name: "ECDH", public: publicKey } as const;
  const dh = new Uint8Array(await crypto.subtle.deriveBits(algorithm, privateKey, 256));
  const eaePrk = await labeledExtract(KEM_SUITE, EMPTY, "eae_prk", dh);
  return labeledExpand(KEM_SUITE, eaePrk, "shared_secret", concatBytes(enc, recipient), 32);
}

async function keySchedule(secret: Bytes, info: Bytes, psk: PreSharedKey | undefined) {
  const mode = i2osp(psk ? 0x01 : 0x00, 1);
  const pskIdHash = await labeledExtract(HPKE_SUITE, EMPTY, "psk_id_hash", psk?.id ?? EMPTY);
  const infoHash = await labeledExtract(HPKE_SUITE, EMPTY, "info_hash", info);
  const context = concatBytes(mode, pskIdHash, infoHash);
  const prk = await labeledExtract(HPKE_SUITE, secret, "secret", psk?.key ?? EMPTY);
  // One message only, so the sequence number is 0 and the nonce is the base nonce itself.
  const [key, nonce] = await Promise.all([
    labeledExpand(HPKE_SUITE, prk, "key", context, 32),
    labeledExpand(HPKE_SUITE, prk, "base_nonce", context, 12),
  ]);
  return { key, nonce };
}

/** Returns the encapsulated key (65 bytes) followed by the ciphertext. */
export async function hpkeSeal(
  recipientKey: CryptoKey,
  plaintext: Bytes,
  { info, psk, ephemeral }: SealOptions,
): Promise<Bytes> {
  const sender = ephemeral ?? (await crypto.subtle.generateKey(ECDH, false, ["deriveBits"]));
  const enc = await serialize(sender.publicKey);
  const recipient = await serialize(recipientKey);
  const secret = await sharedSecret(sender.privateKey, recipientKey, enc, recipient);
  const { key, nonce } = await keySchedule(secret, info, psk);
  return concatBytes(enc, await aesEncrypt(key, nonce, plaintext, EMPTY));
}

export async function hpkeOpen(
  recipient: CryptoKeyPair,
  sealed: Bytes,
  { info, psk }: Omit<SealOptions, "ephemeral">,
): Promise<Result<Bytes, DecryptError>> {
  const enc = sealed.slice(0, PUBLIC_KEY_BYTES);
  const sender = await importPublicKey(ECDH, enc);
  if (!sender.ok) return err("decrypt-failed");
  const own = await serialize(recipient.publicKey);
  const secret = await sharedSecret(recipient.privateKey, sender.value, enc, own);
  const { key, nonce } = await keySchedule(secret, info, psk);
  return aesDecrypt(key, nonce, sealed.slice(PUBLIC_KEY_BYTES), EMPTY);
}
