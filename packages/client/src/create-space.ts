import { type DeviceKind, err, ok, type Result } from "@sharely/core";
import { createRoster, createSpaceKey, publicKeysOf, sealForAll } from "@sharely/crypto";
import { createId, type ErrorCode, type KeyEnvelope, type SignedRoster } from "@sharely/protocol";
import { createKeys } from "./identity.ts";
import { findMembership, forgetSpace, saveMembership } from "./membership.ts";
import { type ClientPorts, type StorageFailure, storageFailure } from "./ports.ts";
import { KEYS, pendingRecord, read, spaceRecord } from "./records.ts";
import { send } from "./relay-http.ts";

export interface NewDevice {
  name: string;
  kind: DeviceKind;
}

export interface CreateSpaceOptions {
  registrationKey: string;
  device: NewDevice;
}

export type CreateSpaceError =
  | StorageFailure
  /** It may have worked. Trying again is safe and does not need another registration key. */
  | "offline"
  | "key-invalid"
  | "key-used"
  | "too-many-tries"
  | "upgrade-required"
  /** This device is in a space already. */
  | "already-joined"
  | "refused";

const ERRORS: Partial<Record<ErrorCode | "ABORTED" | "OFFLINE", CreateSpaceError>> = {
  OFFLINE: "offline",
  UNAVAILABLE: "offline",
  RATE_LIMITED: "too-many-tries",
  REGISTRATION_KEY_INVALID: "key-invalid",
  REGISTRATION_KEY_USED: "key-used",
  UPGRADE_REQUIRED: "upgrade-required",
};
const MAY_TRY_AGAIN: readonly CreateSpaceError[] = ["offline", "too-many-tries"];

/**
 * Makes a new space with this device in it. The space is saved before the relay hears of it: if the
 * answer gets lost, the next call asks for the same space, with the device name from the first one.
 */
export async function createSpace(
  ports: ClientPorts,
  { registrationKey, device }: CreateSpaceOptions,
): Promise<Result<void, CreateSpaceError>> {
  const found = await findMembership(ports.database);
  if (!found.ok) return found;
  if (found.value === "member") return err("already-joined");
  const space =
    (found.value === "pending" ? await loadPending(ports) : null) ?? (await prepare(ports, device));
  if (!space.ok) return space;

  const body = JSON.stringify({ registrationKey, ...space.value });
  const request = { method: "POST", path: "/v1/spaces", body } as const;
  const created = await send(ports.relay, ports.clock, request);
  if (!created.ok) {
    const error = ERRORS[created.error.code] ?? "refused";
    if (!MAY_TRY_AGAIN.includes(error)) await forgetSpace(ports);
    return err(error);
  }
  const confirmed = await ports.database.write([{ type: "delete", key: KEYS.pending }]);
  return confirmed.ok ? confirmed : err(storageFailure(confirmed.error));
}

interface NewSpace {
  roster: SignedRoster;
  envelopes: readonly KeyEnvelope[];
}

async function prepare(
  ports: ClientPorts,
  { name, kind }: NewDevice,
): Promise<Result<NewSpace, CreateSpaceError>> {
  const now = ports.clock.now();
  const keys = await createKeys(ports.secureStore);
  const device = { deviceId: createId(now), name, kind, ...(await publicKeysOf(keys)) };
  const key = createSpaceKey(createId(now));
  const roster = await createRoster(key, device, keys);
  const envelopes = await sealForAll(roster.roster, key);
  if (!envelopes.ok) return err("refused");
  const saved = await saveMembership(ports, { device, keys, roster, key }, envelopes.value);
  return saved.ok ? ok({ roster: roster.signed, envelopes: envelopes.value }) : saved;
}

async function loadPending({ database }: ClientPorts): Promise<Result<NewSpace, never> | null> {
  const [space, pending] = await Promise.all([
    database.get(KEYS.space),
    database.get(KEYS.pending),
  ]);
  if (!space.ok || !pending.ok || !space.value || !pending.value) return null;
  const saved = read(spaceRecord, space.value);
  const waiting = read(pendingRecord, pending.value);
  if (!saved.ok || !waiting.ok) return null;
  return ok({ roster: saved.value.roster, envelopes: waiting.value.envelopes });
}
