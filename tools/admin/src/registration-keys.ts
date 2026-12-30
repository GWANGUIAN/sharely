import { createHmac, randomBytes, randomInt } from "node:crypto";
import { CODE_ALPHABET, formatCode, parseCode, REGISTRATION_KEY } from "@sharely/core";
import type { Query } from "./cloudflare.ts";

const DAY = 24 * 60 * 60 * 1000;

export interface KeyRow {
  id: string;
  memo: string;
  max_uses: number;
  used: number;
  created_at: number;
  expires_at: number | null;
  revoked_at: number | null;
}

/** The same as `hmac` in apps/relay/src/security/hash.ts. Both have a test with the same values. */
export function hashKey(pepper: string, key: string): string {
  const body = parseCode(REGISTRATION_KEY, key);
  if (body === null) throw new Error("this is not a registration key");
  return createHmac("sha256", pepper).update(body).digest("base64url");
}

export interface NewKey {
  memo: string;
  uses: number;
  days: number | null;
}

/** Returns the key itself, which is not stored anywhere. */
export async function createKey(
  query: Query,
  pepper: string,
  { memo, uses, days }: NewKey,
  now = Date.now(),
): Promise<{ id: string; key: string }> {
  if (!Number.isInteger(uses) || uses < 1) throw new Error("--uses must be 1 or more");
  if (days !== null && !(days > 0)) throw new Error("--days must be more than 0");
  const letter = () => CODE_ALPHABET.charAt(randomInt(CODE_ALPHABET.length));
  const key = formatCode(
    REGISTRATION_KEY,
    Array.from({ length: REGISTRATION_KEY.length }, letter).join(""),
  );
  const id = randomBytes(4).toString("hex");
  await query(
    `INSERT INTO registration_keys (id, key_hash, memo, max_uses, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    id,
    hashKey(pepper, key),
    memo,
    uses,
    now,
    days === null ? null : now + days * DAY,
  );
  return { id, key };
}

export const listKeys = (query: Query) =>
  query<KeyRow>(
    `SELECT id, memo, max_uses, created_at, expires_at, revoked_at,
       (SELECT COUNT(*) FROM spaces s WHERE s.registration_key_id = k.id) AS used
     FROM registration_keys k ORDER BY created_at`,
  );

export function statusOf(key: KeyRow, now = Date.now()): string {
  if (key.revoked_at !== null) return "revoked";
  if (key.expires_at !== null && key.expires_at <= now) return "expired";
  return key.used >= key.max_uses ? "used" : "active";
}

/** Spaces that were already created with it stay. */
export async function revokeKey(query: Query, id: string, now = Date.now()): Promise<boolean> {
  const rows = await query(
    `UPDATE registration_keys SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? RETURNING id`,
    now,
    id,
  );
  return rows.length > 0;
}

export async function readUsage(query: Query): Promise<{ spaces: number; bytes: number }> {
  const [usage] = await query<{ spaces: number; bytes: number }>(
    `SELECT COUNT(*) AS spaces, COALESCE(SUM(stored_bytes), 0) AS bytes
     FROM spaces WHERE deleted_at IS NULL`,
  );
  return usage ?? { spaces: 0, bytes: 0 };
}
