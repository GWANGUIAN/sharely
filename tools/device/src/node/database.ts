import { DatabaseSync } from "node:sqlite";
import { err, ok, type Result } from "@sharely/core";
import type { DatabasePort, StorageError } from "@sharely/platform";

export interface NodeDatabase extends DatabasePort {
  close(): void;
}

const SQLITE_FULL = 13;
const SETUP = `
  PRAGMA locking_mode = EXCLUSIVE;
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
  CREATE TABLE IF NOT EXISTS entries (key TEXT PRIMARY KEY, value BLOB NOT NULL) WITHOUT ROWID;
`;
const LAST = "\u{10ffff}";

function attempt<Value>(work: () => Value): Result<Value, StorageError> {
  try {
    return ok(work());
  } catch (error) {
    const isFull = error instanceof Error && "errcode" in error && error.errcode === SQLITE_FULL;
    return err(isFull ? "full" : "unavailable");
  }
}

function bytesOf(value: unknown): Uint8Array<ArrayBuffer> {
  if (!(value instanceof Uint8Array)) throw new Error("the database holds something else");
  return new Uint8Array(value);
}

/** Throws when another process has the same device open: two would undo each other's work. */
export function openNodeDatabase(path: string): NodeDatabase {
  const database = new DatabaseSync(path);
  try {
    database.exec(SETUP);
  } catch (error) {
    database.close();
    throw error;
  }
  const get = database.prepare("SELECT value FROM entries WHERE key = ?");
  const list = database.prepare("SELECT key, value FROM entries WHERE key >= ? AND key < ?");
  const put = database.prepare("INSERT OR REPLACE INTO entries (key, value) VALUES (?, ?)");
  const remove = database.prepare("DELETE FROM entries WHERE key = ?");

  return {
    get: async (key) =>
      attempt(() => {
        const row = get.get(key);
        return row ? bytesOf(row.value) : null;
      }),
    list: async (prefix) =>
      attempt(() =>
        list
          .all(prefix, prefix + LAST)
          .map((row) => [String(row.key), bytesOf(row.value)] as const)
          // SQLite sorts by code point, which differs for characters outside the basic plane.
          .sort(([a], [b]) => (a < b ? -1 : 1)),
      ),
    write: async (writes) =>
      attempt(() => {
        database.exec("BEGIN");
        try {
          for (const write of writes) {
            if (write.type === "put") put.run(write.key, write.value);
            else remove.run(write.key);
          }
          database.exec("COMMIT");
        } catch (error) {
          if (database.isTransaction) database.exec("ROLLBACK");
          throw error;
        }
      }),
    close: () => database.close(),
  };
}
