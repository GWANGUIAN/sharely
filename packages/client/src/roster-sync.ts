import { verifyRosterChange } from "@sharely/crypto";
import { type KeyEnvelope, readRoster, type SignedRoster } from "@sharely/protocol";
import type { Connection } from "./connection.ts";
import type { Devices } from "./devices.ts";
import { openEpoch, withInbox } from "./epochs.ts";
import type { ClientPorts } from "./ports.ts";
import type { Store } from "./store.ts";

export interface RosterParts {
  ports: ClientPorts;
  store: Store;
  connection: Connection;
  devices: Devices;
}

/** Returns false when the connection ended because of them. */
export async function applyRosters(
  parts: RosterParts,
  rosters: readonly SignedRoster[],
  envelopes: readonly KeyEnvelope[],
): Promise<boolean> {
  for (const signed of rosters) {
    const envelope = (epoch: number) => envelopes.find((candidate) => candidate.epoch === epoch);
    if (!(await applyRoster(parts, signed, envelope))) return false;
  }
  return true;
}

async function applyRoster(
  parts: RosterParts,
  signed: SignedRoster,
  envelopeFor: (epoch: number) => KeyEnvelope | undefined,
): Promise<boolean> {
  const { store, connection, ports, devices } = parts;
  const { state } = store;
  const current = state.roster.roster;
  const read = readRoster(signed);
  if (read.ok && read.value.roster.spaceId === current.spaceId) {
    const { revision } = read.value.roster;
    if (revision <= current.revision) return true; // It came live and with the sync.
    if (revision > current.revision + 1) {
      connection.drop(); // One is missing. The next sync brings it.
      return false;
    }
  }
  const next = await verifyRosterChange(state.roster, signed);
  if (!next.ok) {
    connection.stop("untrusted");
    return false;
  }
  const { roster } = next.value;
  if (!roster.devices.some(({ deviceId }) => deviceId === state.deviceId)) {
    connection.stop("removed");
    return false;
  }

  const isNewKey = roster.epoch !== current.epoch;
  const envelope = envelopeFor(roster.epoch);
  const opened = isNewKey && envelope ? await openEpoch(envelope, roster, devices.keys) : null;
  if (isNewKey && !opened?.ok) {
    ports.onProblem({ kind: "space-key-missing", epoch: roster.epoch });
  }
  const saved = await store.commit((transaction) => {
    transaction.setRoster(next.value);
    const old = state.epochs.get(current.epoch);
    if (isNewKey) {
      if (opened?.ok) transaction.putEpoch(opened.value);
      if (old) transaction.putEpoch({ ...old, replacedAt: ports.clock.now() });
    } else if (old && withInbox(old, roster.inbox) !== old) {
      transaction.putEpoch(withInbox(old, roster.inbox));
    }
  });
  if (!saved.ok) {
    ports.onProblem({ kind: "storage-failed", error: saved.error });
    connection.drop(); // Nothing was confirmed, so the next sync brings it again.
    return false;
  }
  devices.rosterApplied();
  return true;
}
