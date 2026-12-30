import { log } from "../log.ts";

/** From here on the log says how full the bucket is. */
const WARN_AT = 0.7;

/** Returns false, and changes nothing, when all spaces together would hold more than `limit`. */
export async function reportStoredBytes(
  db: D1Database,
  spaceId: string,
  bytes: number,
  limit: number,
): Promise<boolean> {
  const update = db
    .prepare(
      `UPDATE spaces SET stored_bytes = ?1
       WHERE id = ?2 AND (?1 <= stored_bytes
         OR (SELECT SUM(stored_bytes) FROM spaces) - stored_bytes + ?1 <= ?3)`,
    )
    .bind(bytes, spaceId, limit);
  const total = db.prepare("SELECT SUM(stored_bytes) AS bytes FROM spaces");
  const [updated, sum] = await db.batch<{ bytes: number }>([update, total]);
  const used = (sum?.results[0]?.bytes ?? 0) / limit;
  if (used >= WARN_AT) log("storage.nearly_full", { percent: Math.round(used * 100) });
  return (updated?.meta.changes ?? 0) > 0;
}

export async function forgetSpace(db: D1Database, spaceId: string, now: number): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM recoveries WHERE space_id = ?").bind(spaceId),
    db
      .prepare("UPDATE spaces SET stored_bytes = 0, deleted_at = ? WHERE id = ?")
      .bind(now, spaceId),
  ]);
}
