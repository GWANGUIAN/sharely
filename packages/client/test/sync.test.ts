import { err } from "@sharely/core";
import type { DatabasePort } from "@sharely/platform";
import { unwrap } from "@sharely/testing";
import { describe, expect, it } from "vitest";
import { openClient } from "../src/index.ts";
import { createWorld, type TestDevice, type World } from "./world.ts";

const DAY = 24 * 60 * 60 * 1000;

async function twoDevices(world: World) {
  const pc = await world.device("pc");
  return { pc, phone: await world.device("phone", pc) };
}

const storedFor = (world: World, device: TestDevice) =>
  world.relay.space(device.spaceId).items.waiting;

describe("sending", () => {
  it("saves first and tells which devices have it", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    const itemId = await pc.send("hello");
    expect(pc.stepOf(itemId)).toBe("queued");
    await world.until(() => phone.received.length === 1);
    const delivered = () => pc.item(itemId).state;
    await world.until(() => JSON.stringify(delivered()).includes(phone.client.deviceId));
    expect(delivered()).toEqual({ step: "sent", deliveredTo: [phone.client.deviceId] });
    expect(phone.received).toEqual(["hello"]);
  });

  it("sends what was written offline in order, after a restart", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    pc.network.offline();
    const texts = Array.from({ length: 120 }, (_, index) => `note ${index}`);
    for (const text of texts.slice(0, 60)) await pc.send(text);
    pc.crash();
    pc.network.offline();
    await pc.open();
    for (const text of texts.slice(60)) await pc.send(text);
    pc.crash();
    await pc.open();
    await world.until(() => phone.received.length === 120);
    const order = world.relay.space(pc.spaceId).items.order;
    const ids = pc.items.map(({ itemId }) => itemId).reverse();
    expect(order).toEqual(ids);
    expect(phone.received).toEqual(texts);
  });

  it("sends an item once although its confirmation got lost", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    const itemId = await pc.send("once");
    await world.until(() => phone.received.length === 1);
    pc.crash(); // Before `item.stored` arrives, or shortly after.
    await pc.open();
    await world.until(() => pc.stepOf(itemId) === "sent");
    await world.clock.advance(60_000);
    expect(phone.received).toEqual(["once"]);
  });

  it("encrypts again when the key changed while the item waited", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    const old = await world.device("old", pc);
    phone.network.offline();
    await phone.send("written with the old key");
    await world.settle(pc.client.removeDevice(old.client.deviceId));
    phone.network.online();
    await world.until(() => pc.received.length === 1);
    expect(pc.received).toEqual(["written with the old key"]);
  });

  it("keeps sending when the key changes in the middle", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    const old = await world.device("old", pc);
    const removal = pc.client.removeDevice(old.client.deviceId);
    const texts = Array.from({ length: 50 }, (_, index) => `${index}`);
    for (const text of texts) {
      await phone.send(text);
      if (text === "20") await world.clock.advance(30);
    }
    unwrap(await world.settle(removal));
    await world.until(() => pc.received.length === 50);
    expect(pc.received).toEqual(texts);
  });

  it("keeps the order when the new key arrives before the refusals", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    const old = await world.device("old", pc);
    void pc.client.removeDevice(old.client.deviceId);
    await world.until(() => world.relay.space(pc.spaceId).current.epoch === 2);
    for (const text of ["1", "2", "3"]) await phone.send(text); // Still with the old key.
    await world.until(() => phone.client.devices.get().length === 2);
    await phone.send("4");
    await world.until(() => pc.received.length === 4);
    expect(pc.received).toEqual(["1", "2", "3", "4"]);
  });

  it("gets a thousand notes through the speed limit of the relay", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    pc.network.offline();
    for (let count = 0; count < 1_000; count++) await pc.send(`${count}`);
    pc.network.online();
    await world.until(() => phone.received.length === 1_000);
    expect(new Set(phone.received).size).toBe(1_000);
  }, 60_000);

  it("says so when an item waited longer than it may live, and can send it anew", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    pc.network.offline();
    const itemId = await pc.send("old news");
    await world.clock.advance(8 * DAY);
    pc.network.online();
    await world.until(() => pc.stepOf(itemId) === "failed");
    expect(pc.item(itemId).state).toMatchObject({ step: "failed", reason: "expired" });
    unwrap(await pc.client.retry(itemId));
    await world.until(() => phone.received.length === 1);
  }, 60_000);

  it("reports a full disk instead of pretending", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    pc.database.failWrites("full");
    expect(await pc.client.sendText("lost?")).toEqual({ ok: false, error: "storage-full" });
    expect(pc.items).toEqual([]);
  });
});

