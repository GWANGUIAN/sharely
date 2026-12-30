import {
  concatBytes,
  fromBase64Url,
  type PushAddress,
  type PushMessage,
  toBase64Url,
  toUtf8,
} from "@sharely/protocol";
import { createJwt } from "./jwt.ts";
import {
  commonResult,
  NO_ANSWER,
  type PushOptions,
  type PushResult,
  type PushSender,
  post,
  readJson,
  type TokenCache,
} from "./push-sender.ts";
import { encryptForBrowser } from "./web-push-encryption.ts";

export type WebPushAddress = Extract<PushAddress, { kind: "web-push" }>;

/** Shows the push services who sends. Browsers only accept pushes from the key they subscribed to. */
export interface VapidKey {
  publicKey: string;
  jwk: { kty: "EC"; crv: "P-256"; x: string; y: string; d: string };
}

const SIGNING = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" } as const;
const CONTACT = "https://sharely.stream";
/** The limit is 24 hours, and Apple refuses senders that make a new one more than once an hour. */
const TOKEN_MS = 12 * 60 * 60 * 1000;
const MARGIN_MS = 60 * 60 * 1000;
/** A browser that is offline gets only the newest push with this name. */
const TOPIC = "items";

/** Apple answers an address that it does not know with status 400. Seen on 2026-12-31, not in its docs. */
const DEAD_REASONS = new Set(["BadWebPushToken", "BadDeviceToken"]);

/** Apple for the iPhone web app, Google for Chrome. The relay never calls any other address. */
export function isPushService(endpoint: string): boolean {
  if (!URL.canParse(endpoint)) return false;
  const { protocol, host, username, password } = new URL(endpoint);
  if (protocol !== "https:" || username || password) return false;
  return host.endsWith(".push.apple.com") || host === "fcm.googleapis.com";
}

/** The secret is a private key in JWK form, which holds the public key as well. */
export function parseVapidKey(secret: string | undefined): VapidKey | null {
  try {
    const { x, y, d } = JSON.parse(secret ?? "") ?? {};
    const parts = [x, y, d].map((part) => (typeof part === "string" ? fromBase64Url(part) : null));
    const [left, right, own] = parts;
    if (left?.length !== 32 || right?.length !== 32 || own?.length !== 32) return null;
    const publicKey = toBase64Url(concatBytes(new Uint8Array([4]), left, right));
    return { publicKey, jwk: { kty: "EC", crv: "P-256", x, y, d } };
  } catch {
    return null; // Not JSON. The error would quote the secret.
  }
}

/** The standard of the browsers: RFC 8030, 8291 and 8292. */
export class WebPushSender implements PushSender<WebPushAddress> {
  readonly #key: VapidKey;
  readonly #tokens: TokenCache;
  readonly #now: () => number;

  constructor(key: VapidKey, tokens: TokenCache, now: () => number) {
    this.#key = key;
    this.#tokens = tokens;
    this.#now = now;
  }

  async send(
    address: WebPushAddress,
    message: PushMessage,
    { ttlSeconds }: PushOptions,
  ): Promise<PushResult> {
    if (!isPushService(address.endpoint)) return { kind: "gone", code: "NOT_ALLOWED" };
    const body = await encryptForBrowser(toUtf8(JSON.stringify(message)), address);
    if (!body) return { kind: "gone", code: "INVALID_KEYS" };
    const token = await this.#tokenFor(new URL(address.endpoint).origin);
    const answer = await post(address.endpoint, {
      headers: {
        Authorization: `vapid t=${token}, k=${this.#key.publicKey}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(ttlSeconds),
        Topic: TOPIC,
        Urgency: "high",
      },
      body,
    });
    if (!answer) return NO_ANSWER;
    const common = commonResult(answer, this.#now());
    if (common) return common;
    const reason = readReason(answer.body);
    // The standard says 404, and Google and Apple also say 410.
    const isGone = answer.status === 404 || answer.status === 410 || DEAD_REASONS.has(reason ?? "");
    return { kind: isGone ? "gone" : "failed", code: reason ?? String(answer.status) };
  }

  async #tokenFor(audience: string): Promise<string> {
    // With the key in its name, a new key does not go on with the token of the old one.
    const name = `vapid ${this.#key.publicKey} ${audience}`;
    const cached = this.#tokens.read(name);
    if (cached && cached.expiresAt - MARGIN_MS > this.#now()) return cached.value;
    const expiresAt = this.#now() + TOKEN_MS;
    const claims = { aud: audience, exp: Math.floor(expiresAt / 1000), sub: CONTACT };
    const { jwk } = this.#key;
    const value = await createJwt("ES256", claims, async (data) => {
      const key = await crypto.subtle.importKey("jwk", jwk, SIGNING, false, ["sign"]);
      return crypto.subtle.sign(SIGNING, key, data);
    });
    this.#tokens.write(name, { value, expiresAt });
    return value;
  }
}

/** Apple names a reason. Google answers with a sentence, which is not for our log. */
function readReason(body: string): string | null {
  const { reason } = readJson(body) ?? {};
  return typeof reason === "string" && /^[A-Za-z]{1,40}$/.test(reason) ? reason : null;
}
