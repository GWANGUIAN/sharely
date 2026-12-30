import { CHUNK_BYTES } from "@sharely/core";
import { createFakeFile } from "@sharely/platform";
import { unwrap } from "@sharely/testing";
import { describe, expect, it } from "vitest";
import { createWorld, firstDifference, patterned, type TestDevice } from "./world.ts";

const MINUTE = 60_000;
const seeds = Array.from({ length: 10 }, (_, index) => index + 1);

/** Everything at once, on networks that keep breaking, with apps that keep ending. */
describe("a bad day", () => {
  it.each(seeds)(
    "ends with the same items everywhere (seed %i)",
    async (seed) => {
      const world = createWorld(seed);
      const { random } = world;
      const chance = (rate: number) => random() < rate;
      const pc = await world.device("pc");
      const phone = await world.device("phone", pc);
      const laptop = await world.device("laptop", pc);
      const extra = await world.device("extra", pc);
      const devices = [pc, phone, laptop];
      unwrap(await world.settle(pc.client.setShortcut(true)));
      for (const { client } of [...devices, extra]) {
        unwrap(await client.updateSettings({ autoDownloadBytes: Number.MAX_SAFE_INTEGER }));
      }

      const files = new Map<string, Uint8Array<ArrayBuffer>>();
      const alive = new Map<string, TestDevice>();
      const deleted: string[] = [];
      const disturb = async (device: TestDevice) => {
        device.network.lossRate = 0.01;
        const luck = random();
        if (luck < 0.05) device.network.cut();
        else if (luck < 0.08) {
          device.network.freeze();
          if (chance(0.5)) device.lifecycle.emit("resumed");
        } else if (luck < 0.11) device.network.offline();
        else if (luck < 0.14) await device.restart();
        if (chance(0.2)) device.network.online();
      };

      for (let round = 0; round < 60; round++) {
        for (const device of devices) {
          await disturb(device);
          if (chance(0.5)) alive.set(await device.send(`${round} ${device.steps.length}`), device);
          if (chance(0.04)) {
            const name = `${round}-${device.client.deviceId}`;
            const bytes = patterned(Math.floor(random() * 3 * CHUNK_BYTES), round);
            const file = createFakeFile(name, "application/zip", bytes);
            device.files.add(file);
            files.set(name, bytes);
            alive.set(unwrap(await device.client.sendFile(file)), device);
          }
          const item = device.items[Math.floor(random() * device.items.length)];
          if (item && chance(0.06) && item.body.kind === "text") {
            unwrap(await device.client.remove(item.itemId));
            alive.delete(item.itemId);
            deleted.push(item.itemId);
          }
        }
        // The answer may be "offline". The space has to stay consistent either way.
        if (round === 20) void pc.client.removeDevice(extra.client.deviceId);
        if (round === 40) void phone.client.rename("renamed");
        await world.clock.advance(random() * 3_000);
      }
      for (const { network, lifecycle } of devices) {
        network.lossRate = 0;
        network.online();
        lifecycle.emit("online");
      }
      await world.clock.advance(10 * MINUTE);

      const wanted = [...alive.keys()].sort();
      for (const device of devices) {
        expect(device.client.connection.get().step).toBe("ready");
        expect(device.items.map(({ itemId }) => itemId).sort()).toEqual(wanted);
        const steps = new Set(device.items.map(({ state }) => state.step));
        expect([...steps].filter((step) => step !== "sent" && step !== "received")).toEqual([]);
        for (const { body, direction } of device.items) {
          if (body.kind !== "file" || direction === "sent") continue;
          const { name } = body;
          const sent = files.get(name) ?? new Uint8Array();
          expect(firstDifference(device.files.saved.get(name), sent)).toBeNull();
        }
        expect(device.files.partial.size).toBe(0);
      }
      const space = world.relay.space(pc.spaceId);
      expect(space.items.waiting).toBe(0);
      expect(space.blobs.size).toBe(0);
    },
    60_000,
  );
});
