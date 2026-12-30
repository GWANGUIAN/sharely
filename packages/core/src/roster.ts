import type { Device } from "./device.ts";
import { DEFAULT_LIMITS } from "./limits.ts";
import { err, ok, type Result } from "./result.ts";

/** Signer of a roster made with the recovery code. No device can have this ID. */
export const RECOVERY_SIGNER = "recovery";

export interface RecoveryKeys {
  signKey: string;
  agreeKey: string;
}

/** Key pair that the relay seals content from the iPhone shortcut with. */
export interface Inbox {
  publicKey: string;
  /** Encrypted under the space key, so only devices of the space can use it. */
  wrappedPrivateKey: string;
}

/** The signed list of devices in a space. Only this list decides who gets the space key. */
export interface Roster {
  spaceId: string;
  /** Starts at 1 and grows by one with each change. */
  revision: number;
  /** Hash of the roster before this one. */
  previous: string | null;
  epoch: number;
  /** Tells whether a received space key is the one the signer meant. */
  keyCheck: string;
  devices: readonly Device[];
  recovery: RecoveryKeys | null;
  /** Null while the shortcut is off. */
  inbox: Inbox | null;
  /** A device ID or `RECOVERY_SIGNER`. */
  signerId: string;
}

export type RosterError =
  | "wrong-space"
  | "wrong-revision"
  | "unknown-signer"
  | "signer-removed"
  | "invalid-devices"
  | "device-keys-changed"
  | "wrong-epoch"
  | "key-not-rotated"
  | "key-check-mismatch"
  | "inbox-not-rotated";

const sameKeys = (a: RecoveryKeys, b: RecoveryKeys) =>
  a.signKey === b.signKey && a.agreeKey === b.agreeKey;

function hasValidDevices(roster: Roster, maxDevices: number): boolean {
  const { devices, recovery, inbox } = roster;
  if (devices.length === 0 || devices.length > maxDevices) return false;
  if (devices.some(({ deviceId }) => deviceId === RECOVERY_SIGNER)) return false;
  const ids = new Set(devices.map(({ deviceId }) => deviceId));
  const holders = recovery ? [...devices, recovery] : devices;
  const keys = holders.flatMap(({ signKey, agreeKey }) => [signKey, agreeKey]);
  if (inbox) keys.push(inbox.publicKey);
  return ids.size === devices.length && new Set(keys).size === keys.length;
}

/** Checks the first roster of a space. The caller still has to check the signature. */
export function checkFirstRoster(
  roster: Roster,
  maxDevices = DEFAULT_LIMITS.devices,
): Result<void, RosterError> {
  if (roster.revision !== 1 || roster.previous !== null) return err("wrong-revision");
  if (roster.epoch !== 1) return err("wrong-epoch");
  if (!hasValidDevices(roster, maxDevices)) return err("invalid-devices");
  const [creator] = roster.devices;
  if (roster.devices.length !== 1 || creator?.deviceId !== roster.signerId) {
    return err("unknown-signer");
  }
  return ok(undefined);
}

/**
 * Checks that `next` may follow `current`. The caller still has to check the signature and the
 * hash in `previous`.
 */
export function checkRosterChange(
  current: Roster,
  next: Roster,
  maxDevices = DEFAULT_LIMITS.devices,
): Result<void, RosterError> {
  if (next.spaceId !== current.spaceId) return err("wrong-space");
  if (next.revision !== current.revision + 1) return err("wrong-revision");
  if (signKeyOf(current, next.signerId) === null) return err("unknown-signer");
  // A device that leaves would know the key made for the devices that stay.
  if (signKeyOf(next, next.signerId) === null) return err("signer-removed");
  if (!hasValidDevices(next, maxDevices)) return err("invalid-devices");

  let removed = false;
  for (const device of current.devices) {
    const kept = next.devices.find(({ deviceId }) => deviceId === device.deviceId);
    if (!kept) removed = true;
    else if (!sameKeys(kept, device)) return err("device-keys-changed");
  }
  const recoveryReplaced =
    current.recovery !== null &&
    (next.recovery === null || !sameKeys(current.recovery, next.recovery));

  if (next.epoch !== current.epoch && next.epoch !== current.epoch + 1) return err("wrong-epoch");
  const rotated = next.epoch !== current.epoch;
  if ((removed || recoveryReplaced) && !rotated) return err("key-not-rotated");
  if (rotated === (next.keyCheck === current.keyCheck)) return err("key-check-mismatch");
  // A removed device knows the old inbox key. Also, the new space key cannot unwrap it.
  if (rotated && next.inbox !== null && next.inbox.publicKey === current.inbox?.publicKey) {
    return err("inbox-not-rotated");
  }
  return ok(undefined);
}

/** Public key that a signature of `signerId` must match, or null when it may not sign. */
export function signKeyOf(roster: Roster, signerId: string): string | null {
  if (signerId === RECOVERY_SIGNER) return roster.recovery?.signKey ?? null;
  return roster.devices.find(({ deviceId }) => deviceId === signerId)?.signKey ?? null;
}
