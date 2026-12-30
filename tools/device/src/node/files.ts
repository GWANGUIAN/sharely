import { type FileHandle, open, rename, rm, stat } from "node:fs/promises";
import { basename, extname, join, parse } from "node:path";
import { err, ok, type Result, safeFileName } from "@sharely/core";
import type { FileError, FilePort, FileSink } from "@sharely/platform";
import { codeOf } from "./errors.ts";

const MIME: Record<string, string> = {
  ".gif": "image/gif",
  ".jpg": "image/jpeg",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".txt": "text/plain",
  ".webp": "image/webp",
  ".zip": "application/zip",
};
const ERRORS: Record<string, FileError> = { ENOENT: "missing", ENOSPC: "full" };

async function attempt<Value>(work: () => Promise<Value>): Promise<Result<Value, FileError>> {
  try {
    return ok(await work());
  } catch (error) {
    return err(ERRORS[codeOf(error) ?? ""] ?? "denied");
  }
}

async function using<Value>(
  path: string,
  flags: string,
  work: (file: FileHandle) => Promise<Value>,
): Promise<Value> {
  const file = await open(path, flags);
  try {
    return await work(file);
  } finally {
    await file.close();
  }
}

const partOf = (ref: string) => `${ref}.sharely-part`;

function sinkOf(ref: string): FileSink {
  return {
    ref,
    write: (offset, bytes) =>
      attempt(() =>
        using(partOf(ref), "r+", async (file) => {
          let written = 0;
          while (written < bytes.length) {
            const left = bytes.length - written;
            written += (await file.write(bytes, written, left, offset + written)).bytesWritten;
          }
          await file.datasync();
        }),
      ),
    finish: () => attempt(() => rename(partOf(ref), ref)),
    async discard() {
      await attempt(async () => {
        await rm(partOf(ref)); // Fails for a finished file, which stays.
        await rm(ref, { force: true });
      });
    },
  };
}

/**
 * Received files go to `folder`. An empty file holds the name until the content is complete, so
 * that `ref` is the same before and after.
 */
export function createNodeFiles(folder: string): FilePort {
  const claim = async (name: string): Promise<string> => {
    const { name: stem, ext } = parse(name);
    for (let count = 1; ; count++) {
      const path = join(folder, count === 1 ? name : `${stem} (${count})${ext}`);
      try {
        await using(path, "wx", async () => undefined);
        return path;
      } catch (error) {
        if (codeOf(error) !== "EEXIST") throw error;
      }
    }
  };
  return {
    pick: async () => [],
    open: (ref) =>
      attempt(async () => {
        const { size, mtimeMs } = await stat(ref);
        return {
          name: basename(ref),
          mime: MIME[extname(ref).toLowerCase()] ?? "application/octet-stream",
          size,
          modifiedAt: mtimeMs,
          ref,
          read: (offset: number, length: number) =>
            attempt(() =>
              using(ref, "r", async (file) => {
                const bytes = new Uint8Array(length);
                let filled = 0;
                while (filled < length) {
                  const rest = length - filled;
                  const { bytesRead } = await file.read(bytes, filled, rest, offset + filled);
                  if (bytesRead === 0) break; // The file became shorter.
                  filled += bytesRead;
                }
                return bytes.subarray(0, filled);
              }),
            ),
        };
      }),
    create: ({ name }) =>
      attempt(async () => {
        const ref = await claim(safeFileName(name));
        await using(partOf(ref), "w", async () => undefined);
        return sinkOf(ref);
      }),
    resume: (ref) =>
      attempt(async () => {
        await stat(partOf(ref));
        return sinkOf(ref);
      }),
  };
}
