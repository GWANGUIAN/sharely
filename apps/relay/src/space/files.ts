import { CHUNK_BYTES, checkUpload, chunkCount, type QuotaError } from "@sharely/core";
import type { BlobResponse, CreateBlobRequest, ErrorCode } from "@sharely/protocol";
import { chunkKey, deleteBlobs, encryptedChunkSize } from "../blob-storage.ts";
import { fail, type Outcome } from "../outcome.ts";
import { reportStoredBytes } from "../repositories/spaces.ts";
import type { SpaceContext } from "./context.ts";
import type { Blob } from "./store.ts";

const QUOTA_ERRORS = {
  "file-too-large": "FILE_TOO_LARGE",
  "space-full": "QUOTA_EXCEEDED",
  "server-full": "QUOTA_EXCEEDED",
} as const satisfies Record<QuotaError, ErrorCode>;

const describe = ({ size, received }: Blob): BlobResponse => ({
  size,
  chunks: chunkCount(size),
  received,
});

/** Keeps the list of the files of one space. The chunks themselves never pass through here. */
export class SpaceFiles {
  readonly #space: SpaceContext;
  /** Reports go out one after another, so that an older one never overwrites a newer one. */
  #reports: Promise<unknown> = Promise.resolve();

  constructor(space: SpaceContext) {
    this.#space = space;
  }

  async start(
    uploaderId: string | null,
    { blobId, size }: CreateBlobRequest,
  ): Promise<Outcome<BlobResponse>> {
    const { store, limits, now, wakeAt } = this.#space;
    const known = store.findBlob(blobId);
    if (known) {
      const isSame = known.uploaderId === uploaderId && known.size === size;
      return isSame ? { ok: true, value: describe(known) } : fail("INVALID_MESSAGE");
    }
    // D1 checks the total below. Only it knows the other spaces.
    const allowed = checkUpload(size, { space: store.storedBytes(), total: 0 }, limits);
    if (!allowed.ok) return fail(QUOTA_ERRORS[allowed.error], { ref: blobId });
    const purgeAt = now() + limits.fileMs;
    const blob = { blobId, uploaderId, size, received: [], itemId: null, purgeAt };
    store.addBlob(blob);
    if (!(await this.reportUsage())) {
      store.removeBlob(blobId);
      return fail("QUOTA_EXCEEDED", { ref: blobId });
    }
    wakeAt(purgeAt);
    return { ok: true, value: describe(blob) };
  }

  /** Files of other devices are none of the uploader's business until an item names them. */
  #uploading(deviceId: string | null, blobId: string): Blob | null {
    const blob = this.#space.store.findBlob(blobId);
    const isOpen = blob?.uploaderId === deviceId && blob.itemId === null;
    return isOpen && blob.purgeAt > this.#space.now() ? blob : null;
  }

  status(deviceId: string, blobId: string): Outcome<BlobResponse> {
    const blob = this.#uploading(deviceId, blobId);
    return blob ? { ok: true, value: describe(blob) } : fail("BLOB_NOT_FOUND");
  }

  /** The exact size that this chunk must have. */
  expectChunk(deviceId: string, blobId: string, index: number): Outcome<number> {
    const blob = this.#uploading(deviceId, blobId);
    if (!blob || index >= chunkCount(blob.size)) return fail("BLOB_NOT_FOUND");
    return { ok: true, value: encryptedChunkSize(blob.size, index) };
  }

  /** False when the upload ended meanwhile. The caller then deletes the chunk again. */
  confirmChunk(deviceId: string | null, blobId: string, index: number): boolean {
    const blob = this.#uploading(deviceId, blobId);
    if (!blob) return false;
    this.#space.store.addChunk(blob, index);
    return true;
  }

  allowDownload(blobId: string, index: number): Outcome<void> {
    const blob = this.#space.store.findBlob(blobId);
    const exists = blob?.itemId && blob.purgeAt > this.#space.now();
    return exists && index < chunkCount(blob.size)
      ? { ok: true, value: undefined }
      : fail("BLOB_NOT_FOUND");
  }

  cancel(deviceId: string | null, blobId: string) {
    if (!this.#uploading(deviceId, blobId)) return;
    this.#space.store.expireBlob(blobId);
    this.#space.wakeAt(this.#space.now());
  }

  /** For content that the relay sealed itself. It always fits in one chunk. */
  async storeSealed(spaceId: string, blobId: string, size: number, chunk: Uint8Array) {
    if (size > CHUNK_BYTES) throw new Error("sealed content is larger than a chunk");
    const started = await this.start(null, { blobId, size });
    if (!started.ok) return started;
    await this.#space.env.BLOBS.put(chunkKey(spaceId, blobId, 0), chunk);
    return this.confirmChunk(null, blobId, 0) ? started : fail("UNAVAILABLE");
  }

  /** Deletes what expired or was received by everyone. */
  async purge(spaceId: string, now: number) {
    const { store, env } = this.#space;
    const expired = store.blobs().filter(({ purgeAt }) => purgeAt <= now);
    if (expired.length === 0) return;
    await deleteBlobs(env.BLOBS, spaceId, expired);
    for (const { blobId } of expired) store.removeBlob(blobId);
    await this.reportUsage();
  }

  /** Absolute numbers, so that a lost report is corrected by the next one. */
  reportUsage(): Promise<boolean> {
    const { store, env, limits } = this.#space;
    const report = this.#reports.then(() =>
      reportStoredBytes(
        env.DB,
        String(store.getState("space_id")),
        store.storedBytes(),
        limits.totalBytes,
      ),
    );
    this.#reports = report.catch(() => undefined); // `report` itself still fails for the caller.
    return report;
  }
}
