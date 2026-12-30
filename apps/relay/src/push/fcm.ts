import type { PushAddress, PushMessage } from "@sharely/protocol";
import { createJwt } from "./jwt.ts";
import {
  commonResult,
  NO_ANSWER,
  type PushOptions,
  type PushResult,
  type PushSender,
  post,
  type TokenCache,
} from "./push-sender.ts";

export type FcmAddress = Extract<PushAddress, { kind: "fcm" }>;

export interface ServiceAccount {
  projectId: string;
  email: string;
  privateKey: string;
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;
const HOUR_SECONDS = 60 * 60;
/** Renewed a little early, so that it does not run out on its way. */
const MARGIN_MS = 5 * 60 * 1000;
const CACHE_NAME = "fcm";
/** FCM keeps only the newest of these for a phone that is off. */
const COLLAPSE_KEY = "items";

/** Reads the file that Firebase made. Null when it is not one. */
export function parseServiceAccount(secret: string | undefined): ServiceAccount | null {
  try {
    const file = JSON.parse(secret ?? "");
    const { project_id: projectId, client_email: email, private_key: privateKey } = file ?? {};
    const texts = [projectId, email, privateKey];
    if (!texts.every((text) => typeof text === "string" && text !== "")) return null;
    return { projectId, email, privateKey };
  } catch {
    return null; // Not JSON. The error would quote the secret.
  }
}

/** The HTTP v1 API of Firebase Cloud Messaging. */
export class FcmSender implements PushSender<FcmAddress> {
  readonly #account: ServiceAccount;
  readonly #tokens: TokenCache;
  readonly #now: () => number;
  /** Several devices of a space are often woken together. */
  #renewal: Promise<string | PushResult> | null = null;

  constructor(account: ServiceAccount, tokens: TokenCache, now: () => number) {
    this.#account = account;
    this.#tokens = tokens;
    this.#now = now;
  }

  async send(address: FcmAddress, message: PushMessage, options: PushOptions): Promise<PushResult> {
    const cached = this.#tokens.read(CACHE_NAME);
    const isFresh = cached !== null && cached.expiresAt - MARGIN_MS > this.#now();
    const token = isFresh ? cached.value : await this.#renew();
    if (typeof token !== "string") return token;
    const result = await this.#sendWith(token, address, message, options);
    if (!isFresh || result.kind !== "failed" || result.code !== "401") return result;
    // Google took the token back before its time.
    const renewed = await this.#renew();
    if (typeof renewed !== "string") return renewed;
    return this.#sendWith(renewed, address, message, options);
  }

  async #sendWith(
    token: string,
    { installationId }: FcmAddress,
    data: PushMessage,
    { ttlSeconds }: PushOptions,
  ): Promise<PushResult> {
    const android = { priority: "HIGH", ttl: `${ttlSeconds}s`, collapse_key: COLLAPSE_KEY };
    const url = `https://fcm.googleapis.com/v1/projects/${this.#account.projectId}/messages:send`;
    const answer = await post(url, {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ message: { fid: installationId, data, android } }),
    });
    if (!answer) return NO_ANSWER;
    const common = commonResult(answer, this.#now());
    if (common) return common;
    if (answer.status === 401) return { kind: "failed", code: "401" };
    const code = readErrorCode(answer.body);
    // Our message always has the same form, so an invalid argument can only be the address.
    const isGone = code === "UNREGISTERED" || code === "INVALID_ARGUMENT";
    return { kind: isGone ? "gone" : "failed", code: code ?? String(answer.status) };
  }

  #renew(): Promise<string | PushResult> {
    this.#renewal ??= this.#requestToken().finally(() => {
      this.#renewal = null;
    });
    return this.#renewal;
  }

  async #requestToken(): Promise<string | PushResult> {
    const { email, privateKey } = this.#account;
    const iat = Math.floor(this.#now() / 1000);
    const claims = { iss: email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + HOUR_SECONDS };
    const assertion = await createJwt("RS256", claims, async (data) =>
      crypto.subtle.sign(RSA.name, await importPrivateKey(privateKey), data),
    );
    const grant = { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion };
    const answer = await post(TOKEN_URL, { body: new URLSearchParams(grant) });
    if (!answer) return NO_ANSWER;
    const common = commonResult(answer, this.#now());
    if (common?.kind === "retry") return common;
    const { access_token: value, expires_in: seconds } = readJson(answer.body) ?? {};
    if (typeof value !== "string" || typeof seconds !== "number") {
      return { kind: "failed", code: "NO_ACCESS_TOKEN" };
    }
    this.#tokens.write(CACHE_NAME, { value, expiresAt: this.#now() + seconds * 1000 });
    return value;
  }
}

function importPrivateKey(pem: string): Promise<CryptoKey> {
  const base64 = pem.replace(/-----[^-]+-----|\s/g, "");
  const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", bytes, RSA, false, ["sign"]);
}

function readJson(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? { ...value } : null;
  } catch {
    return null; // Something in between answered instead of Google.
  }
}

/** Takes only the code. The message can quote the address. */
function readErrorCode(body: string): string | null {
  const { error } = readJson(body) ?? {};
  if (typeof error !== "object" || error === null || !("details" in error)) return null;
  const details: unknown[] = Array.isArray(error.details) ? error.details : [];
  for (const detail of details) {
    if (typeof detail !== "object" || detail === null || !("errorCode" in detail)) continue;
    const { errorCode } = detail;
    if (typeof errorCode === "string" && /^[A-Z_]{1,40}$/.test(errorCode)) return errorCode;
  }
  return null;
}
