import { describe, expect, it } from "vitest";
import { createWorld } from "./world.ts";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

describe("connection", () => {
  it("goes through every step", async () => {
    const device = await createWorld().device("pc");
    expect(device.steps).toEqual(["connecting", "authenticating", "syncing", "ready"]);
  });

  it("comes back by itself after a cut", async () => {
    const world = createWorld();
    const device = await world.device("pc");
    device.network.cut();
    await world.clock.advance(1);
    expect(device.client.connection.get()).toMatchObject({ step: "disconnected" });
    await device.ready();
  });

  it("waits longer after each failure, but never more than a minute", async () => {
    const world = createWorld();
    const device = await world.device("pc");
    device.network.offline();
    const waits: number[] = [];
    device.client.connection.subscribe(() => {
      const state = device.client.connection.get();
      if (state.step === "disconnected") waits.push(state.retryAt - world.clock.now());
    });
    await world.clock.advance(20 * MINUTE);
    expect(waits.length).toBeGreaterThan(20);
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(SECOND);
    expect(Math.max(...waits.slice(0, 1))).toBeLessThanOrEqual(4 * SECOND);
    expect(Math.max(...waits)).toBeLessThanOrEqual(MINUTE);
    expect(Math.max(...waits)).toBeGreaterThan(20 * SECOND);
  });

  it("connects at once when the person asks for it", async () => {
    const world = createWorld();
    const device = await world.device("pc");
    device.network.offline();
    await world.clock.advance(10 * MINUTE);
    device.network.online();
    const before = world.clock.now();
    device.client.reconnect();
    await device.ready();
    expect(world.clock.now() - before).toBeLessThan(SECOND);
  });

  it.each(["online", "resumed"] as const)("connects at once when it is %s", async (event) => {
    const world = createWorld();
    const device = await world.device("pc");
    device.network.offline();
    await world.clock.advance(10 * MINUTE);
    device.network.online();
    const before = world.clock.now();
    device.lifecycle.emit(event);
    await device.ready();
    expect(world.clock.now() - before).toBeLessThan(SECOND);
  });

  it("notices within seconds of waking up that the connection is dead", async () => {
    const world = createWorld();
    const device = await world.device("pc");
    device.network.freeze();
    expect(device.client.connection.get().step).toBe("ready"); // Nobody told it.
    const before = world.clock.now();
    device.lifecycle.emit("resumed");
    device.lifecycle.emit("online"); // Systems often report both.
    await world.until(() => device.steps.length > 4);
    await device.ready();
    expect(world.clock.now() - before).toBeLessThan(5 * SECOND);
    expect(device.network.tried.connections).toBe(2);
  });

  it("notices a dead connection even if the system says nothing", async () => {
    const world = createWorld();
    const device = await world.device("pc");
    device.network.freeze();
    await world.until(() => device.steps.length > 4, MINUTE);
    await device.ready();
  });

  it("keeps a healthy connection when it wakes up", async () => {
    const world = createWorld();
    const device = await world.device("pc");
    for (let count = 0; count < 5; count++) {
      device.lifecycle.emit("resumed");
      await world.clock.advance(10 * MINUTE);
    }
    expect(device.network.tried.connections).toBe(1);
  });

  it("gives up an attempt that gets no answer", async () => {
    const world = createWorld();
    const device = await world.device("pc");
    device.network.cut();
    await world.until(() => device.steps.at(-1) === "connecting");
    device.network.freeze();
    await device.ready();
  });

  it("stays away when another app with the same device takes over", async () => {
    const world = createWorld();
    const device = await world.device("pc");
    world.relay.space(device.spaceId).drop(device.client.deviceId, 4001);
    await world.until(() => device.client.connection.get().step === "stopped");
    expect(device.client.connection.get()).toEqual({ step: "stopped", reason: "replaced" });
    device.lifecycle.emit("online");
    await world.clock.advance(10 * MINUTE);
    expect(device.network.tried.connections).toBe(1);
    device.client.start(); // The person wants to use this one.
    await device.ready();
  });

  it("stops for good when the device was removed, also while it was offline", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const online = await world.device("online", pc);
    const offline = await world.device("offline", pc);
    offline.network.offline();
    await world.settle(pc.client.removeDevice(online.client.deviceId));
    await world.settle(pc.client.removeDevice(offline.client.deviceId));
    const removed = { step: "stopped", reason: "removed" };
    await world.until(() => online.client.connection.get().step === "stopped");
    expect(online.client.connection.get()).toEqual(removed);
    offline.network.online();
    offline.lifecycle.emit("online");
    await world.until(() => offline.client.connection.get().step === "stopped");
    expect(offline.client.connection.get()).toEqual(removed);
    const tried = online.network.tried.connections;
    await world.clock.advance(10 * MINUTE);
    expect(online.network.tried.connections).toBe(tried);
  });

  it("does nothing any more once it is closed", async () => {
    const world = createWorld();
    const device = await world.device("pc");
    device.client.close();
    device.lifecycle.emit("resumed");
    await world.clock.advance(10 * MINUTE);
    expect(device.network.tried.connections).toBe(1);
    expect(device.client.connection.get()).toEqual({ step: "stopped", reason: "closed" });
  });
});
