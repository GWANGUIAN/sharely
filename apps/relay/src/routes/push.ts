import { type PushKeyResponse, protocolError, pushAddressSchema } from "@sharely/protocol";
import { Hono } from "hono";
import { isPushService, parseVapidKey } from "../push/web-push.ts";
import { type AppEnv, errorResponse, readBody, readMember, reply, unauthorized } from "./http.ts";

export const push = new Hono<AppEnv>();

/** Public, as every browser gets it. A browser subscribes for this key only. */
push.get("/v1/push/key", (c) => {
  const key = parseVapidKey(c.env.VAPID_PRIVATE_KEY);
  if (!key) return errorResponse(c, protocolError("UNAVAILABLE"));
  const value: PushKeyResponse = { publicKey: key.publicKey };
  return reply(c, { ok: true, value });
});

push.put("/v1/spaces/:space/push", async (c) => {
  const member = await readMember(c);
  if (!member) return unauthorized(c);
  const body = await readBody(c, pushAddressSchema);
  if (!body.ok) return errorResponse(c, body.error);
  const address = body.value;
  if (address.kind === "web-push" && !isPushService(address.endpoint)) {
    return errorResponse(c, protocolError("INVALID_MESSAGE"));
  }
  return reply(c, await member.space.putPushAddress(member.deviceId, address));
});

push.delete("/v1/spaces/:space/push", async (c) => {
  const member = await readMember(c);
  if (!member) return unauthorized(c);
  return reply(c, await member.space.removePushAddress(member.deviceId));
});
