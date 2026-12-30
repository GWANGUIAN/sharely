import type { DeviceKind } from "@sharely/core";
import { GuestPairing, HostPairing, type Joined, parsePairingLink } from "@sharely/crypto";
import {
  findPairingResponse,
  type PairingEvent,
  type PairingOpen,
  type PairingResponse,
  pairingResponse,
  parsePairingEvent,
} from "@sharely/protocol";
import { RelayChannel } from "./relay-transport.ts";
import {
  createIdentity,
  type RelayAddress,
  requestJson,
  unwrap,
  VirtualDevice,
} from "./virtual-device.ts";

export async function openPairing(relay: RelayAddress, pairingId: string, open: PairingOpen) {
  const path = `/v1/pairings/${pairingId}/socket`;
  const channel = await RelayChannel.open(relay.transport, path, parsePairingEvent);
  channel.send(open);
  await channel.next("pair.opened");
  return channel;
}

export interface Invitation extends PairingResponse {
  /** Text of the QR code. */
  link: string;
  channel: RelayChannel<PairingEvent>;
  /** Lets the next guest in. The person always picks the right pictures here. */
  admit(): Promise<void>;
}

/** Makes `host` show a QR code and six digits. */
export async function invite(host: VirtualDevice): Promise<Invitation> {
  const pairing = await host.requestJson("POST", "/v1/pairings", pairingResponse);
  const { pairingId, ticket } = pairing;
  const channel = await openPairing(host.relay, pairingId, {
    type: "pair.open",
    role: "host",
    ticket,
  });
  const steps = new HostPairing({ pairingId, host: host.device, now: Date.now });

  const admit = async () => {
    const first = await channel.next("pair.join", "pair.commit");
    const answer = unwrap(await steps.receive(first));
    if (answer) {
      channel.send(answer);
      unwrap(await steps.receive(await channel.next("pair.reveal")));
    }
    if (steps.step.step === "comparing") unwrap(await steps.choose(steps.step.answer));
    if (steps.step.step !== "approved") throw new Error(`unexpected step: ${steps.step.step}`);
    const { guest } = steps.step;
    await host.changeRoster({ devices: [...host.roster.roster.devices, guest] });
    channel.send(unwrap(await steps.welcome(host.roster, host.key)));
  };
  return { ...pairing, link: steps.link, channel, admit };
}

/** Joins as a new device, with the text of the QR code or with the six digits. */
export async function join(
  relay: RelayAddress,
  from: { link: string } | { code: string },
  name = "second",
  kind: DeviceKind = "android",
): Promise<VirtualDevice> {
  const { device: guest, keys } = await createIdentity(name, kind);
  const options = { guest, keys, now: Date.now };
  const link = "link" in from ? unwrap(parsePairingLink(from.link)) : null;
  const pairingId = link?.pairingId ?? (await findPairing(relay, "code" in from ? from.code : ""));
  const { pairing, message } = link
    ? await GuestPairing.withLink(link, options)
    : await GuestPairing.withCode(pairingId, options);

  const channel = await openPairing(relay, pairingId, { type: "pair.open", role: "guest" });
  channel.send(message);
  if (!link) {
    const answer = unwrap(await pairing.receive(await channel.next("pair.host")));
    if (answer) channel.send(answer);
  }
  unwrap(await pairing.receive(await channel.next("pair.welcome")));
  const { roster, key } = await joinedOf(pairing);
  channel.close();
  return new VirtualDevice(relay, { device: guest, keys, roster, key });
}

async function joinedOf(pairing: GuestPairing): Promise<Joined> {
  if (pairing.step.step === "joined") return pairing.step.joined;
  return unwrap(await pairing.confirm(true));
}

export async function findPairing({ transport }: RelayAddress, code: string): Promise<string> {
  const body = JSON.stringify({ code });
  const request = { method: "POST", path: "/v1/pairings/find", body } as const;
  return (await requestJson(transport, request, findPairingResponse)).pairingId;
}

/** Lets a new device into the space of `host` by QR code, and connects it. */
export async function addDevice(host: VirtualDevice, name?: string): Promise<VirtualDevice> {
  const invitation = await invite(host);
  const [device] = await Promise.all([
    join(host.relay, { link: invitation.link }, name),
    invitation.admit(),
  ]);
  await device.connect();
  return device;
}