describe("receiving", () => {
  it("gets what it missed, also when more arrives meanwhile", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    phone.network.offline();
    const texts = Array.from({ length: 260 }, (_, index) => `${index}`);
    for (const text of texts.slice(0, 230)) await pc.send(text);
    await world.until(() => storedFor(world, pc) === 230);
    phone.network.online();
    await world.until(() => phone.client.connection.get().step === "syncing");
    for (const text of texts.slice(230)) await pc.send(text);
    await world.until(() => phone.received.length === 260);
    await phone.ready();
    expect(phone.received).toEqual(texts);
  });

  it("confirms again when the app ended before the relay heard it", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    const itemId = await pc.send("hello");
    await world.until(() => phone.received.length === 1);
    phone.crash(); // It is saved, but the confirmation never left.
    await world.clock.advance(5_000);
    expect(storedFor(world, pc)).toBe(1);
    await phone.open();
    await world.until(() => storedFor(world, pc) === 0);
    expect(phone.received).toEqual(["hello"]);
    expect(pc.item(itemId).state).toMatchObject({ step: "sent" });
  });

  it("does not confirm what it could not save, and gets it later", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    phone.database.failWrites("unavailable");
    await pc.send("important");
    await world.until(() => phone.problems.length > 0);
    await world.clock.advance(30_000);
    expect(storedFor(world, pc)).toBe(1);
    expect(phone.received).toEqual([]);
    phone.database.failWrites(null);
    await world.until(() => phone.received.length === 1);
    await world.until(() => storedFor(world, pc) === 0);
  });

  it("ignores an item that comes twice, even after it was removed here", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    const itemId = await pc.send("again?");
    await world.until(() => phone.received.length === 1);
    const { items } = world.relay.space(pc.spaceId);
    items.repeat(itemId);
    await world.clock.advance(5_000);
    expect(phone.received).toEqual(["again?"]);
    unwrap(await phone.client.remove(itemId));
    await phone.restart();
    await phone.ready();
    items.repeat(itemId);
    await world.clock.advance(5_000);
    expect(phone.received).toEqual([]);
  });

  it("ignores an item that comes again after its time here was over", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    unwrap(await phone.client.updateSettings({ keepMs: DAY }));
    const itemId = await pc.send("old");
    await world.until(() => phone.received.length === 1);
    await world.clock.advance(2 * DAY);
    expect(phone.items).toEqual([]);
    world.relay.space(pc.spaceId).items.repeat(itemId);
    await phone.restart();
    await phone.ready();
    world.relay.space(pc.spaceId).items.repeat(itemId);
    await world.clock.advance(5_000);
    expect(phone.items).toEqual([]);
  }, 30_000);

  it("skips what it cannot open and goes on", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    await pc.send("good 1");
    await world.until(() => phone.received.length === 1);
    world.relay.space(pc.spaceId).items.damageNext();
    await pc.send("damaged");
    await pc.send("good 2");
    await world.until(() => phone.received.length === 2);
    expect(phone.received).toEqual(["good 1", "good 2"]);
    expect(phone.problems).toMatchObject([{ kind: "item-unreadable", reason: "decrypt-failed" }]);
  });
});

describe("deleting", () => {
  it("deletes everywhere, also on a device that was offline", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    const itemId = await pc.send("oops");
    await world.until(() => phone.received.length === 1);
    phone.network.offline();
    unwrap(await pc.client.remove(itemId));
    expect(pc.items).toEqual([]);
    await world.clock.advance(5_000);
    phone.network.online();
    await world.until(() => phone.items.length === 0);
  });

  it("deletes later when it is offline now, and after a restart", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    const itemId = await pc.send("oops");
    await world.until(() => phone.received.length === 1);
    phone.network.offline();
    unwrap(await phone.client.remove(itemId));
    phone.crash();
    await phone.open();
    await world.until(() => pc.items.length === 0);
  });

  it("does not send an item that was deleted while it waited", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    pc.network.offline();
    const itemId = await pc.send("never mind");
    await pc.send("this one");
    unwrap(await pc.client.remove(itemId));
    pc.network.online();
    await world.until(() => phone.received.length === 1);
    await world.clock.advance(5_000);
    expect(phone.received).toEqual(["this one"]);
  });

  it("deletes an item whose confirmation is still on the way", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    const itemId = await pc.send("too fast");
    await world.until(() => storedFor(world, pc) === 1);
    unwrap(await pc.client.remove(itemId));
    await world.clock.advance(10_000);
    expect(pc.items).toEqual([]);
    expect(phone.items).toEqual([]);
  });
});

