import { err, ok, type Result } from "@sharely/core";
import type { DatabasePort, SecureStorePort, StorageError } from "@sharely/platform";
import * as z from "zod/mini";
import { type Native, oneOf, run } from "../native/native.ts";

const failureOf = oneOf<StorageError>(["unavailable", "full"], "unavailable");

/** Kotlin answers one request after the other, so a read sees what was written before it. */
export function createDatabase(native: Native, store: "client" | "preferences"): DatabasePort {
  return {
    async get(key) {
      const found = await native.call({ do: "get", store, key }, z.boolean());
      return found.ok ? ok(found.value.blobs[0] ?? null) : err(failureOf(found.error));
    },
    async list(prefix) {
      const found = await native.call({ do: "list", store, prefix }, z.array(z.string()));
      if (!found.ok) return err(failureOf(found.error));
      const { value: keys, blobs } = found.value;
      return ok(keys.map((key, index) => [key, blobs[index] ?? new Uint8Array()] as const));
    },
    write(writes) {
      const names = writes.map(({ type, key }) => ({ type, key }));
      const blobs = writes.flatMap((write) => (write.type === "put" ? [write.value] : []));
      return run(native, { do: "write", store, writes: names }, failureOf, blobs);
    },
  };
}

/** Sealed with a key in the hardware of the phone. */
export function createSecureStore(native: Native): SecureStorePort {
  return {
    accepts: "bytes",
    async get(name) {
      const found = await native.call({ do: "secret-get", name }, z.boolean());
      if (!found.ok) return err(failureOf(found.error));
      const [bytes] = found.value.blobs;
      return ok(bytes ? { kind: "bytes", bytes } : null);
    },
    async set(name, value): Promise<Result<void, StorageError | "unsupported-value">> {
      if (value.kind !== "bytes") return err("unsupported-value");
      return run(native, { do: "secret-set", name }, failureOf, [value.bytes]);
    },
    delete: (name) => run(native, { do: "secret-delete", name }, failureOf),
  };
}
