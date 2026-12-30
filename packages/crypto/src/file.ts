import { CHUNK_BYTES, chunkCount, err, type Result } from "@sharely/core";
import {
  type Bytes,
  chunkBytes,
  type FileReference,
  fromBase64Url,
  toBase64Url,
} from "@sharely/protocol";
import {
  type DecryptError,
  decrypt,
  encrypt,
  KEY_BYTES,
  type RandomBytes,
  randomBytes,
} from "./primitives.ts";

/** Makes the key of a new file. The result travels inside the item's ciphertext. */
export function createFile(size: number, random: RandomBytes = randomBytes): FileReference {
  return { key: toBase64Url(random(KEY_BYTES)), size, chunks: chunkCount(size) };
}

const plainLength = (file: FileReference, index: number) =>
  index === file.chunks - 1 ? file.size - index * CHUNK_BYTES : CHUNK_BYTES;

const isChunkOf = (file: FileReference, index: number) =>
  Number.isInteger(index) && index >= 0 && index < file.chunks;

export async function sealChunk(
  file: FileReference,
  blobId: string,
  index: number,
  plaintext: Bytes,
  random: RandomBytes = randomBytes,
): Promise<Result<Bytes, "wrong-size" | "invalid-key">> {
  const key = fromBase64Url(file.key);
  if (key?.length !== KEY_BYTES) return err("invalid-key");
  // The file changed after `createFile`, or the caller cut it wrongly.
  if (!isChunkOf(file, index) || plaintext.length !== plainLength(file, index)) {
    return err("wrong-size");
  }
  const bound = chunkBytes(blobId, index, index === file.chunks - 1);
  return { ok: true, value: await encrypt(key, plaintext, bound, random) };
}

/** The file is complete once every index below `file.chunks` has been opened. */
export async function openChunk(
  file: FileReference,
  blobId: string,
  index: number,
  ciphertext: Bytes,
): Promise<Result<Bytes, DecryptError>> {
  const key = fromBase64Url(file.key);
  if (key?.length !== KEY_BYTES || !isChunkOf(file, index)) return err("decrypt-failed");
  const bound = chunkBytes(blobId, index, index === file.chunks - 1);
  const plaintext = await decrypt(key, ciphertext, bound);
  if (plaintext.ok && plaintext.value.length !== plainLength(file, index)) {
    return err("decrypt-failed");
  }
  return plaintext;
}
