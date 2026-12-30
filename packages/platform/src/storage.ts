import type { Result } from "@sharely/core";

export type StorageError = "unavailable" | "full";

/**
 * Bytes, or a live key object that only a structured-clone store such as IndexedDB can hold. The
 * iPhone web app uses the latter to keep its private keys out of reach of scripts.
 */
export type SecureValue =
  { kind: "bytes"; bytes: Uint8Array<ArrayBuffer> } | { kind: "key"; key: object };

export type SecureStoreError = StorageError | "unsupported-value";

/** Small secrets, kept by the system's own protected storage. */
export interface SecureStorePort {
  readonly accepts: SecureValue["kind"];
  get(name: string): Promise<Result<SecureValue | null, SecureStoreError>>;
  set(name: string, value: SecureValue): Promise<Result<void, SecureStoreError>>;
  delete(name: string): Promise<Result<void, SecureStoreError>>;
}

export type DatabaseWrite =
  { type: "put"; key: string; value: Uint8Array<ArrayBuffer> } | { type: "delete"; key: string };

export interface DatabasePort {
  get(key: string): Promise<Result<Uint8Array<ArrayBuffer> | null, StorageError>>;
  /** Entries whose key starts with `prefix`, in the order of their UTF-16 units, as IndexedDB sorts. */
  list(
    prefix: string,
  ): Promise<Result<readonly (readonly [string, Uint8Array<ArrayBuffer>])[], StorageError>>;
  /**
   * All writes happen or none, in this order. After it returns, the values survive a crash of the app.
   */
  write(writes: readonly DatabaseWrite[]): Promise<Result<void, StorageError>>;
}
