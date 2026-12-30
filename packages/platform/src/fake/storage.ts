import { err, ok } from "@sharely/core";
import type { DatabasePort, SecureStorePort, SecureValue, StorageError } from "../storage.ts";

export function createFakeSecureStore(accepts: SecureValue["kind"] = "bytes"): SecureStorePort {
  const values = new Map<string, SecureValue>();
  return {
    accepts,
    get: async (name) => ok(values.get(name) ?? null),
    async set(name, value) {
      if (value.kind !== accepts) return err("unsupported-value");
      values.set(name, value.kind === "bytes" ? { ...value, bytes: value.bytes.slice() } : value);
      return ok(undefined);
    },
    async delete(name) {
      values.delete(name);
      return ok(undefined);
    },
  };
}

export interface FakeDatabase extends DatabasePort {
  /** Every following write fails with this error, until it is null again. */
  failWrites(error: StorageError | null): void;
}

/**
 * Copies on the way in and out, as a real database does. Outlives a restart of the app under test:
 * pass the same one to the next.
 */
export function createFakeDatabase(): FakeDatabase {
  let failure: StorageError | null = null;
  const entries = new Map<string, Uint8Array<ArrayBuffer>>();
  return {
    get: async (key) => ok(entries.get(key)?.slice() ?? null),
    list: async (prefix) =>
      ok(
        [...entries]
          .filter(([key]) => key.startsWith(prefix))
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([key, value]) => [key, value.slice()] as const),
      ),
    failWrites(error) {
      failure = error;
    },
    async write(writes) {
      if (failure) return err(failure);
      for (const write of writes) {
        if (write.type === "put") entries.set(write.key, write.value.slice());
        else entries.delete(write.key);
      }
      return ok(undefined);
    },
  };
}
