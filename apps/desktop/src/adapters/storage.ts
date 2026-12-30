import { err, ok, type Result } from "@sharely/core";
import type { DatabasePort, DatabaseWrite, SecureStorePort, StorageError } from "@sharely/platform";
import * as z from "zod/mini";
import { type Native, oneOf, run } from "../native/native.ts";

const failureOf = oneOf<StorageError>(["unavailable", "full"], "unavailable");
const data = (body: { do: string } & Record<string, unknown>) => ({ to: "data", body }) as const;

export function createDatabase(native: Native, store: "client" | "preferences"): DatabasePort {
  // Rust answers on several threads. A read must see what was written before it.
  let last: Promise<unknown> = Promise.resolve();
  const inOrder = <Value>(work: () => Promise<Value>): Promise<Value> => {
    const done = last.then(work);
    last = done.catch(() => undefined); // Whoever asked gets the error.
    return done;
  };
  return {
    get: (key) =>
      inOrder(async () => {
        const request = data({ do: "get", store, key });
        const found = await native.call({ ...request, answer: z.boolean() });
        return found.ok ? ok(found.value.blobs[0] ?? null) : err(failureOf(found.error));
      }),
    list: (prefix) =>
      inOrder(async () => {
        const request = data({ do: "list", store, prefix });
        const found = await native.call({ ...request, answer: z.array(z.string()) });
        if (!found.ok) return err(failureOf(found.error));
        const { value: keys, blobs } = found.value;
        return ok(keys.map((key, index) => [key, blobs[index] ?? new Uint8Array()] as const));
      }),
    write(writes) {
      // Read now, because the caller may use its bytes again after this call.
      const request = writeRequest(store, writes);
      return inOrder(() => run(native, request, failureOf));
    },
  };
}

function writeRequest(store: string, writes: readonly DatabaseWrite[]) {
  const names = writes.map(({ type, key }) => ({ type, key }));
  const blobs = writes.flatMap((write) => (write.type === "put" ? [write.value.slice()] : []));
  return { ...data({ do: "write", store, writes: names }), blobs };
}

/** Encrypted for this user account by Windows. */
export function createSecureStore(native: Native): SecureStorePort {
  return {
    accepts: "bytes",
    async get(name) {
      const request = data({ do: "secret-get", name });
      const found = await native.call({ ...request, answer: z.boolean() });
      if (!found.ok) return err(failureOf(found.error));
      const [bytes] = found.value.blobs;
      return ok(bytes ? { kind: "bytes", bytes } : null);
    },
    async set(name, value): Promise<Result<void, StorageError | "unsupported-value">> {
      if (value.kind !== "bytes") return err("unsupported-value");
      const request = data({ do: "secret-set", name });
      return run(native, { ...request, blobs: [value.bytes] }, failureOf);
    },
    delete: (name) => run(native, data({ do: "secret-delete", name }), failureOf),
  };
}
