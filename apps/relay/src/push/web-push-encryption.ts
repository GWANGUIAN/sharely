import { type Bytes, concatBytes, fromBase64Url, toUtf8 } from "@sharely/protocol";

// RFC 8291, with the one record of RFC 8188 that it allows.

const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;
const RECORD_BYTES = 4096;
/** Marks the last record. */
const LAST = new Uint8Array([2]);

export interface BrowserKeys {
  p256dh: string;
  auth: string;
}

export interface Ephemeral {
  salt: Bytes;
  keys: CryptoKeyPair;
}

async function createEphemeral(): Promise<Ephemeral> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt, keys: await crypto.subtle.generateKey(CURVE, false, ["deriveBits"]) };
}

async function hkdf(secret: Bytes, salt: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", secret, { name: "HKDF" }, false, ["deriveBits"]);
  const algorithm = { name: "HKDF", hash: "SHA-256", salt, info };
  return new Uint8Array(await crypto.subtle.deriveBits(algorithm, key, length * 8));
}

/** Null when the keys of the browser are broken. `ephemeral` is only given by the test vector. */
export async function encryptForBrowser(
  plaintext: Bytes,
  { p256dh, auth }: BrowserKeys,
  ephemeral?: Ephemeral,
): Promise<Bytes | null> {
  const browserKey = fromBase64Url(p256dh);
  const authSecret = fromBase64Url(auth);
  if (browserKey?.length !== 65 || authSecret?.length !== 16) return null;
  let browser: CryptoKey;
  try {
    browser = await crypto.subtle.importKey("raw", browserKey, CURVE, false, []);
  } catch {
    return null; // Not a point of the curve.
  }
  const { salt, keys } = ephemeral ?? (await createEphemeral());
  const ownKey = new Uint8Array(await exportPoint(keys.publicKey));
  // The generated types call this member `$public`, but the runtime wants the standard name.
  const exchange: SubtleCryptoDeriveKeyAlgorithm = { name: "ECDH", $public: browser };
  Object.assign(exchange, { public: browser });
  const shared = new Uint8Array(await crypto.subtle.deriveBits(exchange, keys.privateKey, 256));

  const keyInfo = concatBytes(toUtf8("WebPush: info\0"), browserKey, ownKey);
  const secret = await hkdf(shared, authSecret, keyInfo, 32);
  const contentKey = await hkdf(secret, salt, toUtf8("Content-Encoding: aes128gcm\0"), 16);
  const iv = await hkdf(secret, salt, toUtf8("Content-Encoding: nonce\0"), 12);

  const aes = await crypto.subtle.importKey("raw", contentKey, { name: "AES-GCM" }, false, [
    "encrypt",
  ]);
  const record = concatBytes(plaintext, LAST);
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, record);
  const sizes = new Uint8Array(5);
  new DataView(sizes.buffer).setUint32(0, RECORD_BYTES);
  sizes[4] = ownKey.length;
  return concatBytes(salt, sizes, ownKey, new Uint8Array(sealed));
}

async function exportPoint(key: CryptoKey): Promise<ArrayBuffer> {
  const point = await crypto.subtle.exportKey("raw", key);
  if (!(point instanceof ArrayBuffer)) throw new Error("a raw key is always bytes");
  return point;
}