describe("the iPhone shortcut", () => {
  it("opens items from before and after a change of the key", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    const old = await world.device("old", pc);
    unwrap(await world.settle(pc.client.setShortcut(true)));
    phone.network.offline();
    const { spaceId } = pc;
    const send = (text: string) =>
      world.relay.receiveShortcut(spaceId, "text/plain", new TextEncoder().encode(text));
    await send("before");
    unwrap(await world.settle(pc.client.removeDevice(old.client.deviceId)));
    await send("after");
    phone.network.online();
    await world.until(() => phone.received.length === 2);
    expect(phone.received).toEqual(["before", "after"]);
    expect(phone.items[0]?.senderId).toBeNull();
  });
});

describe("many devices on a bad network", () => {
  const seeds = Array.from({ length: 12 }, (_, index) => index + 1);

  it.each(seeds)(
    "loses and repeats nothing (seed %i)",
    async (seed) => {
      const world = createWorld(seed);
      const pc = await world.device("pc");
      const devices = [pc, await world.device("phone", pc), await world.device("laptop", pc)];
      for (const { network } of devices) network.lossRate = 0.01;
      const expected = new Map(devices.map((device) => [device, [] as string[]]));

      for (let count = 0; count < 100; count++) {
        await Promise.all(devices.map((device, index) => device.send(`${index}:${count}`)));
        devices.forEach((_, index) => {
          for (const other of devices.toSpliced(index, 1)) {
            expected.get(other)?.push(`${index}:${count}`);
          }
        });
        const victim = devices[Math.floor(world.random() * devices.length)];
        const chance = world.random();
        if (chance < 0.04) victim?.network.cut();
        else if (chance < 0.07) victim?.network.freeze();
        else if (chance < 0.1) await victim?.restart();
        for (const { network } of devices) network.lossRate = 0.01;
        await world.clock.advance(world.random() * 200);
      }
      const isDone = (device: TestDevice) => device.received.length >= 200;
      await world.until(() => devices.every(isDone));
      for (const { network } of devices) network.lossRate = 0;
      await world.clock.advance(120_000);

      for (const device of devices) {
        expect([...device.received].sort()).toEqual(expected.get(device)?.sort());
        expect(device.items.every(({ state }) => state.step !== "queued")).toBe(true);
        // Those of one sender are in the order in which they were sent.
        for (const index of [0, 1, 2]) {
          const numbers = device.received.filter((text) => text.startsWith(`${index}:`));
          const sorted = numbers.toSorted((a, b) => Number(a.slice(2)) - Number(b.slice(2)));
          expect(numbers).toEqual(sorted);
        }
      }
      expect(storedFor(world, pc)).toBe(0);
    },
    60_000,
  );
});

describe("handing over to the native part", () => {
  /** What the native part of a phone does while the page does not run. */
  async function natively(world: World, device: TestDevice, work: () => Promise<unknown>) {
    const other = unwrap(await openClient(device.ports()));
    other.start();
    await world.until(() => other.connection.get().step === "ready");
    await work();
    await world.until(() => other.items.get().every(({ state }) => state.step !== "queued"));
    await other.handOver();
  }

  it("saves what was under way, and goes on with what the other part changed", async () => {
    const world = createWorld();
    const { pc, phone } = await twoDevices(world);
    void phone.client.sendText("just before");
    await phone.client.handOver();
    await natively(world, phone, async () => {
      await pc.send("meanwhile");
      await world.until(() => pc.received.length === 1);
    });
    expect(pc.received).toEqual(["just before"]);
    expect(phone.received).toEqual([]);

    unwrap(await phone.client.takeBack());
    expect(phone.received).toEqual(["meanwhile"]);
    await phone.ready();
    const itemId = await phone.send("after");
    await world.until(() => phone.stepOf(itemId) === "sent");
    expect(pc.received).toEqual(["just before", "after"]);
    expect(phone.items.map(({ itemId }) => phone.stepOf(itemId))).toEqual([
      "sent",
      "received",
      "sent",
    ]);
  });

  it("stays away when the storage does not answer", async () => {
    const world = createWorld();
    const phone = await world.device("phone");
    await phone.client.handOver();
    const broken: DatabasePort = { ...phone.database, list: async () => err("full") };
    Object.assign(phone.database, broken);
    expect(await phone.client.takeBack()).toEqual({ ok: false, error: "storage-full" });
    expect(phone.client.connection.get().step).toBe("stopped");
  });
});

it("tells the relay where to wake this device", async () => {
  const world = createWorld();
  const phone = await world.device("phone");
  const address = { kind: "fcm", installationId: "dGVzdC1pZC0xMjM0NTY" } as const;
  expect(await world.settle(phone.client.setPushAddress(address))).toBe(true);
  expect(world.relay.space(phone.spaceId).pushAddresses).toEqual([address]);
});
