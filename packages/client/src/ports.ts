import type {
  ClockPort,
  DatabasePort,
  FilePort,
  LifecyclePort,
  SecureStorePort,
  StorageError,
  TransportPort,
} from "@sharely/platform";

export interface ClientPorts {
  relay: {
    transport: TransportPort;
    /** Host name of the relay. Devices sign it, so that a login works at no other relay. */
    audience: string;
  };
  clock: ClockPort;
  /** From 0 to 1, for the time between attempts. Not for secrets. */
  random: () => number;
  /** Only for the client: leaving the space empties it. */
  database: DatabasePort;
  secureStore: SecureStorePort;
  files: FilePort;
  lifecycle: LifecyclePort;
  /** Something went wrong that no caller is waiting for. Never contains content or keys. */
  onProblem: (problem: Problem) => void;
}

export type Problem =
  /** What arrived could not be saved. The client tries again. */
  | { kind: "storage-failed"; error: StorageError }
  /** A saved entry could not be read, and is ignored. */
  | { kind: "entry-damaged"; key: string }
  | { kind: "item-unreadable"; itemId: string; reason: string }
  /** The device that changed the space key gave this one no usable copy. */
  | { kind: "space-key-missing"; epoch: number }
  | { kind: "relay-error"; code: string }
  /** A mistake in the program. The connection starts over. */
  | { kind: "unexpected"; error: unknown };

export type StorageFailure = "storage-full" | "storage-unavailable";

export const storageFailure = (error: StorageError): StorageFailure =>
  error === "full" ? "storage-full" : "storage-unavailable";
