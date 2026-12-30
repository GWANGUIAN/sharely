import { parseCode, REGISTRATION_KEY } from "@sharely/core";
import {
  createSpaceRequest,
  findRecoveryRequest,
  protocolError,
  putRecoveryRequest,
  readRoster,
  recoverRequest,
} from "@sharely/protocol";
import { Hono } from "hono";
import { fail } from "../outcome.ts";
import { findRecovery, putRecovery } from "../repositories/recoveries.ts";
import { claimSpace } from "../repositories/registration-keys.ts";
import { hmac, sha256 } from "../security/hash.ts";
import { checkNewSpace } from "../security/roster-check.ts";
import {
  type AppEnv,
  clientOf,
  errorResponse,
  isOverLimit,
  rateLimited,
  readBody,
  readId,
  readMember,
  reply,
  unauthorized,
} from "./http.ts";

export const spaces = new Hono<AppEnv>();

spaces.post("/v1/spaces", async (c) => {
  if (await isOverLimit(c.env.SENSITIVE_LIMIT, `create ${clientOf(c)}`)) return rateLimited(c);
  const body = await readBody(c, createSpaceRequest);
  if (!body.ok) return errorResponse(c, body.error);
  const { registrationKey, roster, envelopes } = body.value;
  const key = parseCode(REGISTRATION_KEY, registrationKey);
  if (key === null) return errorResponse(c, protocolError("REGISTRATION_KEY_INVALID"));
  // Before the key is used up, so that a broken request does not cost the person their key.
  const checked = await checkNewSpace(roster, envelopes);
  if (!checked.ok) return errorResponse(c, checked.error);

  const { spaceId } = checked.value.roster;
  const keyHash = await hmac(c.env.REGISTRATION_KEY_PEPPER, key);
  const claimed = await claimSpace(c.env.DB, keyHash, spaceId, Date.now());
  if (!claimed.ok) return errorResponse(c, claimed.error);
  const created = await c.env.SPACES.getByName(spaceId).create(spaceId, roster, envelopes);
  return created.ok ? reply(c, { ok: true, value: { spaceId } }, 201) : reply(c, created);
});

spaces.get("/v1/spaces/:space/socket", async (c) => {
  const spaceId = readId(c, "space");
  if (!spaceId) return errorResponse(c, protocolError("SPACE_NOT_FOUND"));
  if (await isOverLimit(c.env.GENERAL_LIMIT, `socket ${clientOf(c)}`)) return rateLimited(c);
  return c.env.SPACES.getByName(spaceId).fetch(c.req.raw);
});

spaces.put("/v1/spaces/:space/recovery", async (c) => {
  const member = await readMember(c);
  if (!member) return unauthorized(c);
  const body = await readBody(c, putRecoveryRequest);
  if (!body.ok) return errorResponse(c, body.error);
  const { lookup, bundle, anchorRevision } = body.value;
  const allowed = await member.space.checkRecovery(member.deviceId, anchorRevision);
  if (allowed.ok) {
    const recovery = { spaceId: member.spaceId, bundle, anchorRevision };
    await putRecovery(c.env.DB, await sha256(lookup), recovery);
  }
  return reply(c, allowed);
});

spaces.post("/v1/recovery/find", async (c) => {
  if (await isOverLimit(c.env.SENSITIVE_LIMIT, `recover ${clientOf(c)}`)) return rateLimited(c);
  const body = await readBody(c, findRecoveryRequest);
  if (!body.ok) return errorResponse(c, body.error);
  const found = await findRecovery(c.env.DB, await sha256(body.value.lookup));
  if (!found) return reply(c, fail("SPACE_NOT_FOUND"));
  const { spaceId, bundle, anchorRevision } = found;
  const state = await c.env.SPACES.getByName(spaceId).readRecovery(anchorRevision);
  if (!state.ok) return reply(c, fail(state.error.code));
  return reply(c, { ok: true, value: { spaceId, bundle, ...state.value } });
});

spaces.post("/v1/recovery", async (c) => {
  if (await isOverLimit(c.env.SENSITIVE_LIMIT, `recover ${clientOf(c)}`)) return rateLimited(c);
  const body = await readBody(c, recoverRequest);
  if (!body.ok) return errorResponse(c, body.error);
  const { lookup, roster, envelopes } = body.value;
  const found = await findRecovery(c.env.DB, await sha256(lookup));
  const read = readRoster(roster);
  if (!found || !read.ok || read.value.roster.spaceId !== found.spaceId) {
    return reply(c, fail("SPACE_NOT_FOUND"));
  }
  return reply(c, await c.env.SPACES.getByName(found.spaceId).recover(roster, envelopes));
});
