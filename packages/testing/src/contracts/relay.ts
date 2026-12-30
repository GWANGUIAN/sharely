import { CHUNK_BYTES } from "@sharely/core";
import {
  changeRoster,
  createFile,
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
  blobResponse,
  findRecoveryResponse,
  type ItemContent,
  type UnknownContent,
} from "@sharely/protocol";
import { describe, expect, it } from "vitest";
import type { RelayAddress } from "../virtual-device.ts";
import {
  createIdentity,
  requestJson,
  requestText,
  unwrap,
  VirtualDevice,
} from "../virtual-device.ts";
import { addDevice, findPairing, invite, join } from "../virtual-pairing.ts";

export interface RelayHarness {
  /** Each call is another person, so that limits for one address do not add up. */
  relay(): RelayAddress;
  createRegistrationKey(): Promise<string>;
}

const textOf = (content: ItemContent | UnknownContent) =>
  "text" in content ? content.text : undefined;

/** With a loop: `Uint8Array.from` takes seconds for megabytes on a slow computer. */
function patterned(size: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  for (let index = 0; index < size; index++) bytes[index] = index % 251;
  return bytes;
}

/** What devices rely on. The fake relay is only worth something while it behaves like the real one. */
export function relayContract(name: string, harness: RelayHarness) {
  const createSpace = async () => {
    const key = await harness.createRegistrationKey();
    const device = await VirtualDevice.createSpace(harness.relay(), key);
    await device.connect();
    return device;
  };
  const twoDevices = async () => {
    const first = await createSpace();
    return { first, second: await addDevice(first) };
  };

  describe(`relay contract: ${name}`, () => {
    it("delivers text at once and tells the sender", async () => {
      const { first, second } = await twoDevices();
      const sent = await first.sendText("안녕하세요");
      expect(textOf((await second.receive()).content)).toBe("안녕하세요");
      const { itemId, deviceIds } = await first.channel.next("item.delivered");
      expect({ itemId, deviceIds }).toEqual({ itemId: sent.itemId, deviceIds: [second.id] });
    });

    it("delivers only to the chosen devices", async () => {
      const { first, second } = await twoDevices();
      const third = await addDevice(first);
      await second.receiveRoster();
      await first.sendText("for the third", [third.id]);
      await first.sendText("for both");
      expect(textOf((await second.receive()).content)).toBe("for both");
      expect(textOf((await third.receive()).content)).toBe("for the third");
    });

    it("keeps items for a device that is offline, in order and in batches", async () => {
      const { first, second } = await twoDevices();
      second.disconnect();
      const texts = Array.from({ length: 130 }, (_, index) => `${index}`);
      for (const text of texts) await first.sendText(text);
      await second.connect();
      const events = await second.sync();
      const items = events.flatMap((event) => (event.type === "item" ? [event.item] : []));
      const contents = await Promise.all(items.map((item) => second.open(item)));
      expect(contents.map(textOf)).toEqual(texts);
      expect(await second.sync()).toEqual([]);
    });

    it("stores the same item only once", async () => {
      const { first } = await twoDevices();
      const item = await first.seal({ kind: "text", text: "again" });
      expect(await first.put(item)).toBe(await first.put(item));
    });

    it("refuses items in the name of another device, with an old key, or that expired", async () => {
      const { first, second } = await twoDevices();
      const item = await second.seal({ kind: "text", text: "x" });
      await expect(first.put(item)).rejects.toThrow("INVALID_MESSAGE");
      const own = await first.seal({ kind: "text", text: "x" });
      await expect(first.put({ ...own, epoch: 7 })).rejects.toThrow("EPOCH_OUTDATED");
      await expect(first.put({ ...own, expiresAt: 1 })).rejects.toThrow("ITEM_EXPIRED");
      const tooLong = { ...own, expiresAt: own.expiresAt + 1 };
      await expect(first.put(tooLong)).rejects.toThrow("INVALID_MESSAGE");
    });

    it("deletes an item everywhere, and tells who comes later", async () => {
      const { first, second } = await twoDevices();
      const item = await first.seal({ kind: "text", text: "oops" });
      await first.put(item);
      const { itemId } = item;
      await second.channel.next("item.new");
      second.channel.send({ type: "item.delete", itemId });
      expect((await first.channel.next("item.deleted")).itemId).toBe(itemId);
      expect((await second.channel.next("item.deleted")).itemId).toBe(itemId);
      expect(await second.sync()).toMatchObject([{ type: "deleted", itemId }]);
      // Deleting it again, or sending it again, tells only the one who asks.
      first.channel.send({ type: "item.delete", itemId });
      expect((await first.channel.next("item.deleted")).itemId).toBe(itemId);
      first.channel.send({ type: "item.put", item });
      expect((await first.channel.next("item.deleted")).itemId).toBe(itemId);
    });

    it("does not show a new device what was sent before it joined", async () => {
      const { first } = await twoDevices();
      await first.sendText("before");
      expect(await (await addDevice(first)).sync()).toEqual([]);
    });

    it("limits how fast one device can send", async () => {
      const { first } = await twoDevices();
      for (let count = 0; count < 400; count++) first.channel.send({ type: "token.request" });
      const { code, retryAfterMs } = await first.channel.next("error");
      expect(code).toBe("RATE_LIMITED");
      expect(retryAfterMs).toBeGreaterThan(0);
    });

    it("answers a broken message without closing, and skips unknown ones", async () => {
      const { first } = await twoDevices();
      first.channel.sendText('{"v":1,"type":"item.put"}');
      expect((await first.channel.next("error")).code).toBe("INVALID_MESSAGE");
      first.channel.sendText('{"v":1,"type":"from.the.future"}');
      await first.sendText("fine");
    });

    it("replaces the old connection of a device", async () => {
      const { first } = await twoDevices();
      const { channel } = first;
      await first.connect();
      expect(await channel.closed).toBe(4001);
      await first.sendText("on the new one");
    });

    it("continues an upload where it stopped, and delivers the file", async () => {
      const { first, second } = await twoDevices();
      const bytes = patterned(2 * CHUNK_BYTES + 5);
      const blobId = crypto.randomUUID();
      const file = createFile(bytes.length);
      await first.startBlob(blobId, bytes.length);
      await first.uploadChunk(blobId, file, 0, bytes);
      await first.uploadChunk(blobId, file, 2, bytes);
      await first.connect();
      const status = { size: bytes.length, chunks: 3, received: [0, 2] };
      expect(await first.startBlob(blobId, bytes.length)).toEqual(status);
      const path = `/v1/spaces/${first.spaceId}/blobs/${blobId}`;
      expect(await first.requestJson("GET", path, blobResponse)).toEqual(status);
      const item = await first.seal({ kind: "file", name: "a", mime: "b", file }, { blobId });
      await expect(first.put(item)).rejects.toThrow("BLOB_NOT_FOUND");
      await first.uploadChunk(blobId, file, 1, bytes);
      await first.put(item);
      await second.channel.next("item.new");
      const received = await second.download(blobId, file);
      expect(received.length).toBe(bytes.length);
      // `toEqual` takes seconds for this many bytes.
      expect(received.every((byte, index) => byte === bytes[index])).toBe(true);
      // Everyone has it now.
      second.channel.send({ type: "item.ack", itemIds: [item.itemId] });
      await first.channel.next("item.delivered");
    });

    it("refuses chunks of the wrong size, index or device, and cancels", async () => {
      const { first, second } = await twoDevices();
      const blobId = crypto.randomUUID();
      await first.startBlob(blobId, 100);
      const put = (device: VirtualDevice, index: number, size: number) =>
        device.request("PUT", `/blobs/${blobId}/${index}`, new Uint8Array(size));
      await expect(put(first, 0, 100)).rejects.toThrow("INVALID_MESSAGE");
      await expect(put(first, 1, 128)).rejects.toThrow("BLOB_NOT_FOUND");
      await expect(put(second, 0, 128)).rejects.toThrow("BLOB_NOT_FOUND");
      await put(first, 0, 128);
      await expect(second.request("GET", `/blobs/${blobId}/0`)).rejects.toThrow("BLOB_NOT_FOUND");
      await first.request("DELETE", `/blobs/${blobId}`);
      await expect(put(first, 0, 128)).rejects.toThrow("BLOB_NOT_FOUND");
      first.token = "wrong";
      await expect(put(first, 0, 128)).rejects.toThrow("UNAUTHORIZED");
    });

    it("disconnects a removed device at once and keeps it out", async () => {
      const { first, second } = await twoDevices();
      const third = await addDevice(first);
      await second.receiveRoster();
      const { channel } = third;
      await first.removeDevice(third.id);
      expect((await channel.next("error")).code).toBe("DEVICE_REVOKED");
      expect(await channel.closed).toBe(4003);
      await expect(third.connect()).rejects.toThrow("DEVICE_REVOKED");
      // The others go on with the new key.
      await second.receiveRoster();
      expect(second.key).toEqual(first.key);
      await first.sendText("just us");
      expect(textOf((await second.receive()).content)).toBe("just us");
    });

    it("gives a device that was offline the new key", async () => {
      const { first, second } = await twoDevices();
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

    it("lets only the first of two changes of the roster through", async () => {
      const { first, second } = await twoDevices();
      const devices = first.roster.roster.devices.map((device) => ({ ...device, name: "new" }));
      const late = await second.change({ devices });
      await first.changeRoster({ devices });
      await second.receiveRoster();
      const { roster, envelopes } = late;
      second.channel.send({ type: "roster.put", roster: roster.signed, envelopes });
      expect((await second.channel.next("error")).code).toBe("REVISION_CONFLICT");
    });

    it("shuts out a device that left, until the others remove it", async () => {
      const { first, second } = await twoDevices();
      second.channel.send({ type: "device.leave" });
      await second.channel.closed;
      expect((await first.channel.next("device.left")).deviceIds).toEqual([second.id]);
      await expect(second.connect()).rejects.toThrow("DEVICE_REVOKED");
      expect((await first.connect()).left).toEqual([second.id]);
      await first.removeDevice(second.id);
      expect((await first.connect()).left).toEqual([]);
    });

    it.each(["link", "code"] as const)("lets a device in by %s, once", async (way) => {
      const host = await createSpace();
      const invitation = await invite(host);
      const from = way === "link" ? { link: invitation.link } : { code: invitation.code };
      const [guest] = await Promise.all([join(harness.relay(), from), invitation.admit()]);
      await guest.connect();
      await guest.sendText("hello");
      expect(textOf((await host.receive()).content)).toBe("hello");
      const again = findPairing(harness.relay(), invitation.code);
      await expect(again).rejects.toThrow("PAIRING_NOT_FOUND");
    });

    it("lets a new device in with the recovery code alone", async () => {
      const lost = await createSpace();
      const code = createRecoveryCode();
      const { keys, publicKeys } = await createRecoveryKeys();
      await lost.changeRoster({ recovery: publicKeys });
      const { lookup, bundle } = unwrap(await sealRecovery(code, keys, lost.roster));
      const anchorRevision = lost.roster.roster.revision;
      await lost.request("PUT", "/recovery", JSON.stringify({ lookup, bundle, anchorRevision }));
      await addDevice(lost); // The roster moves on after the bundle was made.

      const relay = harness.relay();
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
  });
}
