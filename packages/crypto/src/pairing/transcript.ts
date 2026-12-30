import type { Device } from "@sharely/core";
import { type Bytes, canonicalBytes, deviceFields, toBase64Url } from "@sharely/protocol";
import type { PreSharedKey } from "../hpke.ts";
import { deriveBytes, sha256 } from "../primitives.ts";

/** Everything both sides saw while connecting with a code. A changed value changes the pictures. */
export interface CodeTranscript {
  pairingId: string;
  commitment: string;
  host: Device;
  hostNonce: string;
  guest: Device;
  guestNonce: string;
}

/** Fixes the guest's keys before it sees the host's, without revealing them yet. */
export async function commitmentTo(
  pairingId: string,
  guest: Device,
  nonce: string,
): Promise<string> {
  const bytes = canonicalBytes("pair-commit", pairingId, deviceFields(guest), nonce);
  return toBase64Url(await sha256(bytes));
}

export function codeTranscript(seen: CodeTranscript): Promise<Bytes> {
  return sha256(
    canonicalBytes(
      "pair-code",
      seen.pairingId,
      seen.commitment,
      deviceFields(seen.host),
      seen.hostNonce,
      deviceFields(seen.guest),
      seen.guestNonce,
    ),
  );
}

export function qrTranscript(pairingId: string, guest: Device): Promise<Bytes> {
  return sha256(canonicalBytes("pair-qr", pairingId, deviceFields(guest)));
}

/** Two separate keys from the secret in the QR code, one for each direction. */
export async function qrKeys(
  pairingId: string,
  secret: Bytes,
): Promise<{ join: Bytes; welcome: PreSharedKey }> {
  const [join, key] = await Promise.all([
    deriveBytes(secret, canonicalBytes("pair-qr-join", pairingId)),
    deriveBytes(secret, canonicalBytes("pair-qr-welcome", pairingId)),
  ]);
  return { join, welcome: { key, id: canonicalBytes("pair-qr", pairingId) } };
}
