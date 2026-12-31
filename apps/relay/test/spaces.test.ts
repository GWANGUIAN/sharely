import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { sign } from "@sharely/crypto";
import { authBytes, parseServerMessage } from "@sharely/protocol";
import { RelayChannel, unwrap, VirtualDevice } from "@sharely/testing";
import { describe, expect, it, vi } from "vitest";
import { createRegistrationKey, createRelay, createSpace, spaceOf } from "./kit.ts";

const create = (key: string) => VirtualDevice.createSpace(createRelay(), key);

describe("registration keys", () => {
  it("creates a space with a valid key", async () => {
    const device = await create(await createRegistrationKey());
    expect(await device.connect()).toMatchObject({ seq: 0, revision: 1, left: [] });
  });

  it.each([
    ["missing", async () => ""],
    ["unknown", async () => "SHRL-2222-2222-2222-2222"],
    ["revoked", () => createRegistrationKey({ revokedAt: 1 })],
    ["expired", () => createRegistrationKey({ expiresAt: Date.now() - 1 })],
  ])("refuses a key that is %s", async (_, key) => {
    await expect(create(await key())).rejects.toThrow("REGISTRATION_KEY_INVALID");
  });

  it("refuses a key that is used up, even after its space was deleted", async () => {
    const key = await createRegistrationKey();
    const device = await create(key);
    await expect(create(key)).rejects.toThrow("REGISTRATION_KEY_USED");
    await device.connect();
    device.channel.send({ type: "device.leave" });
    await device.channel.closed;
    await expect(create(key)).rejects.toThrow("REGISTRATION_KEY_USED");
  });

  it("never gives out more spaces than allowed at the same time", async () => {
    const key = await createRegistrationKey({ maxUses: 2 });
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => create(key)));
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(2);
  });

  it("does not use up the key for a broken request", async () => {
    const key = await createRegistrationKey();
    const { transport } = createRelay();
    const roster = { body: "AAAA", signature: "A".repeat(86) };
    const body = JSON.stringify({ registrationKey: key, roster, envelopes: [] });
    const request = { method: "POST", path: "/v1/spaces", body } as const;
    const { status } = unwrap(await transport.request(request));
    expect(status).toBe(400);
    await expect(create(key)).resolves.toBeDefined();
  });
});

describe("logging in", () => {
  it("refuses a signature of another key and of another challenge", async () => {
    const device = await createSpace();
    const stranger = await createSpace();
    const { audience, transport } = device.relay;
    const { spaceId, id: deviceId } = device;
    for (const keys of [stranger.keys, device.keys]) {
      const path = `/v1/spaces/${spaceId}/socket`;
      const channel = await RelayChannel.open(transport, path, parseServerMessage);
      const { challenge } = await channel.next("auth.challenge");
      const signed = keys === device.keys ? `${challenge.slice(0, -4)}AAAA` : challenge;
      const bytes = authBytes({ audience, spaceId, deviceId, challenge: signed });
      channel.send({ type: "auth", spaceId, deviceId, signature: await sign(keys, bytes) });
      await expect(channel.next("auth.ok")).rejects.toThrow("UNAUTHORIZED");
      expect(await channel.closed).toBe(4003);
    }
  });

  it("closes a connection that does not log in", async () => {
    const device = await createSpace();
    const { relay, spaceId } = device;
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      const path = `/v1/spaces/${spaceId}/socket`;
      const channel = await RelayChannel.open(relay.transport, path, parseServerMessage);
      await channel.next("auth.challenge");
      await runInDurableObject(spaceOf(device), () => vi.advanceTimersByTime(5_000) && undefined);
      expect(await channel.closed).toBe(4000);
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers for an unknown space without creating one", async () => {
    const { transport } = createRelay();
    const spaceId = crypto.randomUUID();
    const messages: string[] = [];
    const closed = new Promise<number>((resolve) => {
      const listener = { onMessage: (text: string) => messages.push(text), onClose: resolve };
      void transport.connect(`/v1/spaces/${spaceId}/socket`, listener);
    });
    expect(await closed).toBe(4003);
    expect(messages.map((text) => JSON.parse(text))).toMatchObject([
      { type: "error", code: "SPACE_NOT_FOUND" },
    ]);
    const tables = await runInDurableObject(env.SPACES.getByName(spaceId), (_, state) =>
      state.storage.sql.exec("SELECT name FROM sqlite_master WHERE name = 'events'").toArray(),
    );
    expect(tables).toEqual([]);
  });

  it("replaces an older connection of the same device", async () => {
    const device = await createSpace();
    const old = device.channel;
    await device.connect();
    expect(await old.closed).toBe(4001);
    await device.sendText("still here");
  });

  it("answers when a device closes the connection", async () => {
    const { channel } = await createSpace();
    channel.close();
    expect(await channel.closed).toBe(1000);
  });

  it("gives a new token on request, and refuses a changed one", async () => {
    const device = await createSpace();
    device.channel.send({ type: "token.request" });
    device.token = (await device.channel.next("token.new")).token;
    await device.startBlob(crypto.randomUUID(), 1);
    device.token = `${device.token.slice(0, -4)}AAAA`;
    await expect(device.startBlob(crypto.randomUUID(), 1)).rejects.toThrow("UNAUTHORIZED");
  });

  it("refuses a token for another space", async () => {
    const [device, other] = [await createSpace(), await createSpace()];
    const { transport } = device.relay;
    const answer = await transport.request({
      method: "POST",
      path: `/v1/spaces/${other.spaceId}/blobs`,
      headers: { Authorization: `Bearer ${device.token}` },
      body: JSON.stringify({ blobId: crypto.randomUUID(), size: 1 }),
    });
    const { status } = unwrap(answer);
    expect(status).toBe(401);
  });
});

describe("requests", () => {
  it("limits how often one address can try registration keys", async () => {
    const relay = createRelay();
    const tries = Array.from({ length: 12 }, () =>
      VirtualDevice.createSpace(relay, "SHRL-2222-2222-2222-2222").catch(String),
    );
    const errors = await Promise.all(tries);
    expect(errors.filter((error) => String(error).includes("RATE_LIMITED"))).toHaveLength(2);
  });

  it("refuses web pages of other sites and answers our own", async () => {
    const { transport } = createRelay();
    const status = async (Origin: string) =>
      unwrap(await transport.request({ method: "GET", path: "/healthz", headers: { Origin } }))
        .status;
    expect(await status("https://example.com")).toBe(401);
    expect(await status("https://app.sharely.stream")).toBe(200);
    expect(await status("http://localhost:5173")).toBe(200);
    expect(await status("http://localhost:5173.example.com")).toBe(401);
  });

  it("refuses a body that is too large", async () => {
    const { transport } = createRelay();
    const body = "x".repeat(600 * 1024);
    const request = { method: "POST", path: "/v1/spaces", body } as const;
    const { status } = unwrap(await transport.request(request));
    expect(status).toBe(400);
  });

  it("reports its health", async () => {
    const { transport } = createRelay();
    const answer = unwrap(await transport.request({ method: "GET", path: "/healthz" }));
    expect(answer.status).toBe(200);
    expect(env.VERSION.id).toBeDefined();
  });
});
