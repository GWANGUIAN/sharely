import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { ClientPorts } from "@sharely/client";
import { systemClock } from "@sharely/platform";
import { openNodeDatabase } from "./node/database.ts";
import { createNodeFiles } from "./node/files.ts";
import { createNodeLifecycle } from "./node/lifecycle.ts";
import { createFileSecureStore } from "./node/secure-store.ts";

export interface LocalDevice {
  ports: ClientPorts;
  /** Where received files go. */
  received: string;
  close(): void;
}

/** Everything that one virtual device keeps is in `folder`. */
export function openDevice(
  folder: string,
  relay: ClientPorts["relay"],
  onProblem: ClientPorts["onProblem"],
): LocalDevice {
  const received = join(folder, "received");
  mkdirSync(received, { recursive: true, mode: 0o700 });
  const database = openNodeDatabase(join(folder, "device.sqlite"));
  const ports = {
    relay,
    clock: systemClock,
    random: Math.random,
    database,
    secureStore: createFileSecureStore(folder),
    files: createNodeFiles(received),
    lifecycle: createNodeLifecycle(),
    onProblem,
  };
  return { ports, received, close: () => database.close() };
}
