import type { Device, Result } from "@sharely/core";
import { err, ok } from "@sharely/core";
import type { DeviceKeys, SpaceKey, VerifiedRoster } from "@sharely/crypto";
import type { DatabasePort, DatabaseWrite, SecureStoreError } from "@sharely/platform";
import type { KeyEnvelope } from "@sharely/protocol";
import { createEpoch } from "./epochs.ts";
import { deleteKeys, saveKeys } from "./identity.ts";
import { type ClientPorts, type StorageFailure, storageFailure } from "./ports.ts";
import { KEYS, write } from "./records.ts";

export interface Membership {
  device: Device;
  keys: DeviceKeys;
  roster: VerifiedRoster;
  key: SpaceKey;
}

type Ports = Pick<ClientPorts, "database" | "secureStore">;

export const failureOf = (error: SecureStoreError): StorageFailure =>
  storageFailure(error === "full" ? "full" : "unavailable");

/** Whether this device is in a space already. `pending` while the relay has not confirmed it. */
export async function findMembership(
  database: DatabasePort,
): Promise<Result<"none" | "pending" | "member", StorageFailure>> {
  const [space, pending] = await Promise.all([
    database.get(KEYS.space),
    database.get(KEYS.pending),
  ]);
  if (!space.ok) return err(storageFailure(space.error));
  if (!pending.ok) return err(storageFailure(pending.error));
  if (space.value === null) return ok("none");
  return ok(pending.value === null ? "member" : "pending");
}

/** Makes this device part of a space for good. `envelopes` are kept until the relay knows it too. */
export async function saveMembership(
  { database, secureStore }: Ports,
  { device, keys, roster, key }: Membership,
  envelopes: readonly KeyEnvelope[] | null,
): Promise<Result<void, StorageFailure>> {
  const epoch = await createEpoch(key, roster.roster, device);
  if (!epoch.ok) return err("storage-unavailable");
  const { key: _, ...record } = epoch.value;
  const space = { deviceId: device.deviceId, roster: roster.signed };
  const entries: [string, unknown][] = [
    [KEYS.space, space],
    [KEYS.epoch(key.epoch), record],
  ];
  if (envelopes) entries.push([KEYS.pending, { envelopes }]);
  // The keys first: without them, the rest would look like a damaged space.
  const savedKeys = await saveKeys(secureStore, keys);
  if (!savedKeys.ok) return err(failureOf(savedKeys.error));
  const writes = entries.map(
    ([name, value]): DatabaseWrite => ({ type: "put", key: name, value: write(value) }),
  );
  const saved = await database.write(writes);
  return saved.ok ? saved : err(storageFailure(saved.error));
}

/** Deletes everything about the space from this device. Received files stay. */
export async function forgetSpace({
  database,
  secureStore,
}: Ports): Promise<Result<void, StorageFailure>> {
  const entries = await database.list("");
  if (!entries.ok) return err(storageFailure(entries.error));
  const cleared = await database.write(entries.value.map(([key]) => ({ type: "delete", key })));
  if (!cleared.ok) return err(storageFailure(cleared.error));
  const deleted = await deleteKeys(secureStore);
  return deleted.ok ? deleted : err(failureOf(deleted.error));
}
