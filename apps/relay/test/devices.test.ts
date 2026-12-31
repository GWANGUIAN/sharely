import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  createInbox,
  createRecoveryCode,
  createRecoveryKeys,
  recoverySecrets,
  sealRecovery,
} from "@sharely/crypto";
import { inboxResponse, inboxTokenResponse, inboxTokensResponse } from "@sharely/protocol";
import { addDevice, requestJson, requestText, unwrap } from "@sharely/testing";
import { describe, expect, it } from "vitest";
import { deleteOldRecovery } from "../src/repositories/recoveries.ts";
import { createRelay, createSpace, randomFile, spaceOf, textOf } from "./kit.ts";

describe("removing a device", () => {
  it("disconnects it at once and keeps it out", async () => {
    const first = await createSpace();
    const second = await addDevice(first);
    const third = await addDevice(first);
    await second.receiveRoster();
    const { token, channel } = third;
    await first.removeDevice(third.id);
    expect((await channel.next("error")).code).toBe("DEVICE_REVOKED");
    expect(await channel.closed).toBe(4003);

    await expect(third.connect()).rejects.toThrow("DEVICE_REVOKED");
    third.token = token;
    await expect(third.startBlob(crypto.randomUUID(), 1)).rejects.toThrow("DEVICE_REVOKED");
    await expect(third.requestJson("POST", "/v1/pairings", inboxResponse)).rejects.toThrow(
      "DEVICE_REVOKED",
    );

    // The others go on with the new key.
    await second.receiveRoster();
    expect(second.key).toEqual(first.key);
    await first.sendText("just us");
    expect(textOf((await second.receive()).content)).toBe("just us");
  });

  it("refuses a change that leaves the old key in use, or that comes too late", async () => {
    const first = await createSpace();
    const second = await addDevice(first);
    const recovery = (await createRecoveryKeys()).publicKeys;
    const late = await second.change({ recovery });
    await first.changeRoster({ recovery: (await createRecoveryKeys()).publicKeys });
    await second.receiveRoster();
    second.channel.send({
      type: "roster.put",
      roster: late.roster.signed,
      envelopes: late.envelopes,
    });
    expect((await second.channel.next("error")).code).toBe("REVISION_CONFLICT");
  });

  it("refuses a new key that not everyone gets", async () => {
    const first = await createSpace();
    await addDevice(first);
    const { roster, envelopes } = await first.change({ inbox: null }, true);
    first.channel.send({
      type: "roster.put",
      roster: roster.signed,
      envelopes: envelopes.slice(1),
    });
    expect((await first.channel.next("error")).code).toBe("ROSTER_INVALID");
  });
});

describe("leaving", () => {
  it("shuts a device out until the others remove it", async () => {
    const first = await createSpace();
    const second = await addDevice(first);
    second.channel.send({ type: "device.leave" });
    await second.channel.closed;
    expect((await first.channel.next("device.left")).deviceIds).toEqual([second.id]);
    await expect(second.connect()).rejects.toThrow("DEVICE_REVOKED");
    await first.removeDevice(second.id);
    expect((await first.connect()).left).toEqual([]);
  });

  it("deletes everything with the last device", async () => {
    const device = await createSpace();
    await device.sendFile("a", randomFile(10));
    device.channel.send({ type: "device.leave" });
    await device.channel.closed;
    await runDurableObjectAlarm(spaceOf(device));
    expect((await env.BLOBS.list({ prefix: `${device.spaceId}/` })).objects).toEqual([]);
    const tables = await runInDurableObject(spaceOf(device), (_, state) =>
      state.storage.sql.exec("SELECT name FROM sqlite_master WHERE name = 'events'").toArray(),
    );
    expect(tables).toEqual([]);
    await expect(device.connect()).rejects.toThrow("SPACE_NOT_FOUND");
  });
});

