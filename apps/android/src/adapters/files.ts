import { err, ok, type Result, safeFileName } from "@sharely/core";
import type { FileError, FilePort, FileSink, FileSource } from "@sharely/platform";
import * as z from "zod/mini";
import { type FileInfo, fileInfo } from "../native/events.ts";
import { type Native, oneOf, run } from "../native/native.ts";

const failureOf = oneOf<FileError>(["missing", "denied", "full"], "denied");

export function sourceOf(native: Native, info: FileInfo): FileSource {
  const { ref } = info;
  return {
    ...info,
    async read(offset, length) {
      const read = await native.call({ do: "file-read", ref, offset, length }, z.null());
      if (!read.ok) return err(failureOf(read.error));
      return ok(read.value.blobs[0] ?? new Uint8Array());
    },
  };
}

/**
 * Received files go to the downloads folder. `whenOwner` resolves once this page may write again:
 * the picker covers the app, so that the native part takes over meanwhile.
 */
export function createFiles(native: Native, whenOwner: () => Promise<void>): FilePort {
  const sinkOf = (ref: string): FileSink => ({
    ref,
    write: (offset, bytes) => run(native, { do: "file-write", ref, offset }, failureOf, [bytes]),
    finish: () => run(native, { do: "file-finish", ref }, failureOf),
    async discard() {
      await run(native, { do: "file-discard", ref }, failureOf);
    },
  });
  return {
    async pick() {
      const picked = await native.call({ do: "pick-files" }, z.array(fileInfo));
      await whenOwner();
      return picked.ok ? picked.value.value.map((info) => sourceOf(native, info)) : [];
    },
    async open(ref) {
      const opened = await native.call({ do: "file-open", ref }, fileInfo);
      return opened.ok ? ok(sourceOf(native, opened.value.value)) : err(failureOf(opened.error));
    },
    async create({ name, mime, size }) {
      const request = { do: "file-create", name: safeFileName(name), mime, size };
      const made = await native.call(request, z.string());
      return made.ok ? ok(sinkOf(made.value.value)) : err(failureOf(made.error));
    },
    async resume(ref): Promise<Result<FileSink, FileError>> {
      const found = await run(native, { do: "file-resume", ref }, failureOf);
      return found.ok ? ok(sinkOf(ref)) : found;
    },
  };
}
