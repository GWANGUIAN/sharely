import { err, ok, RECOVERY_SIGNER, type Result } from "@sharely/core";
import {
  changeRoster,
  createInbox,
  nextSpaceKey,
  openRecovery,
  openSpaceKey,
  publicKeysOf,
  recoverySecrets,
  sealForAll,
  verifyRosterChanges,
} from "@sharely/crypto";
import {
  createId,
  type ErrorCode,
  type FindRecoveryResponse,
  findRecoveryResponse,
  fromUtf8,
  type KeyEnvelope,
  parseBody,
} from "@sharely/protocol";
import type { NewDevice } from "./create-space.ts";
import { createKeys } from "./identity.ts";
import { findMembership, forgetSpace, type Membership, saveMembership } from "./membership.ts";
import type { ClientPorts, StorageFailure } from "./ports.ts";
import { type HttpError, send } from "./relay-http.ts";

export interface RecoverSpaceOptions {
  code: string;
  device: NewDevice;
}

export type RecoverSpaceError =
  | StorageFailure
  /** It may have worked. Trying again is safe. */
  | "offline"
  /** Not in the form of a recovery code. */
  | "not-a-code"
  /** Mistyped, replaced by a newer code, or the space is gone. */
  | "code-unknown"
  | "too-many-tries"
  | "upgrade-required"
  /** This device is in a space already. */
  | "already-joined"
  | "refused";

const ERRORS: Partial<Record<HttpError["code"], RecoverSpaceError>> = {
  OFFLINE: "offline",
  UNAVAILABLE: "offline",
  RATE_LIMITED: "too-many-tries",
  SPACE_NOT_FOUND: "code-unknown",
  UPGRADE_REQUIRED: "upgrade-required",
};
const failure = ({ code }: HttpError): RecoverSpaceError => ERRORS[code] ?? "refused";

/** Another device can change the list of devices at the same moment. */
const ATTEMPTS = 3;
const CONFLICT: ErrorCode = "REVISION_CONFLICT";

/**
 * Comes back into a space with its recovery code. All devices from before are shut out, because
 * they count as lost. Nothing has to be saved before the relay knows: after a lost answer, the
 * next call shuts out the device that this one made.
 */
export async function recoverSpace(
  ports: ClientPorts,
  { code, device }: RecoverSpaceOptions,
): Promise<Result<void, RecoverSpaceError>> {
  const found = await findMembership(ports.database);
  if (!found.ok) return found;
  if (found.value === "member") return err("already-joined");
  const secrets = await recoverySecrets(code);
  if (!secrets.ok) return err("not-a-code");
  const { lookup } = secrets.value;
  if (found.value === "pending") {
    const cleared = await forgetSpace(ports);
    if (!cleared.ok) return cleared;
  }

  for (let attempt = 1; ; attempt++) {
    const answer = await post(ports, "/v1/recovery/find", { lookup });
    if (!answer.ok) return err(failure(answer.error));
    const bundle = parseBody(findRecoveryResponse, fromUtf8(answer.value) ?? "");
    if (!bundle.ok) return err("refused");
    const taken = await takeOver(ports, code, device, bundle.value);
    if (!taken.ok) return taken;
    const { membership, envelopes } = taken.value;
    const roster = membership.roster.signed;
    const recovered = await post(ports, "/v1/recovery", { lookup, roster, envelopes });
    if (recovered.ok) return saveMembership(ports, membership, null);
    if (recovered.error.code !== CONFLICT || attempt === ATTEMPTS) {
      return err(failure(recovered.error));
    }
  }
}

const post = ({ relay, clock }: ClientPorts, path: string, body: unknown) =>
  send(relay, clock, { method: "POST", path, body: JSON.stringify(body) });

/** Checks everything that the relay said, and signs the list with this device as the only one. */
async function takeOver(
  ports: ClientPorts,
  code: string,
  { name, kind }: NewDevice,
  { spaceId, bundle, rosters, envelope }: FindRecoveryResponse,
): Promise<Result<{ membership: Membership; envelopes: KeyEnvelope[] }, "refused">> {
  const opened = await openRecovery(code, bundle);
  if (!opened.ok) return err("refused");
  const { keys: recoveryKeys, anchor } = opened.value;
  const current = await verifyRosterChanges(anchor, rosters);
  if (!current.ok || current.value.roster.spaceId !== spaceId || !envelope) return err("refused");
  const { keyCheck, inbox } = current.value.roster;
  const key = await openSpaceKey(spaceId, envelope, recoveryKeys.agree, keyCheck);
  if (!key.ok) return err("refused");

  const keys = await createKeys(ports.secureStore);
  const deviceId = createId(ports.clock.now());
  const device = { deviceId, name, kind, ...(await publicKeysOf(keys)) };
  const next = nextSpaceKey(key.value);
  const change = { devices: [device], inbox: inbox && (await createInbox(next)) };
  const signer = { id: RECOVERY_SIGNER, keys: recoveryKeys };
  const roster = await changeRoster(current.value, change, next, signer);
  if (!roster.ok) return err("refused");
  const envelopes = await sealForAll(roster.value.roster, next);
  if (!envelopes.ok) return err("refused");
  const membership: Membership = { device, keys, roster: roster.value, key: next };
  return ok({ membership, envelopes: envelopes.value });
}
