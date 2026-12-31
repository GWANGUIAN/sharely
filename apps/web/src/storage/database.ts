import type { DatabasePort } from "@sharely/platform";
import type { StoreName, WebStore } from "./web-store.ts";

/** What is not bytes was not written by this app, and counts as missing. */
const isBytes = (value: unknown): value is Uint8Array<ArrayBuffer> => value instanceof Uint8Array;

export function createDatabase(
  store: WebStore,
  name: Extract<StoreName, "client" | "preferences">,
): DatabasePort {
  return {
    get: (key) =>
      store.read([name], (transaction) => {
        const request = transaction.objectStore(name).get(key);
        return () => (isBytes(request.result) ? request.result : null);
      }),
    list: (prefix) =>
      store.read([name], (transaction) => {
        const entries = transaction.objectStore(name);
        const range = rangeOf(prefix);
        const keys = entries.getAllKeys(range);
        const values = entries.getAll(range);
        return () =>
          keys.result.flatMap((key, index) => {
            const value: unknown = values.result[index];
            return typeof key === "string" && isBytes(value) ? [[key, value] as const] : [];
          });
      }),
    write: (writes) =>
      store.write([name], (transaction) => {
        const entries = transaction.objectStore(name);
        for (const write of writes) {
          // A copy of exactly these bytes: IndexedDB keeps the whole buffer behind a part of it.
          if (write.type === "put") entries.put(write.value.slice(), write.key);
          else entries.delete(write.key);
        }
        return () => undefined;
      }),
  };
}

/** Every key that starts with `prefix`. IndexedDB compares UTF-16 units, as this does. */
function rangeOf(prefix: string): IDBKeyRange | null {
  if (prefix === "") return null;
  const last = prefix.charCodeAt(prefix.length - 1);
  if (last === 0xffff) return IDBKeyRange.lowerBound(prefix);
  return IDBKeyRange.bound(
    prefix,
    prefix.slice(0, -1) + String.fromCharCode(last + 1),
    false,
    true,
  );
}
