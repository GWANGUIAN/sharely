import type { Device } from "@sharely/core";
import {
  type DeviceKeys,
  type GuestOptions,
  GuestPairing,
  type GuestStart,
  type Joined,
  type PairingFailure,
  type Pictures,
  parsePairingLink,
  publicKeysOf,
} from "@sharely/crypto";
import { createId, findPairingResponse, fromUtf8, parseBody } from "@sharely/protocol";
import type { NewDevice } from "../create-space.ts";
import { createKeys } from "../identity.ts";
import { findMembership, forgetSpace, saveMembership } from "../membership.ts";
import { createObservable, type Observable } from "../observable.ts";
import type { ClientPorts, StorageFailure } from "../ports.ts";
import { send } from "../relay-http.ts";
import { PairingChannel } from "./channel.ts";

export type JoinFailure =
  | PairingFailure
  | StorageFailure
  | "offline"
  /** Neither six digits nor the QR code of this app. */
  | "not-a-code"
  /** There is no device that shows these digits. */
  | "code-unknown"
  | "too-many-tries"
  | "upgrade-required"
  | "already-joined";

export type JoiningState =
  | { step: "connecting" }
  /** The other device has to pick `pictures`. With a QR code there are none. */
  | { step: "waiting"; pictures: Pictures | null }
  /** Ask whether the other device says that it is connected, and pass the answer to `confirm`. */
  | { step: "confirming"; pictures: Pictures }
  /** Saved. `openClient` works now. */
  | { step: "joined" }
  | { step: "failed"; reason: JoinFailure };

export interface Joining {
  readonly state: Observable<JoiningState>;
  confirm(isConnected: boolean): Promise<void>;
  cancel(): void;
}

export interface JoinOptions {
  /** The six digits, or the text of the QR code. */
  from: string;
  device: NewDevice;
}

/** Makes this device part of a space that another device shows. */
export function joinSpace(ports: ClientPorts, options: JoinOptions): Joining {
  const joining = new GuestSide(ports);
  void joining.run(options);
  return {
    state: joining.state,
    confirm: (isConnected) => joining.confirm(isConnected),
    cancel: () => joining.fail("cancelled"),
  };
}

class GuestSide {
  readonly state = createObservable<JoiningState>({ step: "connecting" });
  readonly #ports: ClientPorts;
  #pairing: GuestPairing | null = null;
  #channel: PairingChannel | null = null;
  #self: { device: Device; keys: DeviceKeys } | null = null;

  constructor(ports: ClientPorts) {
    this.#ports = ports;
  }

  get #isOver() {
    const { step } = this.state.get();
    return step === "joined" || step === "failed";
  }

  async run({ from, device: { name, kind } }: JoinOptions): Promise<void> {
    const { database, secureStore, clock, relay } = this.#ports;
    const found = await findMembership(database);
    if (!found.ok) return this.fail(found.error);
    if (found.value === "member") return this.fail("already-joined");
    if (found.value === "pending") await forgetSpace(this.#ports);

    const keys = await createKeys(secureStore);
    const deviceId = createId(clock.now());
    const device: Device = { deviceId, name, kind, ...(await publicKeysOf(keys)) };
    this.#self = { device, keys };
    const begun = await this.#begin(from.trim(), { guest: device, keys, now: clock.now });
    if (this.#isOver) return;
    if (typeof begun === "string") return this.fail(begun);
    this.#pairing = begun.pairing;

    const open = { type: "pair.open", role: "guest" } as const;
    const channel = await PairingChannel.open(relay.transport, clock, begun.pairingId, open);
    this.#channel = channel;
    while (!this.#isOver) {
      const event = await channel.next();
      if (this.#isOver) return;
      if (event.type === "pair.opened") channel.send(begun.message);
      else if (event.type === "error") {
        const isExpired = event.code === "PAIRING_EXPIRED";
        return this.fail(isExpired ? "expired" : "code-unknown");
      } else if (event.type === "closed") {
        // The welcome is here, so the rest works without the other device.
        if (this.state.get().step === "confirming") return;
        return this.fail("offline");
      } else {
        const answer = await begun.pairing.receive(event);
        if (!answer.ok) return this.fail(answer.error);
        if (answer.value) channel.send(answer.value);
        await this.#show(begun.pairing);
      }
    }
  }

  async #begin(
    from: string,
    options: GuestOptions,
  ): Promise<(GuestStart & { pairingId: string }) | JoinFailure> {
    if (!/^\d{6}$/.test(from)) {
      const link = parsePairingLink(from);
      if (!link.ok) return link.error === "unsupported-version" ? "upgrade-required" : "not-a-code";
      const { pairingId } = link.value;
      const begun = await GuestPairing.withLink(link.value, options);
      this.state.set({ step: "waiting", pictures: null });
      return { ...begun, pairingId };
    }
    const body = JSON.stringify({ code: from });
    const request = { method: "POST", path: "/v1/pairings/find", body } as const;
    const answer = await send(this.#ports.relay, this.#ports.clock, request);
    if (!answer.ok) {
      const { code } = answer.error;
      if (code === "RATE_LIMITED") return "too-many-tries";
      return code === "OFFLINE" || code === "UNAVAILABLE" ? "offline" : "code-unknown";
    }
    const pairing = parseBody(findPairingResponse, fromUtf8(answer.value) ?? "");
    if (!pairing.ok) return "offline";
    const { pairingId } = pairing.value;
    return { ...(await GuestPairing.withCode(pairingId, options)), pairingId };
  }

  async #show({ step }: GuestPairing) {
    if (step.step === "awaiting-welcome") {
      this.state.set({ step: "waiting", pictures: step.pictures });
    } else if (step.step === "confirming") {
      this.state.set({ step: "confirming", pictures: step.pictures });
    } else if (step.step === "joined") await this.#save(step.joined);
  }

  async confirm(isConnected: boolean): Promise<void> {
    if (!this.#pairing || this.state.get().step !== "confirming") return;
    const joined = await this.#pairing.confirm(isConnected);
    if (joined.ok) await this.#save(joined.value);
    else this.fail(joined.error);
  }

  async #save({ roster, key }: Joined): Promise<void> {
    if (!this.#self) return;
    const saved = await saveMembership(this.#ports, { ...this.#self, roster, key }, null);
    if (!saved.ok) return this.fail(saved.error);
    this.state.set({ step: "joined" });
    this.#channel?.close(); // Tells the other device that this one is done.
  }

  fail(reason: JoinFailure) {
    if (this.#isOver) return;
    this.#pairing?.cancel();
    this.state.set({ step: "failed", reason });
    this.#channel?.send({ type: "pair.abort" });
    this.#channel?.close();
  }
}
