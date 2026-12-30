import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  changeRoster,
  createInbox,
  createRecoveryCode,
  createRecoveryKeys,
  nextSpaceKey,
  openRecovery,
  openSpaceKey,
  recoverySecrets,
  sealForAll,
  sealRecovery,
  verifyRosterChanges,
} from "@sharely/crypto";
import {
  findRecoveryResponse,
  inboxResponse,
  inboxTokenResponse,
  inboxTokensResponse,
} from "@sharely/protocol";
import {
  addDevice,
  createIdentity,
  requestJson,
  requestText,
  unwrap,
  VirtualDevice,
} from "@sharely/testing";
import { describe, expect, it } from "vitest";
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

  it("gives a device that was offline the new key", async () => {
    const first = await createSpace();
    const second = await addDevice(first);
    const third = await addDevice(first);
    await second.receiveRoster();
    second.disconnect();
    await first.removeDevice(third.id);
    await first.sendText("after the change");
    await second.connect();
    const [event] = await second.sync();
    if (event?.type !== "item") throw new Error("nothing arrived");
    expect(textOf(await second.open(event.item))).toBe("after the change");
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
    await expect(device.connect()).rejects.toThrow("404");
  });
});

describe("recovery", () => {
  it("lets a new device in with the recovery code alone", async () => {
    const lost = await createSpace();
    const code = createRecoveryCode();
    const { keys, publicKeys } = await createRecoveryKeys();
    await lost.changeRoster({ recovery: publicKeys });
    const { lookup, bundle } = unwrap(await sealRecovery(code, keys, lost.roster));
    const anchorRevision = lost.roster.roster.revision;
    await lost.request("PUT", "/recovery", JSON.stringify({ lookup, bundle, anchorRevision }));
    await addDevice(lost); // The roster moves on after the bundle was made.

    const relay = createRelay();
    const find = JSON.stringify({ lookup: unwrap(await recoverySecrets(code)).lookup });
    const request = { method: "POST", path: "/v1/recovery/find", body: find } as const;
    const found = await requestJson(relay.transport, request, findRecoveryResponse);
    const opened = unwrap(await openRecovery(code, found.bundle));
    const current = unwrap(await verifyRosterChanges(opened.anchor, found.rosters));
    if (!found.envelope) throw new Error("no key for the recovery code");
    const { keyCheck, devices } = current.roster;
    const key = unwrap(
      await openSpaceKey(found.spaceId, found.envelope, opened.keys.agree, keyCheck),
    );
    expect(key).toEqual(lost.key);

    const { device, keys: own } = await createIdentity("new");
    const signer = { id: "recovery", keys: opened.keys };
    const next = nextSpaceKey(key);
    const change = { devices: [...devices.slice(1), device] }; // Without the lost one.
    const roster = unwrap(await changeRoster(current, change, next, signer));
    const envelopes = unwrap(await sealForAll(roster.roster, next));
    const body = JSON.stringify({ lookup, roster: roster.signed, envelopes });
    await requestText(relay.transport, { method: "POST", path: "/v1/recovery", body });

    await expect(lost.connect()).rejects.toThrow("DEVICE_REVOKED");
    const recovered = new VirtualDevice(relay, { device, keys: own, roster, key: next });
    await recovered.connect();
    await recovered.sendText("back again");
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
