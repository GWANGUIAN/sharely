import { err, type Result } from "@sharely/core";
import { type ErrorCode, type ProtocolError, protocolError } from "@sharely/protocol";

/** What the services return. The error goes to the device as it is. */
export type Outcome<Value> = Result<Value, ProtocolError>;

export const fail = (
  code: ErrorCode,
  details?: Pick<ProtocolError, "retryAfterMs" | "ref">,
): Result<never, ProtocolError> => err(protocolError(code, details));
