import { err, ok, type Result } from "@sharely/core";
import { sourceOfFile } from "@sharely/features";
import type { FileError, FilePort, FileSink, StorageError } from "@sharely/platform";
import * as z from "zod/mini";
import type { WebStore } from "./web-store.ts";

const record = z.object({
  name: z.string(),
  mime: z.string(),
  size: z.number(),
  isFinished: z.boolean(),
});
type FileRecord = z.infer<typeof record>;

export interface WebFiles extends FilePort {
  /** A finished file, for the share sheet. */
  fileOf(ref: string): Promise<Result<File, FileError>>;
  refs(): Promise<readonly string[]>;
  delete(refs: readonly string[]): Promise<void>;
}

const partsOf = (ref: string) => IDBKeyRange.bound([ref, 0], [ref, Number.POSITIVE_INFINITY]);
/** The person cannot do anything about a storage that does not answer, so the file counts as gone. */
const failureOf = (error: StorageError): FileError => (error === "full" ? "full" : "missing");

/**
 * Received files, inside the app, because a web app has no folder of its own on an iPhone. Each part
 * is a value of its own, so that a large file never has to fit in memory.
 */
export function createFiles(store: WebStore, pick: FilePort["pick"]): WebFiles {
  const recordOf = async (ref: string): Promise<FileRecord | null> => {
    const read = await store.read(["files"], (transaction) => {
      const request = transaction.objectStore("files").get(ref);
      return () => record.safeParse(request.result);
    });
    return read.ok && read.value.success ? read.value.data : null;
  };

  const sinkOf = (ref: string, file: FileRecord): FileSink => ({
    ref,
    async write(offset, bytes) {
      const written = await store.write(["files", "parts"], (transaction) => {
        const known = transaction.objectStore("files").getKey(ref);
        // Checked in the same step, or a part could outlive its file.
        known.onsuccess = () => {
          if (known.result === undefined) return;
          transaction.objectStore("parts").put(new Blob([bytes]), [ref, offset]);
        };
        return () => known.result !== undefined;
      });
      if (!written.ok) return err(failureOf(written.error));
      return written.value ? ok(undefined) : err("missing");
    },
    async finish() {
      const finished = await store.write(["files"], (transaction) => {
        transaction.objectStore("files").put({ ...file, isFinished: true }, ref);
        return () => undefined;
      });
      return finished.ok ? finished : err(failureOf(finished.error));
    },
    discard: () => remove([ref]),
  });

  const remove = async (refs: readonly string[]) => {
    // Without an answer the files stay, and the next start of the app tries again.
    await store.write(["files", "parts"], (transaction) => {
      for (const ref of refs) {
        transaction.objectStore("files").delete(ref);
        transaction.objectStore("parts").delete(partsOf(ref));
      }
      return () => undefined;
    });
  };

  const fileOf = async (ref: string): Promise<Result<File, FileError>> => {
    const file = await recordOf(ref);
    if (!file?.isFinished) return err("missing");
    const parts = await store.read(["parts"], (transaction) => {
      const request = transaction.objectStore("parts").getAll(partsOf(ref));
      return (): unknown[] => request.result;
    });
    if (!parts.ok) return err(failureOf(parts.error));
    const blobs = parts.value.filter((part) => part instanceof Blob);
    const whole = new File(blobs, file.name, { type: file.mime });
    return whole.size === file.size ? ok(whole) : err("missing");
  };

  return {
    pick,
    fileOf,
    delete: remove,
    async open(ref) {
      const file = await fileOf(ref);
      return file.ok ? ok({ ...sourceOfFile(file.value), ref, modifiedAt: null }) : file;
    },
    async create({ name, mime, size }) {
      if (!(await hasRoom(size))) return err("full");
      const ref = crypto.randomUUID();
      const file = { name: safeName(name), mime, size, isFinished: false };
      const created = await store.write(["files"], (transaction) => {
        transaction.objectStore("files").add(file, ref);
        return () => undefined;
      });
      return created.ok ? ok(sinkOf(ref, file)) : err(failureOf(created.error));
    },
    async resume(ref) {
      const file = await recordOf(ref);
      return file && !file.isFinished ? ok(sinkOf(ref, file)) : err("missing");
    },
    async refs() {
      const keys = await store.read(["files"], (transaction) => {
        const request = transaction.objectStore("files").getAllKeys();
        return () => request.result.filter((key) => typeof key === "string");
      });
      return keys.ok ? keys.value : [];
    },
  };
}

/** Better to say so now than after most of the file has arrived. */
async function hasRoom(size: number): Promise<boolean> {
  const { quota, usage = 0 } = await navigator.storage.estimate();
  return quota === undefined || size <= quota - usage;
}

/** The name comes from another device, and goes on to the app that gets the file. */
function safeName(name: string): string {
  const safe = name.replace(/[\\/:\p{Cc}]/gu, "_").replace(/^\.+/, "_");
  return safe.trim() || "file";
}
