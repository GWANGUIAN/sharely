import { type ErrorCode, type ProtocolError, parseBody, protocolError } from "@sharely/protocol";
import type { Context } from "hono";
import { fail, type Outcome } from "../outcome.ts";
import { readSessionToken } from "../security/session-token.ts";

export interface AppEnv {
  Bindings: Env;
  Variables: { errorCode?: ErrorCode };
}
export type AppContext = Context<AppEnv>;

const STATUS = {
  INVALID_MESSAGE: 400,
  UPGRADE_REQUIRED: 426,
  UNAUTHORIZED: 401,
  RATE_LIMITED: 429,
  UNAVAILABLE: 503,
  REGISTRATION_KEY_INVALID: 403,
  REGISTRATION_KEY_USED: 409,
  SPACE_NOT_FOUND: 404,
  PAIRING_NOT_FOUND: 404,
  PAIRING_CODE_REVOKED: 410,
  PAIRING_EXPIRED: 410,
  DEVICE_REVOKED: 403,
  DEVICE_LIMIT: 409,
  ROSTER_INVALID: 400,
  REVISION_CONFLICT: 409,
  EPOCH_OUTDATED: 409,
  ITEM_TOO_LARGE: 413,
  ITEM_EXPIRED: 410,
  FILE_TOO_LARGE: 413,
  QUOTA_EXCEEDED: 507,
  BLOB_NOT_FOUND: 404,
  INBOX_OFF: 409,
  UNKNOWN: 500,
} as const satisfies Record<ErrorCode, number>;

export function errorResponse(c: AppContext, error: ProtocolError): Response {
  c.set("errorCode", error.code);
  const headers = new Headers();
  if (error.retryAfterMs) headers.set("Retry-After", String(Math.ceil(error.retryAfterMs / 1000)));
  return Response.json(error, { status: STATUS[error.code], headers });
}

/** Sends the value as JSON, or the error. */
export function reply<Value>(c: AppContext, outcome: Outcome<Value>, status = 200): Response {
  if (!outcome.ok) return errorResponse(c, outcome.error);
  return outcome.value === undefined
    ? new Response(null, { status: 204 })
    : Response.json(outcome.value, { status });
}

const MAX_BODY_LENGTH = 512 * 1024;

export async function readBody<Body>(
  c: AppContext,
  schema: Parameters<typeof parseBody<Body>>[0],
): Promise<Outcome<Body>> {
  // Every client sends its JSON in one piece, so the length is always known.
  const length = Number(c.req.header("Content-Length") ?? Number.NaN);
  if (!(length <= MAX_BODY_LENGTH)) return fail("INVALID_MESSAGE");
  return parseBody(schema, await c.req.text());
}

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Null for anything that is not an ID in its one spelling. */
export function readId(c: AppContext, name: string): string | null {
  const value = c.req.param(name) ?? "";
  return ID.test(value) ? value : null;
}

/** The device that asks. Whether it still belongs to the space is up to the space. */
export async function readDevice(c: AppContext) {
  const [scheme, token = ""] = (c.req.header("Authorization") ?? "").split(" ");
  if (scheme !== "Bearer") return null;
  return readSessionToken(c.env.SESSION_SIGNING_KEY, token, Date.now());
}

/** The device, if it asks about its own space. */
export async function readMember(c: AppContext) {
  const session = await readDevice(c);
  if (session === null || session.spaceId !== readId(c, "space")) return null;
  return { ...session, space: c.env.SPACES.getByName(session.spaceId) };
}

export const unauthorized = (c: AppContext) => errorResponse(c, protocolError("UNAUTHORIZED"));

/** An IPv6 household usually has a whole /64. */
export function clientOf(c: AppContext): string {
  const address = c.req.header("CF-Connecting-IP") ?? "unknown";
  return address.includes(":") ? expandIpv6(address).slice(0, 4).join(":") : address;
}

function expandIpv6(address: string): string[] {
  const [head = "", tail] = address.split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const missing = tail === undefined ? 0 : Math.max(0, 8 - start.length - end.length);
  return [...start, ...Array<string>(missing).fill("0"), ...end];
}

export async function isOverLimit(limit: RateLimit, key: string): Promise<boolean> {
  const { success } = await limit.limit({ key });
  return !success;
}

export const rateLimited = (c: AppContext) =>
  errorResponse(c, protocolError("RATE_LIMITED", { retryAfterMs: 60_000 }));
