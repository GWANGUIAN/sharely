import { err, ok, type Result } from "@sharely/core";

export const PROTOCOL_VERSION = 1;

export interface VersionError {
  code: "UPGRADE_REQUIRED";
  retryable: false;
}

/** Rejects a peer that is older than the oldest version still supported. */
export function checkVersion(peer: number, minimum: number): Result<number, VersionError> {
  return peer >= minimum ? ok(peer) : err({ code: "UPGRADE_REQUIRED", retryable: false });
}
