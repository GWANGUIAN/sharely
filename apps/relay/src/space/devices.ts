import { RECOVERY_SIGNER } from "@sharely/core";
import { type KeyEnvelope, protocolError, type SignedRoster } from "@sharely/protocol";
import { CLOSE } from "../config.ts";
import { fail, type Outcome } from "../outcome.ts";
import { deleteOldRecovery } from "../repositories/recoveries.ts";
import { checkNextRoster } from "../security/roster-check.ts";
import type { SpaceContext } from "./context.ts";
import type { SpaceItems } from "./items.ts";

/** Who belongs to one space. */
export class SpaceDevices {
  readonly #space: SpaceContext;
  readonly #items: SpaceItems;

  constructor(space: SpaceContext, items: SpaceItems) {
    this.#space = space;
    this.#items = items;
  }

  isActive(deviceId: string): boolean {
    const { store } = this.#space;
    return store.exists() && store.activeDevices().includes(deviceId);
  }

  announcePresence() {
    const { connections } = this.#space;
    connections.broadcast({ type: "presence", online: connections.online() });
  }

  async changeRoster(
    signerId: string,
    signed: SignedRoster,
    envelopes: readonly KeyEnvelope[],
  ): Promise<Outcome<void>> {
    const { store, connections, env, limits, waitUntil } = this.#space;
    const current = store.current();
    if (store.currentSigned().body === signed.body) {
      // The same change again, because the answer got lost.
      const message = { type: "roster.changed", roster: signed, envelope: null } as const;
      connections.broadcast(message, [signerId]);
      return { ok: true, value: undefined };
    }
    const { devices } = limits;
    const checked = await checkNextRoster(current, signed, envelopes, signerId, devices);
    if (!checked.ok) return checked;
    if (store.current() !== current) return fail("REVISION_CONFLICT");
    if (signerId !== RECOVERY_SIGNER && !this.isActive(signerId)) return fail("DEVICE_REVOKED");

    const next = checked.value;
    const removed = store.transaction(() => store.addRoster(next, signed, envelopes));
    for (const deviceId of removed) {
      connections.closeDevice(deviceId, CLOSE.refused, protocolError("DEVICE_REVOKED"));
    }
    const isNewKey = next.roster.epoch !== current.roster.epoch;
    for (const { socket, deviceId } of connections.ready()) {
      const [envelope] = isNewKey ? store.envelopesFor(deviceId, current.roster.epoch) : [];
      connections.send(socket, {
        type: "roster.changed",
        roster: signed,
        envelope: envelope ?? null,
      });
    }
    if (removed.length > 0) {
      this.#items.finishReceived();
      this.announcePresence();
    }
    if (next.roster.recovery?.signKey !== current.roster.recovery?.signKey) {
      // Its keys are not in the roster any more, so the old bundle is useless even if this fails.
      const { spaceId, revision } = next.roster;
      waitUntil(deleteOldRecovery(env.DB, spaceId, revision));
    }
    return { ok: true, value: undefined };
  }
}
