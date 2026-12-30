/** Returns false when another connection is using this code right now. */
export async function claimCode(
  db: D1Database,
  code: { codeHash: string; pairingId: string; expiresAt: number },
  now: number,
): Promise<boolean> {
  const { meta } = await db
    .prepare(
      `INSERT INTO pairing_codes (code_hash, pairing_id, expires_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (code_hash) DO UPDATE SET pairing_id = ?2, expires_at = ?3
       WHERE pairing_codes.expires_at <= ?4`,
    )
    .bind(code.codeHash, code.pairingId, code.expiresAt, now)
    .run();
  return meta.changes > 0;
}

export async function findCode(db: D1Database, codeHash: string, now: number) {
  return db
    .prepare("SELECT pairing_id FROM pairing_codes WHERE code_hash = ? AND expires_at > ?")
    .bind(codeHash, now)
    .first<string>("pairing_id");
}

/** `pairingId` keeps a late call from removing the code of the next connection. */
export async function releaseCode(db: D1Database, codeHash: string, pairingId: string) {
  await db
    .prepare("DELETE FROM pairing_codes WHERE code_hash = ? AND pairing_id = ?")
    .bind(codeHash, pairingId)
    .run();
}
