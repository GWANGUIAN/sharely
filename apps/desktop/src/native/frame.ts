/** What travels to and from Rust: JSON with raw bytes behind it. See `src-tauri/src/frame.rs`. */
export interface Frame {
  body: unknown;
  blobs: readonly Uint8Array<ArrayBuffer>[];
}

const LENGTH = 4;

export function encodeFrame({ body, blobs }: Frame): Uint8Array<ArrayBuffer> {
  const lengths = blobs.map(({ length }) => length);
  const head = new TextEncoder().encode(JSON.stringify({ blobs: lengths, body }));
  const total = lengths.reduce((sum, length) => sum + length, LENGTH + head.length);
  const bytes = new Uint8Array(total);
  new DataView(bytes.buffer).setUint32(0, head.length, true);
  bytes.set(head, LENGTH);
  let offset = LENGTH + head.length;
  for (const blob of blobs) {
    bytes.set(blob, offset);
    offset += blob.length;
  }
  return bytes;
}

/** Null when it is not a whole frame. */
export function decodeFrame(bytes: Uint8Array<ArrayBuffer>): Frame | null {
  if (bytes.length < LENGTH) return null;
  const { buffer, byteOffset } = bytes;
  const headLength = new DataView(buffer, byteOffset).getUint32(0, true);
  const head = headOf(bytes.subarray(LENGTH, LENGTH + headLength));
  if (!head) return null;
  let offset = LENGTH + headLength;
  const blobs = head.blobs.map((length) => {
    offset += length;
    // Its own copy, so that a small one does not keep a large answer in memory.
    return bytes.slice(offset - length, offset);
  });
  return offset === bytes.length ? { body: head.body, blobs } : null;
}

function headOf(bytes: Uint8Array): { blobs: number[]; body: unknown } | null {
  try {
    const head: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof head !== "object" || head === null) return null;
    if (!("blobs" in head && "body" in head && Array.isArray(head.blobs))) return null;
    const { blobs, body } = head;
    const isLength = (length: unknown): length is number =>
      typeof length === "number" && Number.isSafeInteger(length) && length >= 0;
    return blobs.every(isLength) ? { blobs, body } : null;
  } catch {
    return null; // Not JSON, so not from the program.
  }
}
