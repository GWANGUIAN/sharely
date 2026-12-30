import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { addDevice, type VirtualDevice } from "@sharely/testing";
import { describe, expect, it } from "vitest";
import { createSpace, spaceOf, textOf } from "./kit.ts";

/** What is stored in the space. */
const rows = (device: VirtualDevice, query: string) =>
  runInDurableObject(spaceOf(device), (_, state) => state.storage.sql.exec(query).toArray());

const expireEverything = (device: VirtualDevice) =>
  runInDurableObject(spaceOf(device), (_, state) => {
    state.storage.sql.exec("UPDATE events SET purge_at = 1");
  });

async function twoDevices() {
  const first = await createSpace();
  return { first, second: await addDevice(first) };
}

describe("items", () => {
  it("delivers text at once and tells the sender", async () => {
    const { first, second } = await twoDevices();
    const sent = await first.sendText("안녕하세요");
    const { content } = await second.receive();
    expect(textOf(content)).toBe("안녕하세요");
    const { itemId, deviceIds } = await first.channel.next("item.delivered");
    expect({ itemId, deviceIds }).toEqual({ itemId: sent.itemId, deviceIds: [second.id] });
    // Everyone has it, so the relay forgets even the ciphertext.
    expect(await rows(first, "SELECT kind, payload FROM events")).toEqual([
      { kind: "done", payload: null },
    ]);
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

  it("keeps items for a device that is offline, in order", async () => {
    const { first, second } = await twoDevices();
    second.disconnect();
    await first.channel.next("presence");
    for (const text of ["one", "two", "three"]) await first.sendText(text);
    await second.connect();
    const events = await second.sync();
    const items = events.flatMap((event) => (event.type === "item" ? [event.item] : []));
    const contents = await Promise.all(items.map((item) => second.open(item)));
    expect(contents.map(textOf)).toEqual(["one", "two", "three"]);
    expect(await second.sync()).toEqual([]);
  });

  it("syncs more than one batch", async () => {
    const { first, second } = await twoDevices();
    second.disconnect();
    for (let count = 0; count < 130; count++) await first.sendText(`${count}`);
    await second.connect();
    expect(await second.sync()).toHaveLength(130);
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

  it("deletes an item everywhere", async () => {
    const { first, second } = await twoDevices();
    const { itemId } = await first.sendText("oops");
    await second.channel.next("item.new");
    second.channel.send({ type: "item.delete", itemId });
    expect((await first.channel.next("item.deleted")).itemId).toBe(itemId);
    expect((await second.channel.next("item.deleted")).itemId).toBe(itemId);
    expect(await rows(first, "SELECT kind, payload FROM events")).toEqual([
      { kind: "deleted", payload: null },
    ]);
    second.seq = 0;
    expect(await second.sync()).toMatchObject([{ type: "deleted", itemId }]);
  });

  it("does not show a new device what was sent before it joined", async () => {
    const { first } = await twoDevices();
    await first.sendText("before");
    const third = await addDevice(first);
    expect(await third.sync()).toEqual([]);
  });

  it("limits how fast one device can send", async () => {
    const { first } = await twoDevices();
    for (let count = 0; count < 330; count++) first.channel.send({ type: "token.request" });
    const { code, retryAfterMs } = await first.channel.next("error");
    expect(code).toBe("RATE_LIMITED");
    expect(retryAfterMs).toBeGreaterThan(0);
  });

  it("answers a broken message without closing", async () => {
    const { first } = await twoDevices();
    first.channel.sendText('{"v":1,"type":"item.put"}');
    expect((await first.channel.next("error")).code).toBe("INVALID_MESSAGE");
    first.channel.sendText('{"v":1,"type":"from.the.future"}');
    await first.sendText("fine");
  });
});

describe("a relay that slept", () => {
  it("keeps connections and numbers", async () => {
    const { first, second } = await twoDevices();
    const before = await first.put(await first.seal({ kind: "text", text: "before" }));
    await second.receive();
    await evictDurableObject(spaceOf(first), { webSockets: "hibernate" });
    const after = await first.put(await first.seal({ kind: "text", text: "after" }));
    expect(after).toBe(before + 1);
    expect(textOf((await second.receive()).content)).toBe("after");
  });

  it("never uses a number twice, even when everything expired", async () => {
    const { first } = await twoDevices();
    const before = await first.put(await first.seal({ kind: "text", text: "before" }));
    await expireEverything(first);
    await runDurableObjectAlarm(spaceOf(first));
    expect(await rows(first, "SELECT * FROM events")).toEqual([]);
    await evictDurableObject(spaceOf(first));
    const after = await first.put(await first.seal({ kind: "text", text: "after" }));
    expect(after).toBe(before + 1);
  });
});
