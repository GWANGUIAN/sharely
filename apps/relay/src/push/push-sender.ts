import type { PushMessage } from "@sharely/protocol";

export interface PushOptions {
  /** After this the push is worth nothing, and the service drops it. */
  ttlSeconds: number;
}

/** `code` is a status or an error code of the service. It never holds what the service quoted. */
export type PushResult =
  | { kind: "sent" }
  /** The address will never work again. */
  | { kind: "gone"; code: string }
  /** `afterMs` when the service said how long to wait. */
  | { kind: "retry"; code: string; afterMs?: number }
  /** Trying again would not help, but the address may be fine. */
  | { kind: "failed"; code: string };

/** One way to wake a device that is not connected. */
export interface PushSender<Address> {
  send(address: Address, message: PushMessage, options: PushOptions): Promise<PushResult>;
}

/** Signing costs CPU time, and the services want tokens to be used for as long as they last. */
export interface TokenCache {
  read(name: string): CachedToken | null;
  write(name: string, token: CachedToken): void;
}
export interface CachedToken {
  value: string;
  expiresAt: number;
}

const REQUEST_MS = 10_000;
const BUSY_MS = 60_000;

export interface Answer {
  status: number;
  retryAfter: string | null;
  body: string;
}

/** Null when the service did not answer. Never follows a redirect to another address. */
export async function post(url: string, init: RequestInit): Promise<Answer | null> {
  // Not `AbortSignal.timeout`: its timer runs on after the answer and keeps the object from sleeping.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_MS);
  try {
    const { signal } = controller;
    const response = await fetch(url, { ...init, method: "POST", redirect: "manual", signal });
    const { status, headers } = response;
    return { status, retryAfter: headers.get("Retry-After"), body: await response.text() };
  } catch {
    return null; // A timeout or a broken connection. The caller tries again later.
  } finally {
    clearTimeout(timer);
  }
}

/** Null for anything but a JSON object. */
export function readJson(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? { ...value } : null;
  } catch {
    return null; // Something in between answered instead of Google.
  }
}

export const NO_ANSWER: PushResult = { kind: "retry", code: "NO_ANSWER" };

/** For what every service means the same way. Null when the status needs a closer look. */
export function commonResult({ status, retryAfter }: Answer, now: number): PushResult | null {
  if (status >= 200 && status < 300) return { kind: "sent" };
  if (status !== 429 && status < 500) return null;
  const afterMs = readRetryAfter(retryAfter, now) ?? (status === 429 ? BUSY_MS : null);
  return { kind: "retry", code: String(status), ...(afterMs === null ? {} : { afterMs }) };
}

/** Either seconds or a date. */
function readRetryAfter(header: string | null, now: number): number | null {
  if (!header) return null;
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now;
  return Number.isFinite(ms) ? Math.max(0, ms) : null;
}
