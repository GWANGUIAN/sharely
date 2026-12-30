import { type Bytes, fromBase64Url } from "@sharely/protocol";

const KEY = { name: "ECDSA", namedCurve: "P-256" } as const;
const SIGNATURE = { name: "ECDSA", hash: "SHA-256" } as const;

/** False also for a key that is not on the curve. */
export async function isSignedBy(signKey: string, signature: string, data: Bytes) {
  const point = fromBase64Url(signKey);
  const bytes = fromBase64Url(signature);
  if (point?.length !== 65 || point[0] !== 4 || bytes?.length !== 64) return false;
  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey("raw", point, KEY, false, ["verify"]);
  } catch {
    return false; // Not a point of the curve. The bytes themselves are well formed.
  }
  return crypto.subtle.verify(SIGNATURE, key, bytes, data);
}
