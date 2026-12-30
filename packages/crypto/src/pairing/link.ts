import { err, ok, type Result } from "@sharely/core";
import { type Bytes, concatBytes, fromBase64Url, toBase64Url } from "@sharely/protocol";

const PAIR_URL = "https://app.sharely.stream/pair#";
const LINK_VERSION = 1;
const ID_BYTES = 16;
const SECRET_BYTES = 32;

export interface PairingLink {
  pairingId: string;
  secret: Bytes;
}

/** Text of the QR code. What follows `#` never reaches a server. */
export function encodePairingLink({ pairingId, secret }: PairingLink): string {
  const id = Uint8Array.from(pairingId.replaceAll("-", "").match(/../g) ?? [], (pair) =>
    Number.parseInt(pair, 16),
  );
  return PAIR_URL + toBase64Url(concatBytes(Uint8Array.of(LINK_VERSION), id, secret));
}

export type PairingLinkError =
  /** Some other QR code. */
  | "not-a-pairing-link"
  /** Made by a newer app. */
  | "unsupported-version";

export function parsePairingLink(text: string): Result<PairingLink, PairingLinkError> {
  if (!text.startsWith(PAIR_URL)) return err("not-a-pairing-link");
  const data = fromBase64Url(text.slice(PAIR_URL.length));
  if (data === null || data.length === 0) return err("not-a-pairing-link");
  if (data[0] !== LINK_VERSION) return err("unsupported-version");
  if (data.length !== 1 + ID_BYTES + SECRET_BYTES) return err("not-a-pairing-link");
  const hex = Array.from(data.slice(1, 1 + ID_BYTES), (byte) => byte.toString(16).padStart(2, "0"));
  const pairingId = hex.join("").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  return ok({ pairingId, secret: data.slice(1 + ID_BYTES) });
}
