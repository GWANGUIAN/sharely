import { type Device, err, ok, PAIRING_MS, type Result } from "@sharely/core";
import {
  type Bytes,
  decodeWelcome,
  fromBase64Url,
  type PairingMessage,
  toBase64Url,
} from "@sharely/protocol";
import type { DeviceKeys } from "../device-keys.ts";
import { hpkeOpen, type PreSharedKey } from "../hpke.ts";
import { hmac, type RandomBytes, randomBytes } from "../primitives.ts";
import { type VerifiedRoster, verifyOwnSignature } from "../roster.ts";
import { keyCheckOf, type SpaceKey } from "../space-key.ts";
import type { PairingLink } from "./link.ts";
import { type Pictures, picturesOf } from "./pictures.ts";
import { type PairingFailure, Steps } from "./steps.ts";
import { codeTranscript, commitmentTo, qrKeys, qrTranscript } from "./transcript.ts";

/** Everything the new device needs to take part in the space. */
export interface Joined {
  roster: VerifiedRoster;
  key: SpaceKey;
  /** The device that let this one in. */
  host: Device;
}

/** How the welcome proves that it comes from the device on the person's desk. */
type Proof = { by: "qr"; psk: PreSharedKey } | { by: "code"; host: Device };

export type GuestStep =
  | { step: "committed"; commitment: string; nonce: string }
  | { step: "awaiting-welcome"; transcript: Bytes; proof: Proof; pictures: Pictures | null }
  /**
   * The person has to confirm that the other device also says it is connected. Without this, a relay
   * that plays the other device could pull this one into its own space.
   */
  | { step: "confirming"; pictures: Pictures; joined: Joined }
  | { step: "joined"; joined: Joined };

export interface GuestOptions {
  /** This device. The keys must be those of `keys`. */
  guest: Device;
  keys: DeviceKeys;
  now: () => number;
  random?: RandomBytes;
}

export interface GuestStart {
  pairing: GuestPairing;
  /** The first message for the host. */
  message: PairingMessage;
}

/** The new device: reads the QR code or takes the digits. */
export class GuestPairing {
  readonly #pairingId: string;
  readonly #options: GuestOptions;
  readonly #steps: Steps<GuestStep>;

  private constructor(pairingId: string, options: GuestOptions, first: GuestStep) {
    this.#pairingId = pairingId;
    this.#options = options;
    this.#steps = new Steps<GuestStep>(first, options.now() + PAIRING_MS, options.now);
  }

  static async withLink(link: PairingLink, options: GuestOptions): Promise<GuestStart> {
    const { pairingId, secret } = link;
    const keys = await qrKeys(pairingId, secret);
    const transcript = await qrTranscript(pairingId, options.guest);
    const mac = toBase64Url(await hmac(keys.join, transcript));
    const pairing = new GuestPairing(pairingId, options, {
      step: "awaiting-welcome",
      transcript,
      proof: { by: "qr", psk: keys.welcome },
      pictures: null,
    });
    return { pairing, message: { type: "pair.join", guest: options.guest, mac } };
  }

  /** `pairingId` is what the relay returned for the six digits. */
  static async withCode(pairingId: string, options: GuestOptions): Promise<GuestStart> {
    const nonce = toBase64Url((options.random ?? randomBytes)(32));
    const commitment = await commitmentTo(pairingId, options.guest, nonce);
    const pairing = new GuestPairing(pairingId, options, { step: "committed", commitment, nonce });
    return { pairing, message: { type: "pair.commit", commitment } };
  }

  get step() {
    return this.#steps.current;
  }

  /** Takes a message from the host. Returns the answer to send, if there is one. */
  async receive(message: PairingMessage): Promise<Result<PairingMessage | null, PairingFailure>> {
    switch (message.type) {
      case "pair.host":
        return this.#reveal(message.host, message.nonce);
      case "pair.welcome":
        return this.#open(message.sealed);
      case "pair.abort":
        return this.#steps.fail("aborted");
      default:
        return this.#steps.fail("out-of-order");
    }
  }

  async #reveal(host: Device, hostNonce: string): Promise<Result<PairingMessage, PairingFailure>> {
    const { guest } = this.#options;
    let guestNonce = "";
    const revealed = await this.#steps.advance("committed", async ({ commitment, nonce }) => {
      guestNonce = nonce;
      const pairingId = this.#pairingId;
      const seen = { pairingId, commitment, host, hostNonce, guest, guestNonce };
      const transcript = await codeTranscript(seen);
      const pictures = await picturesOf(transcript);
      return ok({
        step: "awaiting-welcome",
        transcript,
        proof: { by: "code", host },
        pictures,
      });
    });
    return revealed.ok ? ok({ type: "pair.reveal", guest, nonce: guestNonce }) : revealed;
  }

  async #open(sealed: string): Promise<Result<null, PairingFailure>> {
    const opened = await this.#steps.advance(
      "awaiting-welcome",
      async ({ transcript, proof, pictures }): Promise<Result<GuestStep, PairingFailure>> => {
        const joined = await openWelcome(this.#options, sealed, transcript, proof);
        if (!joined.ok) return joined;
        return pictures === null
          ? ok({ step: "joined", joined: joined.value })
          : ok({ step: "confirming", pictures, joined: joined.value });
      },
    );
    return opened.ok ? ok(null) : opened;
  }

  /** The person's answer to "does the other device say it is connected?". */
  async confirm(connected: boolean): Promise<Result<Joined, PairingFailure>> {
    const confirmed = await this.#steps.advance("confirming", async ({ joined }) =>
      connected ? ok({ step: "joined", joined }) : err("pictures-differ"),
    );
    return confirmed.ok ? ok(confirmed.value.joined) : confirmed;
  }

  cancel(): void {
    this.#steps.fail("cancelled");
  }
}

const sameDevice = (a: Device, b: Device) =>
  a.deviceId === b.deviceId && a.signKey === b.signKey && a.agreeKey === b.agreeKey;

async function openWelcome(
  { guest, keys }: GuestOptions,
  sealed: string,
  transcript: Bytes,
  proof: Proof,
): Promise<Result<Joined, "not-authentic">> {
  const bytes = fromBase64Url(sealed);
  if (bytes === null) return err("not-authentic");
  const psk = proof.by === "qr" ? proof.psk : undefined;
  const plaintext = await hpkeOpen(keys.agree, bytes, { info: transcript, psk });
  if (!plaintext.ok) return err("not-authentic");
  const welcome = decodeWelcome(plaintext.value);
  if (!welcome.ok) return err("not-authentic");
  const roster = await verifyOwnSignature(welcome.value.roster);
  const secret = fromBase64Url(welcome.value.spaceKey);
  if (!roster.ok || secret === null) return err("not-authentic");

  const { devices, signerId, spaceId, epoch, keyCheck } = roster.value.roster;
  const host = devices.find(({ deviceId }) => deviceId === signerId);
  // With a code, only the pictures vouch for the host, and they cover exactly this device.
  if (!host || (proof.by === "code" && !sameDevice(host, proof.host))) return err("not-authentic");
  if (!devices.some((device) => sameDevice(device, guest))) return err("not-authentic");
  const key = { spaceId, epoch, secret };
  if ((await keyCheckOf(key)) !== keyCheck) return err("not-authentic");
  return ok({ roster: roster.value, key, host });
}
