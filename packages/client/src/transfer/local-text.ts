import { CHUNK_BYTES, chunkCount, ok } from "@sharely/core";
import type { FileSink, FileSource } from "@sharely/platform";
import type { Store } from "../store.ts";

/** Lets a long text in the database travel like a file. Reads must follow the chunks. */
export function textSource(store: Store, itemId: string, size: number): FileSource {
  return {
    name: "",
    mime: "text/plain",
    size,
    modifiedAt: null,
    ref: null,
    async read(offset) {
      const part = await store.readText(itemId, offset / CHUNK_BYTES);
      return part.ok && part.value ? ok(part.value) : { ok: false, error: "missing" };
    },
  };
}

export function textSink(store: Store, itemId: string): FileSink {
  return {
    ref: "",
    async write(offset, bytes) {
      const written = await store.commit((transaction) => {
        if (transaction.item(itemId)) transaction.putText(itemId, offset / CHUNK_BYTES, bytes);
      });
      if (written.ok) return written;
      return { ok: false, error: written.error === "full" ? "full" : "denied" };
    },
    finish: async () => ok(undefined),
    // Removing the item deletes the text with it.
    discard: async () => undefined,
  };
}

export async function readParts(source: FileSource): Promise<Uint8Array<ArrayBuffer> | null> {
  const bytes = new Uint8Array(source.size);
  for (let index = 0; index < chunkCount(source.size); index++) {
    const part = await source.read(index * CHUNK_BYTES, CHUNK_BYTES);
    if (!part.ok) return null;
    bytes.set(part.value, index * CHUNK_BYTES);
  }
  return bytes;
}
