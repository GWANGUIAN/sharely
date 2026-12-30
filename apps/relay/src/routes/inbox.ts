import { CHUNK_BYTES } from "@sharely/core";
import { protocolError } from "@sharely/protocol";
import { Hono } from "hono";
import {
  type AppEnv,
  clientOf,
  errorResponse,
  isOverLimit,
  rateLimited,
  readId,
  readMember,
  reply,
  unauthorized,
} from "./http.ts";

export const inbox = new Hono<AppEnv>();

/** From the iPhone shortcut, which sends the content as it is. See docs/architecture/security.md. */
inbox.post("/v1/inbox", async (c) => {
  const token = c.req.header("X-Sharely-Token") ?? "";
  const [, spaceId, secret] = /^([0-9a-f-]{36})\.([\w-]{43})$/.exec(token) ?? [];
  if (await isOverLimit(c.env.GENERAL_LIMIT, `inbox ${clientOf(c)}`)) return rateLimited(c);
  if (!spaceId || !secret) return unauthorized(c);
  if (await isOverLimit(c.env.INBOX_LIMIT, spaceId)) return rateLimited(c);
  const { body } = c.req.raw;
  if (!body) return errorResponse(c, protocolError("INVALID_MESSAGE"));
  if (Number(c.req.header("Content-Length") ?? 0) > CHUNK_BYTES) {
    return errorResponse(c, protocolError("FILE_TOO_LARGE"));
  }
  const mime = (c.req.header("Content-Type") ?? "application/octet-stream").slice(0, 100);
  return reply(c, await c.env.SPACES.getByName(spaceId).receiveInbox(secret, mime, body), 201);
});

inbox.post("/v1/spaces/:space/inbox-tokens", async (c) => {
  const member = await readMember(c);
  if (!member) return unauthorized(c);
  return reply(c, await member.space.createInboxToken(member.deviceId), 201);
});

inbox.get("/v1/spaces/:space/inbox-tokens", async (c) => {
  const member = await readMember(c);
  if (!member) return unauthorized(c);
  return reply(c, await member.space.inboxTokens(member.deviceId));
});

inbox.delete("/v1/spaces/:space/inbox-tokens/:token", async (c) => {
  const member = await readMember(c);
  if (!member) return unauthorized(c);
  const tokenId = readId(c, "token");
  if (!tokenId) return errorResponse(c, protocolError("INVALID_MESSAGE"));
  return reply(c, await member.space.removeInboxToken(member.deviceId, tokenId));
});
