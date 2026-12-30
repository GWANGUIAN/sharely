import { fromBase64Url, fromUtf8, toBase64Url, toUtf8 } from "@sharely/protocol";
import { hmac } from "./hash.ts";

export interface Session {
  spaceId: string;
  deviceId: string;
}

/**
 * Lets a connected device use the HTTP routes. The token only says who is asking: whether that
 * device is still in the space is checked with the space each time.
 */
export async function createSessionToken(secret: string, session: Session, expiresAt: number) {
  const body = [session.spaceId, session.deviceId, expiresAt].join(" ");
  return `${toBase64Url(toUtf8(body))}.${await hmac(secret, `session ${body}`)}`;
}

export async function readSessionToken(
  secret: string,
  token: string,
  now: number,
): Promise<Session | null> {
  const [encoded = "", mac = ""] = token.split(".");
  const bytes = fromBase64Url(encoded);
  const body = bytes && fromUtf8(bytes);
  if (!body) return null;
  const expected = toUtf8(await hmac(secret, `session ${body}`));
  const given = toUtf8(mac);
  if (given.length !== expected.length || !crypto.subtle.timingSafeEqual(given, expected)) {
    return null;
  }
  const [spaceId = "", deviceId = "", expiresAt] = body.split(" ");
  return now < Number(expiresAt) ? { spaceId, deviceId } : null;
}
