import { err, ok, type Result } from "@sharely/core";
import { type Bytes, concatBytes } from "@sharely/protocol";

/** Returns `length` random bytes. Tests replace it to get repeatable results. */
export type RandomBytes = (length: number) => Bytes;

export const randomBytes: RandomBytes = (length) => crypto.getRandomValues(new Uint8Array(length));

export type DecryptError = "decrypt-failed";

export const KEY_BYTES = 32;
export const NONCE_BYTES = 12;
export const TAG_BYTES = 16;

const NO_SALT = new Uint8Array(32);

export async function sha256(data: Bytes): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data));
}

/** HKDF-SHA-256 without salt. `info` names the use, so that each use gets its own key. */
export async function deriveBytes(secret: Bytes, info: Bytes, length = KEY_BYTES): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  const algorithm = { name: "HKDF", hash: "SHA-256", salt: NO_SALT, info } as const;
  return new Uint8Array(await crypto.subtle.deriveBits(algorithm, key, length * 8));
}

const HMAC = { name: "HMAC", hash: "SHA-256" } as const;

export async function hmac(key: Bytes, data: Bytes): Promise<Bytes> {
  const imported = await crypto.subtle.importKey("raw", key, HMAC, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, data));
}

export async function verifyHmac(key: Bytes, mac: Bytes, data: Bytes): Promise<boolean> {
  const imported = await crypto.subtle.importKey("raw", key, HMAC, false, ["verify"]);
  return crypto.subtle.verify("HMAC", imported, mac, data);
}

export async function aesEncrypt(
  key: Bytes,
  iv: Bytes,
  plaintext: Bytes,
  additionalData: Bytes,
): Promise<Bytes> {
  const imported = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
  const algorithm = { name: "AES-GCM", iv, additionalData } as const;
  return new Uint8Array(await crypto.subtle.encrypt(algorithm, imported, plaintext));
}

export async function aesDecrypt(
  key: Bytes,
  iv: Bytes,
  ciphertext: Bytes,
  additionalData: Bytes,
): Promise<Result<Bytes, DecryptError>> {
  const imported = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
  const algorithm = { name: "AES-GCM", iv, additionalData } as const;
  try {
    return ok(new Uint8Array(await crypto.subtle.decrypt(algorithm, imported, ciphertext)));
  } catch {
    // WebCrypto gives one error for every reason, on purpose: wrong key, changed bytes, too short.
    return err("decrypt-failed");
  }
}

/** Encrypts under a random nonce, which goes in front of the result. */
export async function encrypt(
  key: Bytes,
  plaintext: Bytes,
  additionalData: Bytes,
  random: RandomBytes,
): Promise<Bytes> {
  const nonce = random(NONCE_BYTES);
  return concatBytes(nonce, await aesEncrypt(key, nonce, plaintext, additionalData));
}

export async function decrypt(
  key: Bytes,
  sealed: Bytes,
  additionalData: Bytes,
): Promise<Result<Bytes, DecryptError>> {
  if (sealed.length < NONCE_BYTES + TAG_BYTES) return err("decrypt-failed");
  const nonce = sealed.slice(0, NONCE_BYTES);
  return aesDecrypt(key, nonce, sealed.slice(NONCE_BYTES), additionalData);
}
