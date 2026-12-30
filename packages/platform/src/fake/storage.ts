import { err, ok } from "@sharely/core";
import type { DatabasePort, SecureStorePort, SecureValue } from "../storage.ts";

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

/** Copies on the way in and out, as a real database does. */
export function createFakeDatabase(): DatabasePort {
  const entries = new Map<string, Uint8Array>();
  return {
    get: async (key) => ok(entries.get(key)?.slice() ?? null),
    list: async (prefix) =>
      ok(
        [...entries]
          .filter(([key]) => key.startsWith(prefix))
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([key, value]) => [key, value.slice()] as const),
      ),
    async write(writes) {
      for (const write of writes) {
        if (write.type === "put") entries.set(write.key, write.value.slice());
        else entries.delete(write.key);
      }
      return ok(undefined);
    },
  };
}
