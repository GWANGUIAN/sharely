export interface Recovery {
  spaceId: string;
  bundle: string;
  anchorRevision: number;
}

export async function putRecovery(db: D1Database, lookupHash: string, recovery: Recovery) {
  await db
    .prepare(
      `INSERT INTO recoveries (space_id, lookup_hash, bundle, anchor_revision)
       VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (space_id) DO UPDATE SET lookup_hash = ?2, bundle = ?3, anchor_revision = ?4`,
    )
    .bind(recovery.spaceId, lookupHash, recovery.bundle, recovery.anchorRevision)
    .run();
}

export function findRecovery(db: D1Database, lookupHash: string): Promise<Recovery | null> {
  return db
    .prepare(
      `SELECT space_id AS spaceId, bundle, anchor_revision AS anchorRevision
       FROM recoveries WHERE lookup_hash = ?`,
    )
    .bind(lookupHash)
    .first<Recovery>();
}

export async function deleteRecovery(db: D1Database, spaceId: string): Promise<void> {
  await db.prepare("DELETE FROM recoveries WHERE space_id = ?").bind(spaceId).run();
}
