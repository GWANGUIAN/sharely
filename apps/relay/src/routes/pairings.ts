import { findPairingRequest, protocolError } from "@sharely/protocol";
import { Hono } from "hono";
import { findPairing, startPairing } from "../pairing/start-pairing.ts";
import {
  type AppEnv,
  clientOf,
  errorResponse,
  isOverLimit,
  rateLimited,
  readBody,
  readDevice,
  readId,
  reply,
  unauthorized,
} from "./http.ts";

export const pairings = new Hono<AppEnv>();

pairings.post("/v1/pairings", async (c) => {
  const session = await readDevice(c);
  if (!session) return unauthorized(c);
  if (await isOverLimit(c.env.SENSITIVE_LIMIT, `pair ${session.spaceId}`)) return rateLimited(c);
  const room = await c.env.SPACES.getByName(session.spaceId).checkRoom(session.deviceId);
  if (!room.ok) return errorResponse(c, room.error);
  return reply(c, await startPairing(c.env, Date.now()), 201);
});

/** POST, because an address ends up in logs and the six digits must not. */
pairings.post("/v1/pairings/find", async (c) => {
  if (await isOverLimit(c.env.SENSITIVE_LIMIT, `find ${clientOf(c)}`)) return rateLimited(c);
  const body = await readBody(c, findPairingRequest);
  if (!body.ok) return errorResponse(c, body.error);
  const found = await findPairing(c.env, body.value.code, Date.now());
  return found.ok ? reply(c, { ok: true, value: { pairingId: found.value } }) : reply(c, found);
});

pairings.get("/v1/pairings/:pairing/socket", async (c) => {
  const pairingId = readId(c, "pairing");
  if (!pairingId) return errorResponse(c, protocolError("PAIRING_NOT_FOUND"));
  if (await isOverLimit(c.env.GENERAL_LIMIT, `socket ${clientOf(c)}`)) return rateLimited(c);
  return c.env.PAIRINGS.getByName(pairingId).fetch(c.req.raw);
});