describe("recovery", () => {
  async function withRecovery() {
    const device = await createSpace();
    const store = async (rotate: boolean) => {
      const { keys, publicKeys } = await createRecoveryKeys();
      await device.changeRoster({ recovery: publicKeys }, rotate);
      const { lookup, bundle } = unwrap(
        await sealRecovery(createRecoveryCode(), keys, device.roster),
      );
      const anchorRevision = device.roster.roster.revision;
      const body = JSON.stringify({ lookup, bundle, anchorRevision });
      const put = () => device.request("PUT", "/recovery", body);
      const isKnown = () =>
        requestText(createRelay().transport, {
          method: "POST",
          path: "/v1/recovery/find",
          body: JSON.stringify({ lookup }),
        }).then(
          () => true,
          () => false,
        );
      return { put, isKnown };
    };
    return { device, store };
  }

  it("ends the old code when there is a new one, and keeps the new one", async () => {
    const { device, store } = await withRecovery();
    const old = await store(false);
    await old.put();
    expect(await old.isKnown()).toBe(true);
    const next = await store(true);
    await next.put();
    expect(await old.isKnown()).toBe(false);
    // What removes the old bundle can run after the new one is here.
    await deleteOldRecovery(env.DB, device.spaceId, device.roster.roster.revision);
    expect(await next.isKnown()).toBe(true);
  });

  it("does not let a late bundle replace the one of a newer code", async () => {
    const { store } = await withRecovery();
    const late = await store(false);
    const next = await store(true);
    await next.put();
    await expect(late.put()).rejects.toThrow("ROSTER_INVALID");
    expect(await next.isKnown()).toBe(true);
  });

  it("finds nothing with a wrong code", async () => {
    const lookup = unwrap(await recoverySecrets(createRecoveryCode())).lookup;
    const body = JSON.stringify({ lookup });
    const request = { method: "POST", path: "/v1/recovery/find", body } as const;
    await expect(requestText(createRelay().transport, request)).rejects.toThrow("SPACE_NOT_FOUND");
  });
});

describe("the iPhone shortcut", () => {
  async function withShortcut() {
    const device = await createSpace();
    await device.changeRoster({ inbox: await createInbox(device.key) });
    const path = `/v1/spaces/${device.spaceId}/inbox-tokens`;
    const { token, tokenId } = await device.requestJson("POST", path, inboxTokenResponse);
    const post = (body: string | Uint8Array<ArrayBuffer>, type: string) => {
      const headers = { "X-Sharely-Token": token, "Content-Type": type };
      const request = { method: "POST", path: "/v1/inbox", headers, body } as const;
      return requestJson(createRelay().transport, request, inboxResponse);
    };
    return { device, path, tokenId, post };
  }

  it("seals text and pictures for the space", async () => {
    const { device, post } = await withShortcut();
    await post("from the phone", "text/plain");
    expect(textOf((await device.receive()).content)).toBe("from the phone");

    const picture = randomFile(200_000);
    await post(picture, "image/png");
    const { item } = await device.channel.next("item.new");
    const content = await device.open(item);
    if (content.kind !== "image" || !item.blobId) throw new Error("not a picture");
    expect(await device.download(item.blobId, content.file)).toEqual(picture);
  });

  it("stops with its token, and when the shortcut is turned off", async () => {
    const { device, path, tokenId, post } = await withShortcut();
    const { tokens } = await device.requestJson("GET", path, inboxTokensResponse);
    expect(tokens.map((token) => token.tokenId)).toEqual([tokenId]);
    await device.request("DELETE", `/inbox-tokens/${tokenId}`);
    await expect(post("x", "text/plain")).rejects.toThrow("UNAUTHORIZED");

    const other = await withShortcut();
    await other.device.changeRoster({ inbox: null });
    await expect(other.post("x", "text/plain")).rejects.toThrow("UNAUTHORIZED");
  });

  it("refuses more than one chunk", async () => {
    const { post } = await withShortcut();
    await expect(post(randomFile(8 * 1024 * 1024 + 1), "image/png")).rejects.toThrow(
      "FILE_TOO_LARGE",
    );
  });
});
