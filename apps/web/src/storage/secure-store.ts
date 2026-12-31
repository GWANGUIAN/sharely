import { err } from "@sharely/core";
import type { SecureStorePort } from "@sharely/platform";
import type { WebStore } from "./web-store.ts";

/** Holds live keys that no script can read, not even this one. It can only use them. */
export function createSecureStore(store: WebStore): SecureStorePort {
  return {
    accepts: "key",
    get: (name) =>
      store.read(["secrets"], (transaction) => {
        const request = transaction.objectStore("secrets").get(name);
        return () => {
          const key: unknown = request.result;
          return typeof key === "object" && key !== null ? { kind: "key", key } : null;
        };
      }),
    async set(name, value) {
      if (value.kind !== "key") return err("unsupported-value");
      return store.write(["secrets"], (transaction) => {
        transaction.objectStore("secrets").put(value.key, name);
        return () => undefined;
      });
    },
    delete: (name) =>
      store.write(["secrets"], (transaction) => {
        transaction.objectStore("secrets").delete(name);
        return () => undefined;
      }),
  };
}
