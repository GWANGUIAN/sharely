import { type Device, err, ok, PAIRING_MS, type Result } from "@sharely/core";
import {
  type Bytes,
  encodeSecret,
  fromBase64Url,
  type PairingMessage,
  toBase64Url,
} from "@sharely/protocol";
import { ECDH, importPublicKey } from "../device-keys.ts";
import { hpkeSeal, type PreSharedKey } from "../hpke.ts";
import { type RandomBytes, randomBytes, verifyHmac } from "../primitives.ts";
import type { VerifiedRoster } from "../roster.ts";
import type { SpaceKey } from "../space-key.ts";
import { encodePairingLink } from "./link.ts";
import { type Pictures, pictureChoices, picturesOf, samePictures } from "./pictures.ts";
import { type PairingFailure, Steps } from "./steps.ts";
import { codeTranscript, commitmentTo, qrKeys, qrTranscript } from "./transcript.ts";

interface Approved {
  step: "approved";
  guest: Device;
  transcript: Bytes;
  psk?: PreSharedKey;
}

export type HostStep =
  | { step: "waiting" }
  | { step: "committed"; commitment: string; nonce: string }
  /** The person has to pick the pictures that the new device shows. */
  | {
      step: "comparing";
      guest: Device;
      transcript: Bytes;
      answer: Pictures;
      choices: readonly Pictures[];
    }
  /** The guest's keys are genuine. Put it in the roster, then call `welcome`. */
  | Approved
  | { step: "welcomed"; guest: Device };

export interface HostOptions {
  /** Given by the relay together with the six digits. */
  pairingId: string;
  /** This device, exactly as in the roster. */
  host: Device;
  now: () => number;
  random?: RandomBytes;
}

/** The side that is already connected: shows the QR code and the digits, and lets the guest in. */
export class HostPairing {
  /** Text of the QR code. */
  readonly link: string;
  readonly expiresAt: number;
  readonly #options: HostOptions;
  readonly #random: RandomBytes;
  readonly #secret: Bytes;
  readonly #steps: Steps<HostStep>;

  constructor(options: HostOptions) {
    this.#options = options;
    this.#random = options.random ?? randomBytes;
    this.#secret = this.#random(32);
    this.link = encodePairingLink({ pairingId: options.pairingId, secret: this.#secret });
    this.expiresAt = options.now() + PAIRING_MS;
    this.#steps = new Steps<HostStep>({ step: "waiting" }, this.expiresAt, options.now);
  }

  get step() {
    return this.#steps.current;
  }

  /** Takes a message from the guest. Returns the answer to send, if there is one. */
  async receive(message: PairingMessage): Promise<Result<PairingMessage | null, PairingFailure>> {
    switch (message.type) {
      case "pair.join":
        return this.#join(message.guest, message.mac);
      case "pair.commit":
        return this.#commit(message.commitment);
      case "pair.reveal":
        return this.#reveal(message.guest, message.nonce);
      case "pair.abort":
        return this.#steps.fail("aborted");
      default:
        return this.#steps.fail("out-of-order");
    }
  }

  async #join(guest: Device, mac: string): Promise<Result<null, PairingFailure>> {
    const joined = await this.#steps.advance("waiting", async () => {
      const { pairingId } = this.#options;
      const keys = await qrKeys(pairingId, this.#secret);
      const transcript = await qrTranscript(pairingId, guest);
      const bytes = fromBase64Url(mac);
      if (bytes === null || !(await verifyHmac(keys.join, bytes, transcript))) {
        return err("not-authentic");
      }
      return ok({ step: "approved", guest, transcript, psk: keys.welcome });
    });
    return joined.ok ? ok(null) : joined;
  }

  async #commit(commitment: string): Promise<Result<PairingMessage, PairingFailure>> {
    const nonce = toBase64Url(this.#random(32));
    const committed = await this.#steps.advance("waiting", async () =>
      ok({ step: "committed", commitment, nonce }),
    );
    return committed.ok ? ok({ type: "pair.host", host: this.#options.host, nonce }) : committed;
  }

  async #reveal(guest: Device, guestNonce: string): Promise<Result<null, PairingFailure>> {
    const revealed = await this.#steps.advance("committed", async ({ commitment, nonce }) => {
      const { pairingId, host } = this.#options;
      if ((await commitmentTo(pairingId, guest, guestNonce)) !== commitment) {
        return err("not-authentic");
      }
      const seen = { pairingId, commitment, host, hostNonce: nonce, guest, guestNonce };
      const transcript = await codeTranscript(seen);
      const answer = await picturesOf(transcript);
      const choices = pictureChoices(answer, this.#random);
      return ok({ step: "comparing", guest, transcript, answer, choices });
    });
    return revealed.ok ? ok(null) : revealed;
  }

  /** `null` when the person says that none of the choices match. A wrong choice ends everything. */
  async choose(picked: Pictures | null): Promise<Result<Device, PairingFailure>> {
    const chosen = await this.#steps.advance("comparing", async ({ answer, guest, transcript }) =>
      picked !== null && samePictures(picked, answer)
        ? ok({ step: "approved", guest, transcript })
        : err("pictures-differ"),
    );
    return chosen.ok ? ok(chosen.value.guest) : chosen;
  }

  /** Call after the relay has stored `roster`, which must contain the guest. */
  async welcome(
    roster: VerifiedRoster,
    key: SpaceKey,
  ): Promise<Result<PairingMessage, PairingFailure>> {
    let sealed: Bytes | undefined;
    const welcomed = await this.#steps.advance("approved", async ({ guest, transcript, psk }) => {
      const agreeKey = await importPublicKey(ECDH, guest.agreeKey);
      if (!agreeKey.ok) return err("not-authentic");
      const plaintext = encodeSecret({ roster: roster.signed, spaceKey: toBase64Url(key.secret) });
      sealed = await hpkeSeal(agreeKey.value, plaintext, { info: transcript, psk });
      return ok({ step: "welcomed", guest });
    });
    if (!welcomed.ok) return welcomed;
    return sealed ? ok({ type: "pair.welcome", sealed: toBase64Url(sealed) }) : err("aborted");
  }

  cancel(): void {
    this.#steps.fail("cancelled");
  }
}
