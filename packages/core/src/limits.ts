import { err, ok, type Result } from "./result.ts";

const KIB = 1024;
const MIB = 1024 * KIB;
const GIB = 1024 * MIB;
const HOUR = 60 * 60 * 1000;

/** Part of the format: changing one of these breaks older apps. */
export const INLINE_CIPHERTEXT_BYTES = 64 * KIB;
export const CHUNK_BYTES = 8 * MIB;
export const PAIRING_MS = 2 * 60 * 1000;

/** Defaults. The server may set others. */
export interface Limits {
  fileBytes: number;
  spaceBytes: number;
  totalBytes: number;
  devices: number;
  textMs: number;
  fileMs: number;
}

export const DEFAULT_LIMITS: Limits = {
  fileBytes: 500 * MIB,
  spaceBytes: 2 * GIB,
  totalBytes: 8 * GIB,
  devices: 10,
  textMs: 7 * 24 * HOUR,
  fileMs: 24 * HOUR,
};

/** An empty file still has one chunk, so that its end can be verified. */
export function chunkCount(size: number): number {
  return Math.max(1, Math.ceil(size / CHUNK_BYTES));
}

export function expiryOf(
  item: { createdAt: number; blobId: string | null },
  limits: Limits = DEFAULT_LIMITS,
): number {
  return item.createdAt + (item.blobId === null ? limits.textMs : limits.fileMs);
}

export type QuotaError = "file-too-large" | "space-full" | "server-full";

export function checkUpload(
  size: number,
  used: { space: number; total: number },
  limits: Limits = DEFAULT_LIMITS,
): Result<void, QuotaError> {
  if (size > limits.fileBytes) return err("file-too-large");
  if (used.space + size > limits.spaceBytes) return err("space-full");
  if (used.total + size > limits.totalBytes) return err("server-full");
  return ok(undefined);
}
