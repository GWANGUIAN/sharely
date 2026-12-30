import { toBase64Url, toUtf8 } from "@sharely/protocol";

/** For values with enough randomness of their own, which nobody can guess from the hash. */
export async function sha256(text: string): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", toUtf8(text))));
}

const HMAC = { name: "HMAC", hash: "SHA-256" } as const;

export async function hmac(secret: string, text: string): Promise<string> {
  if (!secret) throw new Error("a secret of the relay is not set");
  const key = await crypto.subtle.importKey("raw", toUtf8(secret), HMAC, false, ["sign"]);
  return toBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, toUtf8(text))));
}

export function randomToken(bytes = 32): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}
