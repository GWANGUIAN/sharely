import { CHUNK_BYTES, chunkCount } from "@sharely/core";

/** Nonce (12) and tag (16) around each chunk. */
const SEAL_BYTES = 28;

export const encryptedSize = (size: number) => size + chunkCount(size) * SEAL_BYTES;

export function encryptedChunkSize(size: number, index: number): number {
  const isLast = index === chunkCount(size) - 1;
  return (isLast ? size - index * CHUNK_BYTES : CHUNK_BYTES) + SEAL_BYTES;
}

export const chunkKey = (spaceId: string, blobId: string, index: number) =>
  `${spaceId}/${blobId}/${index}`;

const KEYS_PER_CALL = 1000;

export async function deleteBlobs(
  bucket: R2Bucket,
  spaceId: string,
  blobs: readonly { blobId: string; size: number }[],
): Promise<void> {
  const keys = blobs.flatMap(({ blobId, size }) =>
    Array.from({ length: chunkCount(size) }, (_, index) => chunkKey(spaceId, blobId, index)),
  );
  for (let start = 0; start < keys.length; start += KEYS_PER_CALL) {
    await bucket.delete(keys.slice(start, start + KEYS_PER_CALL));
  }
}
