import { err, ok, type Result } from "@sharely/core";
import { type Bytes, fromBase64Url, toBase64Url } from "@sharely/protocol";

export const ECDSA = { name: "ECDSA", namedCurve: "P-256" } as const;
export const ECDH = { name: "ECDH", namedCurve: "P-256" } as const;
const SIGNATURE = { name: "ECDSA", hash: "SHA-256" } as const;

/** The keys that make a device this device. `sign` proves who it is, `agree` receives space keys. */
export interface DeviceKeys {
  sign: CryptoKeyPair;
  agree: CryptoKeyPair;
}

export interface PublicKeys {
  signKey: string;
  agreeKey: string;
}

/** PKCS #8 private keys with their raw public keys, all as base64url. */
export interface ExportedDeviceKeys extends PublicKeys {
  signPrivate: string;
  agreePrivate: string;
}

/**
 * `extractable: false` keeps scripts from ever reading the private keys, but then only a store that
 * takes live keys (IndexedDB) can hold them.
 */
export async function generateDeviceKeys(options: { extractable: boolean }): Promise<DeviceKeys> {
  const [sign, agree] = await Promise.all([
    crypto.subtle.generateKey(ECDSA, options.extractable, ["sign", "verify"]),
    crypto.subtle.generateKey(ECDH, options.extractable, ["deriveBits"]),
  ]);
  return { sign, agree };
}

export async function exportKey(format: "pkcs8" | "raw", key: CryptoKey): Promise<Bytes> {
  // The types of Workers also name the result of "jwk", which is not used here.
  return new Uint8Array((await crypto.subtle.exportKey(format, key)) as ArrayBuffer);
}

const exportPublic = async (key: CryptoKey) => toBase64Url(await exportKey("raw", key));
const exportPrivate = async (key: CryptoKey) => toBase64Url(await exportKey("pkcs8", key));

export async function publicKeysOf(keys: DeviceKeys): Promise<PublicKeys> {
  const [signKey, agreeKey] = await Promise.all([
    exportPublic(keys.sign.publicKey),
    exportPublic(keys.agree.publicKey),
  ]);
  return { signKey, agreeKey };
}

/** Only for keys made with `extractable: true`. */
export async function exportDeviceKeys(keys: DeviceKeys): Promise<ExportedDeviceKeys> {
  const [publicKeys, signPrivate, agreePrivate] = await Promise.all([
    publicKeysOf(keys),
    exportPrivate(keys.sign.privateKey),
    exportPrivate(keys.agree.privateKey),
  ]);
  return { ...publicKeys, signPrivate, agreePrivate };
}

export async function importDeviceKeys(
  exported: ExportedDeviceKeys,
  options: { extractable: boolean },
): Promise<Result<DeviceKeys, "invalid-key">> {
  const signPrivate = fromBase64Url(exported.signPrivate);
  const agreePrivate = fromBase64Url(exported.agreePrivate);
  const signPublic = await importPublicKey(ECDSA, exported.signKey);
  const agreePublic = await importPublicKey(ECDH, exported.agreeKey);
  if (!signPrivate || !agreePrivate || !signPublic.ok || !agreePublic.ok) return err("invalid-key");
  try {
    const { extractable } = options;
    const [sign, agree] = await Promise.all([
      crypto.subtle.importKey("pkcs8", signPrivate, ECDSA, extractable, ["sign"]),
      crypto.subtle.importKey("pkcs8", agreePrivate, ECDH, extractable, ["deriveBits"]),
    ]);
    return ok({
      sign: { privateKey: sign, publicKey: signPublic.value },
      agree: { privateKey: agree, publicKey: agreePublic.value },
    });
  } catch {
    return err("invalid-key"); // The stored bytes are not a P-256 private key.
  }
}

/** Refuses anything but an uncompressed point on the curve. */
export async function importPublicKey(
  algorithm: typeof ECDH | typeof ECDSA,
  key: string | Bytes,
): Promise<Result<CryptoKey, "invalid-key">> {
  const bytes = typeof key === "string" ? fromBase64Url(key) : key;
  if (bytes?.length !== 65 || bytes[0] !== 4) return err("invalid-key");
  try {
    const usages = algorithm.name === "ECDSA" ? (["verify"] as const) : [];
    return ok(await crypto.subtle.importKey("raw", bytes, algorithm, true, usages));
  } catch {
    return err("invalid-key"); // The point is not on the curve.
  }
}

export async function sign(keys: DeviceKeys, data: Bytes): Promise<string> {
  return toBase64Url(
    new Uint8Array(await crypto.subtle.sign(SIGNATURE, keys.sign.privateKey, data)),
  );
}

export async function verifySignature(
  signKey: string,
  signature: string,
  data: Bytes,
): Promise<boolean> {
  const key = await importPublicKey(ECDSA, signKey);
  const bytes = fromBase64Url(signature);
  if (!key.ok || bytes?.length !== 64) return false;
  return crypto.subtle.verify(SIGNATURE, key.value, bytes, data);
}
