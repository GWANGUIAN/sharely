import { DEFAULT_LIMITS, type Limits } from "@sharely/core";

export function limitsOf(env: Env): Limits {
  const totalBytes = Number(env.TOTAL_BYTES);
  if (!Number.isSafeInteger(totalBytes)) throw new Error("TOTAL_BYTES is not a number");
  return { ...DEFAULT_LIMITS, totalBytes };
}

/** `http://localhost:*` allows every port. */
export function isAllowedOrigin(env: Env, origin: string): boolean {
  return env.ORIGINS.split(",").some((allowed) =>
    allowed.endsWith(":*")
      ? origin.startsWith(allowed.slice(0, -1)) && /^\d+$/.test(origin.slice(allowed.length - 1))
      : origin === allowed,
  );
}

/** Close codes of both kinds of connection. A device reads the reason from the error before it. */
export const CLOSE = {
  done: 1000,
  tooSlow: 4000,
  replaced: 4001,
  invalid: 4002,
  refused: 4003,
} as const;

export const OPEN_CONNECTION_MS = 5_000;
export const TOKEN_MS = 60 * 60 * 1000;
export const PAIRING_TRIES = 5;
/** How far the clock of a device may be ahead. */
export const CLOCK_SKEW_MS = 60 * 60 * 1000;
export const INBOX_TOKENS = 5;
/** Text waiting in one space. Files are counted apart. */
export const SPACE_DATABASE_BYTES = 100 * 1024 * 1024;
