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
