import { createBlobRequest, protocolError } from "@sharely/protocol";
import { Hono } from "hono";
import { chunkKey } from "../blob-storage.ts";
import {
  type AppContext,
  type AppEnv,
  errorResponse,
  readBody,
  readId,
  readMember,
  reply,
  unauthorized,
} from "./http.ts";

export const blobs = new Hono<AppEnv>();

const notFound = (c: AppContext) => errorResponse(c, protocolError("BLOB_NOT_FOUND"));

function readChunk(c: AppContext) {
  const blobId = readId(c, "blob");
  const index = c.req.param("index") ?? "";
  return blobId && /^(0|[1-9]\d{0,5})$/.test(index) ? { blobId, index: Number(index) } : null;
}

blobs.post("/v1/spaces/:space/blobs", async (c) => {
  const member = await readMember(c);
  if (!member) return unauthorized(c);
  const body = await readBody(c, createBlobRequest);
  if (!body.ok) return errorResponse(c, body.error);
  return reply(c, await member.space.startBlob(member.deviceId, body.value), 201);
});

blobs.get("/v1/spaces/:space/blobs/:blob", async (c) => {
  const member = await readMember(c);
  if (!member) return unauthorized(c);
  const blobId = readId(c, "blob");
  return blobId ? reply(c, await member.space.blobStatus(member.deviceId, blobId)) : notFound(c);
});

blobs.delete("/v1/spaces/:space/blobs/:blob", async (c) => {
  const member = await readMember(c);
  if (!member) return unauthorized(c);
  const blobId = readId(c, "blob");
  return blobId ? reply(c, await member.space.cancelBlob(member.deviceId, blobId)) : notFound(c);
});

blobs.put("/v1/spaces/:space/blobs/:blob/:index", async (c) => {
  const member = await readMember(c);
  if (!member) return unauthorized(c);
  const chunk = readChunk(c);
  if (!chunk) return notFound(c);
  const { blobId, index } = chunk;
  const expected = await member.space.expectChunk(member.deviceId, blobId, index);
  if (!expected.ok) return errorResponse(c, expected.error);
  const { body } = c.req.raw;
  if (!body || Number(c.req.header("Content-Length")) !== expected.value) {
    return errorResponse(c, protocolError("INVALID_MESSAGE"));
  }
  const key = chunkKey(member.spaceId, blobId, index);
  // Goes through without being read here. A free plan allows only 10 ms of work for each request.
  await c.env.BLOBS.put(key, body);
  if (await member.space.confirmChunk(member.deviceId, blobId, index)) {
    return reply(c, { ok: true, value: undefined });
  }
  await c.env.BLOBS.delete(key);
  return notFound(c);
});

blobs.get("/v1/spaces/:space/blobs/:blob/:index", async (c) => {
  const member = await readMember(c);
  if (!member) return unauthorized(c);
  const chunk = readChunk(c);
  if (!chunk) return notFound(c);
  const { blobId, index } = chunk;
  const allowed = await member.space.allowDownload(member.deviceId, blobId, index);
  if (!allowed.ok) return errorResponse(c, allowed.error);
  const stored = await c.env.BLOBS.get(chunkKey(member.spaceId, blobId, index));
  if (!stored) return notFound(c);
  return new Response(stored.body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(stored.size),
      "Cache-Control": "no-store",
    },
  });
});
