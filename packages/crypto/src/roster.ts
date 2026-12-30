import {
  checkFirstRoster,
  checkRosterChange,
  type Device,
  err,
  type Inbox,
  ok,
  RECOVERY_SIGNER,
  type RecoveryKeys,
  type Result,
  type Roster,
  type RosterError,
  signKeyOf,
} from "@sharely/core";
import {
  type Bytes,
  fromBase64Url,
  type KeyEnvelope,
  readRoster,
  rosterBytes,
  type SignedRoster,
  toBase64Url,
  toUtf8,
} from "@sharely/protocol";
import { type DeviceKeys, sign, verifySignature } from "./device-keys.ts";
import { sha256 } from "./primitives.ts";
import { keyCheckOf, type SpaceKey, sealSpaceKey } from "./space-key.ts";

/** A roster whose signature and history this device has checked. */
export interface VerifiedRoster {
  readonly roster: Roster;
  readonly signed: SignedRoster;
}

export type VerifyRosterError =
  RosterError | "invalid-roster" | "wrong-previous" | "invalid-signature";

export interface Signer {
  /** This device's ID, or `RECOVERY_SIGNER`. */
  id: string;
  keys: DeviceKeys;
}

const hashBody = async (body: Bytes) => toBase64Url(await sha256(rosterBytes(body)));

async function signRoster(roster: Roster, keys: DeviceKeys): Promise<VerifiedRoster> {
  const body = toUtf8(JSON.stringify(roster));
  const signature = await sign(keys, rosterBytes(body));
  return { roster, signed: { body: toBase64Url(body), signature } };
}

/** The roster of a new space, with its creator as the only device. */
export async function createRoster(
  key: SpaceKey,
  creator: Device,
  keys: DeviceKeys,
): Promise<VerifiedRoster> {
  const roster: Roster = {
    spaceId: key.spaceId,
    revision: 1,
    previous: null,
    epoch: key.epoch,
    keyCheck: await keyCheckOf(key),
    devices: [creator],
    recovery: null,
    inbox: null,
    signerId: creator.deviceId,
  };
  return signRoster(roster, keys);
}

export interface RosterChange {
  devices?: readonly Device[];
  recovery?: RecoveryKeys | null;
  /** From `createInbox`, or null to turn the shortcut off. */
  inbox?: Inbox | null;
}

/**
 * Signs the roster that follows `current`. To remove a device or replace the recovery code, pass a
 * key from `nextSpaceKey`; otherwise pass the current key.
 * An inbox does not survive a new key: pass a new one, or null.
 */
export async function changeRoster(
  current: VerifiedRoster,
  change: RosterChange,
  key: SpaceKey,
  signer: Signer,
): Promise<Result<VerifiedRoster, VerifyRosterError>> {
  const body = fromBase64Url(current.signed.body);
  if (body === null) return err("invalid-roster");
  const roster: Roster = {
    ...current.roster,
    ...change,
    revision: current.roster.revision + 1,
    previous: await hashBody(body),
    epoch: key.epoch,
    keyCheck: await keyCheckOf(key),
    signerId: signer.id,
  };
  const checked = checkRosterChange(current.roster, roster);
  return checked.ok ? ok(await signRoster(roster, signer.keys)) : checked;
}

/** Seals the space key of `roster` for every device and the recovery key. */
export async function sealForAll(
  roster: Roster,
  key: SpaceKey,
): Promise<Result<KeyEnvelope[], "invalid-key">> {
  const recipients = roster.devices.map(({ deviceId, agreeKey }) => ({ id: deviceId, agreeKey }));
  if (roster.recovery) {
    recipients.push({ id: RECOVERY_SIGNER, agreeKey: roster.recovery.agreeKey });
  }
  const envelopes: KeyEnvelope[] = [];
  for (const { id, agreeKey } of recipients) {
    const envelope = await sealSpaceKey(key, id, agreeKey);
    if (!envelope.ok) return envelope;
    envelopes.push(envelope.value);
  }
  return ok(envelopes);
}

/** Checks a roster against the one this device already trusts. */
export async function verifyRosterChange(
  current: VerifiedRoster,
  signed: SignedRoster,
): Promise<Result<VerifiedRoster, VerifyRosterError>> {
  const read = readRoster(signed);
  if (!read.ok) return read;
  const { roster, body } = read.value;
  const allowed = checkRosterChange(current.roster, roster);
  if (!allowed.ok) return allowed;
  const currentBody = fromBase64Url(current.signed.body);
  if (currentBody === null || roster.previous !== (await hashBody(currentBody))) {
    return err("wrong-previous");
  }
  // The key comes from the roster we trust, never from the new one.
  const signKey = signKeyOf(current.roster, roster.signerId);
  if (signKey === null) return err("unknown-signer");
  if (!(await verifySignature(signKey, signed.signature, rosterBytes(body)))) {
    return err("invalid-signature");
  }
  return ok({ roster, signed });
}

/** Checks the changes that this device missed, oldest first. */
export async function verifyRosterChanges(
  current: VerifiedRoster,
  changes: readonly SignedRoster[],
): Promise<Result<VerifiedRoster, VerifyRosterError>> {
  let latest = current;
  for (const change of changes) {
    const next = await verifyRosterChange(latest, change);
    if (!next.ok) return next;
    latest = next.value;
  }
  return ok(latest);
}

/**
 * Checks that a roster is signed by the device it names. This proves nothing about who that device
 * is: use it only when the roster itself arrived over a trusted path (pairing, recovery code, own
 * storage) or, on the relay, to accept the first roster of a new space.
 */
export async function verifyOwnSignature(
  signed: SignedRoster,
): Promise<Result<VerifiedRoster, VerifyRosterError>> {
  const read = readRoster(signed);
  if (!read.ok) return read;
  const { roster, body } = read.value;
  if (roster.revision === 1) {
    const allowed = checkFirstRoster(roster);
    if (!allowed.ok) return allowed;
  }
  const signKey = signKeyOf(roster, roster.signerId);
  if (signKey === null) return err("unknown-signer");
  if (!(await verifySignature(signKey, signed.signature, rosterBytes(body)))) {
    return err("invalid-signature");
  }
  return ok({ roster, signed });
}
