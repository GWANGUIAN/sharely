/** Every error the relay can send, and whether sending the same request again can help. */
const RETRYABLE = {
  INVALID_MESSAGE: false,
  UPGRADE_REQUIRED: false,
  UNAUTHORIZED: false,
  RATE_LIMITED: true,
  UNAVAILABLE: true,
  REGISTRATION_KEY_INVALID: false,
  REGISTRATION_KEY_USED: false,
  SPACE_NOT_FOUND: false,
  PAIRING_NOT_FOUND: false,
  /** Too many tries with these six digits. Show new ones. */
  PAIRING_CODE_REVOKED: false,
  PAIRING_EXPIRED: false,
  DEVICE_REVOKED: false,
  DEVICE_LIMIT: false,
  ROSTER_INVALID: false,
  /** Another device changed the roster first. Build the change again on the new roster. */
  REVISION_CONFLICT: false,
  /** The space key changed. Encrypt again with the new one. */
  EPOCH_OUTDATED: false,
  ITEM_TOO_LARGE: false,
  ITEM_EXPIRED: false,
  FILE_TOO_LARGE: false,
  QUOTA_EXCEEDED: false,
  BLOB_NOT_FOUND: false,
  /** The iPhone shortcut is turned off for this space. */
  INBOX_OFF: false,
  /** A code that this version does not know. */
  UNKNOWN: false,
} as const satisfies Record<string, boolean>;

export type ErrorCode = keyof typeof RETRYABLE;

export const ERROR_CODES = Object.keys(RETRYABLE) as ErrorCode[]; // Object.keys widens to string[].

export interface ProtocolError {
  code: ErrorCode;
  retryable: boolean;
  retryAfterMs?: number | undefined;
  /** ID of the item, roster or file that failed. */
  ref?: string | undefined;
}

export function protocolError(
  code: ErrorCode,
  details: Pick<ProtocolError, "retryAfterMs" | "ref"> = {},
): ProtocolError {
  return { code, retryable: RETRYABLE[code], ...details };
}
