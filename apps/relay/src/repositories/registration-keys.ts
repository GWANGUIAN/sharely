import { fail, type Outcome } from "../outcome.ts";

/**
 * Creates the space and uses up the key in one statement, so that two requests at the same time
 * cannot share the last use. The same request again gives the same result.
 */
export async function claimSpace(
  db: D1Database,
  keyHash: string,
  spaceId: string,
  now: number,
): Promise<Outcome<void>> {
  const claimed = await db
    .prepare(
      `INSERT INTO spaces (id, registration_key_id, created_at)
       SELECT ?1, k.id, ?2 FROM registration_keys k
       WHERE k.key_hash = ?3 AND k.revoked_at IS NULL
         AND (k.expires_at IS NULL OR k.expires_at > ?2)
         AND (SELECT COUNT(*) FROM spaces s WHERE s.registration_key_id = k.id) < k.max_uses
       ON CONFLICT (id) DO NOTHING`,
    )
    .bind(spaceId, now, keyHash)
    .run();
  if (claimed.meta.changes > 0) return { ok: true, value: undefined };

  const key = await db
    .prepare(
      `SELECT revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?1) AS valid,
         EXISTS (SELECT 1 FROM spaces s WHERE s.id = ?2 AND s.registration_key_id = k.id
                 AND s.deleted_at IS NULL) AS mine
       FROM registration_keys k WHERE k.key_hash = ?3`,
    )
    .bind(now, spaceId, keyHash)
    .first<{ valid: number; mine: number }>();
  if (!key?.valid) return fail("REGISTRATION_KEY_INVALID");
  return key.mine ? { ok: true, value: undefined } : fail("REGISTRATION_KEY_USED");
}
