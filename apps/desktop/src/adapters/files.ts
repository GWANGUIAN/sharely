import { err, ok, type Result, safeFileName } from "@sharely/core";
import type { FileError, FilePort, FileSink, FileSource } from "@sharely/platform";
import * as z from "zod/mini";
import { type FileInfo, fileInfo } from "../native/events.ts";
import { type Native, nothing, oneOf, run, system } from "../native/native.ts";

const failureOf = oneOf<FileError>(["missing", "denied", "full"], "denied");
const data = (body: { do: string } & Record<string, unknown>) => ({ to: "data", body }) as const;

export function sourceOf(native: Native, info: FileInfo): FileSource {
  const { ref } = info;
  return {
    ...info,
    async read(offset, length) {
      const request = data({ do: "file-read", ref, offset, length });
      const read = await native.call({ ...request, answer: nothing });
      if (!read.ok) return err(failureOf(read.error));
      return ok(read.value.blobs[0] ?? new Uint8Array());
    },
  };
}

/** Received files go to the downloads folder. */
export function createFiles(native: Native): FilePort {
  const sinkOf = (ref: string): FileSink => ({
    ref,
    write: (offset, bytes) =>
      run(native, { ...data({ do: "file-write", ref, offset }), blobs: [bytes] }, failureOf),
    finish: () => run(native, data({ do: "file-finish", ref }), failureOf),
    async discard() {
      await run(native, data({ do: "file-discard", ref }), failureOf);
    },
  });
  return {
    async pick() {
      const request = system({ do: "pick-files" });
      const picked = await native.call({ ...request, answer: z.array(fileInfo) });
      return picked.ok ? picked.value.value.map((info) => sourceOf(native, info)) : [];
    },
    async open(ref) {
      const opened = await native.call({ ...data({ do: "file-open", ref }), answer: fileInfo });
      return opened.ok ? ok(sourceOf(native, opened.value.value)) : err(failureOf(opened.error));
    },
    async create({ name, size }) {
      const request = data({ do: "file-create", name: safeFileName(name), size });
      const made = await native.call({ ...request, answer: z.string() });
      return made.ok ? ok(sinkOf(made.value.value)) : err(failureOf(made.error));
    },
    async resume(ref): Promise<Result<FileSink, FileError>> {
      const found = await run(native, data({ do: "file-resume", ref }), failureOf);
      return found.ok ? ok(sinkOf(ref)) : found;
    },
  };
}
