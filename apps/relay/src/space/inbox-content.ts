import type { Bytes } from "@sharely/protocol";

const EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "application/zip": "zip",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "text/html": "html",
  "text/plain": "txt",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

/** The shortcut sends no name. The time is UTC, because the relay does not know where the person is. */
export function inboxFileName(mime: string, now: number): string {
  const time = new Date(now).toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  const type = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  return `shortcut-${time}.${EXTENSIONS[type] ?? "bin"}`;
}

/** Returns null, without reading the rest, when there is more than `limit`. */
export async function readUpTo(body: ReadableStream<Uint8Array>, limit: number) {
  const parts: Uint8Array[] = [];
  let length = 0;
  for await (const part of body) {
    length += part.length;
    if (length > limit) return null;
    parts.push(part);
  }
  const bytes: Bytes = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}
