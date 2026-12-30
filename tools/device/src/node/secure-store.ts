import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { err, ok, type Result } from "@sharely/core";
import type { SecureStoreError, SecureStorePort } from "@sharely/platform";
import { codeOf } from "./errors.ts";

async function attempt<Value>(
  work: () => Promise<Value>,
): Promise<Result<Value, SecureStoreError>> {
  try {
    return ok(await work());
  } catch (error) {
    return err(codeOf(error) === "ENOSPC" ? "full" : "unavailable");
  }
}

/**
 * Plain files that only this user can read. Good enough for a virtual device with test content, and
 * for nothing else: real apps use the protected storage of the system.
 */
export function createFileSecureStore(folder: string): SecureStorePort {
  const pathOf = (name: string) => join(folder, `${encodeURIComponent(name)}.key`);
  return {
    accepts: "bytes",
    get: (name) =>
      attempt(async () => {
        try {
          return { kind: "bytes", bytes: new Uint8Array(await readFile(pathOf(name))) } as const;
        } catch (error) {
          if (codeOf(error) === "ENOENT") return null;
          throw error;
        }
      }),
    async set(name, value) {
      if (value.kind !== "bytes") return err("unsupported-value");
      return attempt(async () => {
        const unfinished = `${pathOf(name)}.new`;
        await writeFile(unfinished, value.bytes, { mode: 0o600, flush: true });
        await rename(unfinished, pathOf(name));
      });
    },
    delete: (name) => attempt(() => rm(pathOf(name), { force: true })),
  };
}
