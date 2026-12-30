import {
  checkFirstRoster,
  checkRosterChange,
  RECOVERY_SIGNER,
  type Roster,
  signKeyOf,
} from "@sharely/core";
import {
  type Bytes,
  type KeyEnvelope,
  readRoster,
  rosterBytes,
  type SignedRoster,
  toBase64Url,
} from "@sharely/protocol";
import { fail, type Outcome } from "../outcome.ts";
import { isSignedBy } from "./signature.ts";

export interface StoredRoster {
  roster: Roster;
  body: Bytes;
}

const invalid = () => fail("ROSTER_INVALID");

/** Devices check all of this again. The relay checks it so that one broken app cannot lock out the rest. */
export async function checkNewSpace(
  signed: SignedRoster,
  envelopes: readonly KeyEnvelope[],
): Promise<Outcome<StoredRoster>> {
  const read = readRoster(signed);
  if (!read.ok || !checkFirstRoster(read.value.roster).ok) return invalid();
  const { roster, body } = read.value;
  const signKey = signKeyOf(roster, roster.signerId);
  if (signKey === null || !(await isSignedBy(signKey, signed.signature, rosterBytes(body)))) {
    return invalid();
  }
  return hasOnlyMembers(roster, envelopes) ? { ok: true, value: { roster, body } } : invalid();
}

export async function checkNextRoster(
  current: StoredRoster,
  signed: SignedRoster,
  envelopes: readonly KeyEnvelope[],
  signerId: string,
  maxDevices: number,
): Promise<Outcome<StoredRoster>> {
  const read = readRoster(signed);
  if (!read.ok || read.value.roster.signerId !== signerId) return invalid();
  const { roster, body } = read.value;
  const ref = String(roster.revision);
  if (roster.revision !== current.roster.revision + 1) return fail("REVISION_CONFLICT", { ref });
  if (roster.devices.length > maxDevices) return fail("DEVICE_LIMIT", { ref });
  if (!checkRosterChange(current.roster, roster, maxDevices).ok) return invalid();
  const hash = await crypto.subtle.digest("SHA-256", rosterBytes(current.body));
  // Two devices built on different rosters with the same number.
  if (roster.previous !== toBase64Url(new Uint8Array(hash))) {
    return fail("REVISION_CONFLICT", { ref });
  }
  const signKey = signKeyOf(current.roster, signerId);
  if (signKey === null || !(await isSignedBy(signKey, signed.signature, rosterBytes(body)))) {
    return invalid();
  }
  if (
    !hasOnlyMembers(roster, envelopes) ||
    !hasNeededEnvelopes(current.roster, roster, envelopes)
  ) {
    return invalid();
  }
  return { ok: true, value: { roster, body } };
}

const membersOf = ({ devices, recovery }: Roster) => [
  ...devices.map(({ deviceId }) => deviceId),
  ...(recovery ? [RECOVERY_SIGNER] : []),
];

function hasOnlyMembers(roster: Roster, envelopes: readonly KeyEnvelope[]): boolean {
  const members = new Set(membersOf(roster));
  return envelopes.every(
    ({ epoch, recipientId }) => epoch === roster.epoch && members.has(recipientId),
  );
}

/** Without its envelope, a device that is offline now could never read anything again. */
function hasNeededEnvelopes(current: Roster, next: Roster, envelopes: readonly KeyEnvelope[]) {
  const sealedFor = new Set(envelopes.map(({ recipientId }) => recipientId));
  if (next.epoch !== current.epoch) return membersOf(next).every((id) => sealedFor.has(id));
  return current.recovery !== null || next.recovery === null || sealedFor.has(RECOVERY_SIGNER);
}
