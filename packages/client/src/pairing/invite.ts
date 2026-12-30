import type { Device, DeviceKind } from "@sharely/core";
import { HostPairing, type PairingFailure, type Pictures } from "@sharely/crypto";
import { type PairingResponse, pairingResponse } from "@sharely/protocol";
import type { DeviceError, Devices } from "../devices.ts";
import { createObservable, type Observable } from "../observable.ts";
import type { ClientPorts } from "../ports.ts";
import type { RelayHttp } from "../relay-http.ts";
import type { Store } from "../store.ts";
import { PairingChannel } from "./channel.ts";

export interface GuestView {
  name: string;
  kind: DeviceKind;
}

export type InvitationState =
  | { step: "preparing" }
  /** `link` is the text of the QR code. */
  | { step: "showing"; link: string; code: string; expiresAt: number }
  /** Pass the pictures that the new device shows to `choose`, or null if none match. */
  | { step: "comparing"; guest: GuestView; choices: readonly Pictures[] }
  | { step: "adding"; guest: GuestView }
  /** Tell the person that it is connected. The new device asks whether this one says so. */
  | { step: "confirming"; guest: GuestView }
  | { step: "added"; guest: GuestView; deviceId: string }
  | { step: "failed"; reason: PairingFailure | DeviceError };

export interface Invitation {
  readonly state: Observable<InvitationState>;
  choose(pictures: Pictures | null): Promise<void>;
  cancel(): Promise<void>;
}

export interface InviteParts {
  ports: ClientPorts;
  store: Store;
  http: RelayHttp;
  devices: Devices;
}

const RETRY_MS = 1_000;
const viewOf = ({ name, kind }: Device): GuestView => ({ name, kind });

/** Shows a QR code and six digits, and lets one new device in. */
export function invite(parts: InviteParts): Invitation {
  const hosting = new Hosting(parts);
  void hosting.run();
  return {
    state: hosting.state,
    choose: (pictures) => hosting.choose(pictures),
    cancel: () => hosting.fail("cancelled"),
  };
}

class Hosting {
  readonly state = createObservable<InvitationState>({ step: "preparing" });
  readonly #parts: InviteParts;
  #steps: HostPairing | null = null;
  #channel: PairingChannel | null = null;
  /** In the list of devices, but its owner has not agreed yet. */
  #added: Device | null = null;

  constructor(parts: InviteParts) {
    this.#parts = parts;
  }

  get #isOver() {
    const { step } = this.state.get();
    return step === "added" || step === "failed";
  }

  async run(): Promise<void> {
    const { ports, store, http } = this.#parts;
    const request = { method: "POST", path: "/v1/pairings" } as const;
    const pairing = await http.json(request, pairingResponse);
    if (this.#isOver) return;
    if (!pairing.ok) {
      const { code } = pairing.error;
      return this.fail(code === "DEVICE_LIMIT" ? "too-many-devices" : "offline");
    }
    const { deviceId, roster } = store.state;
    const host = roster.roster.devices.find((device) => device.deviceId === deviceId);
    if (!host) return this.fail("refused");
    const { pairingId } = pairing.value;
    this.#steps = new HostPairing({ pairingId, host, now: ports.clock.now });
    await this.#listen(pairing.value, this.#steps);
  }

  async #listen(pairing: PairingResponse, steps: HostPairing): Promise<void> {
    const { clock, relay } = this.#parts.ports;
    const { pairingId, ticket, code } = pairing;
    const open = { type: "pair.open", role: "host", ticket } as const;
    this.#channel = await PairingChannel.open(relay.transport, clock, pairingId, open);
    while (!this.#isOver) {
      const event = await this.#channel.next();
      if (this.#isOver) return;
      switch (event.type) {
        case "pair.opened": {
          const { link, expiresAt } = steps;
          this.state.set({ step: "showing", link, code, expiresAt });
          break;
        }
        case "closed": {
          if (this.state.get().step === "confirming") return this.#finish();
          const isUnused = steps.step.step === "waiting";
          if (!isUnused) return this.fail("aborted");
          if (clock.now() >= steps.expiresAt) return this.fail("expired");
          // Nobody has used the code yet, so this device may come back.
          await new Promise<void>((resolve) => clock.schedule(RETRY_MS, resolve));
          if (!this.#isOver) return this.#listen(pairing, steps);
          return;
        }
        case "error":
          return this.fail(event.code === "PAIRING_EXPIRED" ? "expired" : "aborted");
        default: {
          const answer = await steps.receive(event);
          if (!answer.ok) return this.fail(answer.error);
          if (answer.value) this.#channel.send(answer.value);
          const { step } = steps;
          if (step.step === "comparing") {
            const { guest, choices } = step;
            this.state.set({ step: "comparing", guest: viewOf(guest), choices });
          } else if (step.step === "approved") await this.#admit(steps, step.guest);
        }
      }
    }
  }

  async choose(pictures: Pictures | null): Promise<void> {
    if (!this.#steps || this.state.get().step !== "comparing") return;
    const guest = await this.#steps.choose(pictures);
    if (guest.ok) await this.#admit(this.#steps, guest.value);
    else await this.fail(guest.error);
  }

  async #admit(steps: HostPairing, guest: Device): Promise<void> {
    this.state.set({ step: "adding", guest: viewOf(guest) });
    const added = await this.#parts.devices.add(guest);
    if (added.ok) this.#added = guest;
    if (this.#isOver) return this.#takeOut();
    if (!added.ok) return this.fail(added.error);
    const welcome = await steps.welcome(added.value.roster, added.value.key);
    if (!welcome.ok) return this.fail(welcome.error);
    this.state.set({ step: "confirming", guest: viewOf(guest) });
    this.#channel?.send(welcome.value);
  }

  /** The new device hangs up when it is done. It says `pair.abort` first if its owner refused. */
  #finish() {
    if (!this.#added) return;
    const { deviceId } = this.#added;
    this.state.set({ step: "added", guest: viewOf(this.#added), deviceId });
    this.#channel?.close();
  }

  async fail(reason: PairingFailure | DeviceError): Promise<void> {
    if (this.#isOver) return;
    this.#steps?.cancel();
    this.state.set({ step: "failed", reason });
    if (reason !== "aborted" && reason !== "expired") this.#channel?.send({ type: "pair.abort" });
    this.#channel?.close();
    await this.#takeOut();
  }

  async #takeOut(): Promise<void> {
    const guest = this.#added;
    this.#added = null;
    if (guest) await this.#parts.devices.remove([guest.deviceId]);
  }
}
