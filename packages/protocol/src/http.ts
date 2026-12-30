import { err, ok, type Result } from "@sharely/core";
import * as z from "zod/mini";
import { parseJson } from "./content.ts";
import { type ProtocolError, protocolError } from "./errors.ts";
import {
  binary,
  count,
  hash,
  id,
  keyEnvelopeSchema,
  randomValue,
  sealed,
  signedRosterSchema,
} from "./schema.ts";

// Bodies of the relay's HTTP requests and responses. Failures are always a `ProtocolError`.

const envelopes = z.array(keyEnvelopeSchema).check(z.maxLength(200));

/** `POST /v1/spaces` */
export const createSpaceRequest = z.object({
  registrationKey: z.string().check(z.maxLength(64)),
  /** The first roster of the space, signed by its only device. */
  roster: signedRosterSchema,
  envelopes,
});
export type CreateSpaceRequest = z.infer<typeof createSpaceRequest>;

/** `POST /v1/pairings` */
export const pairingResponse = z.object({
  pairingId: id,
  code: z.string().check(z.regex(/^\d{6}$/)),
  /** Proves in `pair.open` that this is the device that shows the code. */
  ticket: randomValue,
  expiresAt: count,
});
export type PairingResponse = z.infer<typeof pairingResponse>;

/** `POST /v1/pairings/find` */
export const findPairingRequest = z.object({ code: z.string().check(z.regex(/^\d{6}$/)) });
export const findPairingResponse = z.object({ pairingId: id });

/** `POST /v1/spaces/:space/blobs`. `size` is that of the file before encryption. */
export const createBlobRequest = z.object({ blobId: id, size: count });
export type CreateBlobRequest = z.infer<typeof createBlobRequest>;
/** Also the answer of `GET /v1/spaces/:space/blobs/:blob`. */
export const blobResponse = z.object({
  size: count,
  chunks: count,
  /** Indexes of the chunks that the relay has. */
  received: z.array(count),
});
export type BlobResponse = z.infer<typeof blobResponse>;

/** `PUT /v1/spaces/:space/recovery`. The current roster must already name the recovery keys. */
export const putRecoveryRequest = z.object({
  lookup: hash,
  bundle: binary(28, 128 * 1024),
  /** Number of the roster inside the bundle. Recovery starts from there. */
  anchorRevision: count,
});
export type PutRecoveryRequest = z.infer<typeof putRecoveryRequest>;

/** `POST /v1/recovery/find` */
export const findRecoveryRequest = z.object({ lookup: hash });
export const findRecoveryResponse = z.object({
  spaceId: id,
  bundle: z.string(),
  /** The rosters after the one in the bundle, oldest first. */
  rosters: z.array(signedRosterSchema),
  /** The current space key, sealed for the recovery key. */
  envelope: z.nullable(z.object({ epoch: count, recipientId: z.literal("recovery"), sealed })),
});
export type FindRecoveryResponse = z.infer<typeof findRecoveryResponse>;

/** `POST /v1/recovery`. The roster adds the new device and is signed with the recovery key. */
export const recoverRequest = z.object({ lookup: hash, roster: signedRosterSchema, envelopes });
export type RecoverRequest = z.infer<typeof recoverRequest>;

/** `POST /v1/spaces/:space/inbox-tokens`. The token is shown this one time. */
export const inboxTokenResponse = z.object({ tokenId: id, token: z.string() });
export type InboxTokenResponse = z.infer<typeof inboxTokenResponse>;
/** `GET /v1/spaces/:space/inbox-tokens` */
export const inboxTokensResponse = z.object({
  tokens: z.array(z.object({ tokenId: id, createdBy: id, createdAt: count })),
});
export type InboxTokensResponse = z.infer<typeof inboxTokensResponse>;

/** `POST /v1/inbox` */
export const inboxResponse = z.object({ itemId: id });

/** Reads a request or response body. */
export function parseBody<Body>(
  schema: z.ZodMiniType<Body>,
  text: string,
): Result<Body, ProtocolError> {
  const parsed = schema.safeParse(parseJson(text));
  return parsed.success ? ok(parsed.data) : err(protocolError("INVALID_MESSAGE"));
}
