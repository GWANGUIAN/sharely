import { err, ok, type Result } from "@sharely/core";
import type { ClipboardContent, ClipboardSnapshot } from "@sharely/platform";
import * as z from "zod/mini";
import { fileInfo } from "../native/events.ts";
import type { Native, NativeAnswer } from "../native/native.ts";
import { sourceOf } from "./files.ts";

export const snapshot = z.object({
  content: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("text") }),
    z.object({ kind: z.literal("image"), mime: z.string() }),
    z.object({ kind: z.literal("files"), files: z.readonly(z.array(fileInfo)) }),
  ]),
  isProtected: z.boolean(),
});

/** Text and pictures travel as bytes next to the answer. */
export function readSnapshot(
  native: Native,
  { value, blobs }: NativeAnswer<z.infer<typeof snapshot>>,
): ClipboardSnapshot {
  const { content, isProtected } = value;
  const [bytes = new Uint8Array()] = blobs;
  switch (content.kind) {
    case "text":
      return { content: { kind: "text", text: new TextDecoder().decode(bytes) }, isProtected };
    case "image":
      return { content: { ...content, bytes }, isProtected };
    case "files": {
      const files = content.files.map((info) => sourceOf(native, info));
      return { content: { kind: "files", files }, isProtected };
    }
  }
}

/** Fails for a file that has no place on this computer. */
export function contentRequest(
  content: ClipboardContent,
): Result<{ content: Record<string, unknown>; blobs: Uint8Array<ArrayBuffer>[] }, "unsupported"> {
  switch (content.kind) {
    case "text":
      return ok({ content: { kind: "text" }, blobs: [new TextEncoder().encode(content.text)] });
    case "image": {
      const { mime, bytes } = content;
      return ok({ content: { kind: "image", mime }, blobs: [new Uint8Array(bytes)] });
    }
    case "files": {
      const refs = content.files.flatMap(({ ref }) => ref ?? []);
      if (refs.length < content.files.length) return err("unsupported");
      return ok({ content: { kind: "files", refs }, blobs: [] });
    }
  }
}
