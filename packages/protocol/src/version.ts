import { err, ok, type Result } from "@sharely/core";
import { type ProtocolError, protocolError } from "./errors.ts";

export const PROTOCOL_VERSION = 1;
/** Oldest version this code can still talk to. */
export const MINIMUM_VERSION = 1;

/** Rejects a peer that is older than the oldest version still supported. */
export function checkVersion(
  peer: number,
  minimum = MINIMUM_VERSION,
): Result<number, ProtocolError> {
  return peer >= minimum ? ok(peer) : err(protocolError("UPGRADE_REQUIRED"));
}
