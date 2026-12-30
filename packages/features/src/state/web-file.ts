import { err, ok } from "@sharely/core";
import type { ClipboardContent, FileSource } from "@sharely/platform";

/** A file that was dropped, pasted or picked in a web page. It cannot be opened after a restart. */
export function sourceOfFile(file: File): FileSource {
  return {
    name: file.name,
    mime: file.type,
    size: file.size,
    modifiedAt: file.lastModified,
    ref: null,
    async read(offset, length) {
      try {
        return ok(new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()));
      } catch (error) {
        const isDenied = error instanceof DOMException && error.name === "NotReadableError";
        return err(isDenied ? "denied" : "missing");
      }
    },
  };
}

const two = (value: number) => String(value).padStart(2, "0");

/** Pictures on the clipboard have no name, so they get the time. */
export function sourceOfImage(
  { mime, bytes }: Extract<ClipboardContent, { kind: "image" }>,
  now: number,
): FileSource {
  const time = new Date(now);
  const day = `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}`;
  const clock = `${two(time.getHours())}.${two(time.getMinutes())}.${two(time.getSeconds())}`;
  const extension = /^image\/([a-z0-9]+)/i.exec(mime)?.[1] ?? "png";
  return {
    name: `${day} ${clock}.${extension === "jpeg" ? "jpg" : extension}`,
    mime,
    size: bytes.length,
    modifiedAt: null,
    ref: null,
    read: async (offset, length) => ok(new Uint8Array(bytes.slice(offset, offset + length))),
  };
}
