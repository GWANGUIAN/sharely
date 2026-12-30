import { createFakeSecureStore } from "@sharely/platform";
import { FAKE_REGISTRATION_KEY, unwrap } from "@sharely/testing";
import { describe, expect, it } from "vitest";
import { createSpace, recoverSpace } from "../src/index.ts";
import { createWorld, TestDevice, type World } from "./world.ts";

const LAPTOP = { name: "new laptop", kind: "windows" } as const;
const UNKNOWN = "SRCV-2222-2222-2222-2222-2222-2222-2222";

const makeCode = async (world: World, device: TestDevice) =>
  unwrap(await world.settle(device.client.createRecoveryCode()));

async function comeBack(world: World, code: string, device = new TestDevice(world)) {
  unwrap(await world.settle(recoverSpace(device.ports(), { code, device: LAPTOP })));
  await device.open();
  await device.ready();
  return device;
}

describe("the recovery code", () => {
  it("lets a new device into the space, and shuts the lost ones out", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    expect(pc.client.recovery.get()).toBe("off");
    const code = await makeCode(world, pc);
    expect(code).toMatch(/^SRCV(-[2-9A-Z]{4}){7}$/);
    expect(pc.client.recovery.get()).toBe("on");
    // The list and the key change after the code was made.
    const phone = await world.device("phone", pc);
    const old = await world.device("old", pc);
    unwrap(await world.settle(pc.client.removeDevice(old.client.deviceId)));

    const { spaceId } = pc;
    const back = await comeBack(world, code);
    expect(back.spaceId).toBe(spaceId);
    expect(back.client.devices.get().map(({ name }) => name)).toEqual(["new laptop"]);
    for (const lost of [pc, phone]) {
      await world.until(() => lost.client.connection.get().step === "stopped");
      expect(lost.client.connection.get()).toEqual({ step: "stopped", reason: "removed" });
    }

    await back.restart();
    await back.ready();
    const tablet = await world.device("tablet", back);
    await back.send("back again");
    await world.until(() => tablet.received.length === 1);
    expect(back.problems).toEqual([]);
  });

  it("works again after it was used", async () => {
    const world = createWorld();
    const code = await makeCode(world, await world.device("pc"));
    const first = await comeBack(world, code);
    expect(first.client.recovery.get()).toBe("on");
    const second = await comeBack(world, code);
    expect(second.client.devices.get()).toHaveLength(1);
  });

  it("works with a store that never gives keys out, and with the shortcut on", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    unwrap(await world.settle(pc.client.setShortcut(true)));
    const code = await makeCode(world, pc);
    const device = new TestDevice(world);
    device.secureStore = createFakeSecureStore("key");
    const back = await comeBack(world, code, device);
    const text = new TextEncoder().encode("from the shortcut");
    await world.relay.receiveShortcut(back.spaceId, "text/plain", text);
    await world.until(() => back.received.length === 1);
    expect(back.received).toEqual(["from the shortcut"]);
  });

  it("ends when another one is made, or when it is turned off", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const phone = await world.device("phone", pc);
    const old = await makeCode(world, pc);
    await world.until(() => phone.client.recovery.get() === "on");
    const code = await makeCode(world, phone);
    const guest = new TestDevice(world);
    const attempt = (typed: string) =>
      world.settle(recoverSpace(guest.ports(), { code: typed, device: LAPTOP }));
    expect(await attempt(old)).toEqual({ ok: false, error: "code-unknown" });
    unwrap(await world.settle(phone.client.removeRecoveryCode()));
    expect(phone.client.recovery.get()).toBe("off");
    expect(await attempt(code)).toEqual({ ok: false, error: "code-unknown" });
    await pc.send("still together");
    await world.until(() => phone.received.length === 1);
  });

  it("says that nobody has a working code when making it was interrupted", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const made = pc.client.createRecoveryCode();
    void made;
    await world.until(() => world.relay.space(pc.spaceId).current.recovery !== null);
    await pc.restart();
    await pc.ready();
    await world.until(() => pc.client.recovery.get() !== "off");
    expect(pc.client.recovery.get()).toBe("unfinished");
    await comeBack(world, await makeCode(world, pc));
  });

  it("goes on when the connection breaks in between, and says when it cannot", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const making = pc.client.createRecoveryCode();
    await world.until(() => world.relay.space(pc.spaceId).current.recovery !== null);
    pc.network.cut();
    const code = unwrap(await world.settle(making));
    pc.network.offline();
    expect(await world.settle(pc.client.createRecoveryCode())).toEqual({
      ok: false,
      error: "offline",
    });
    // The old one is still good.
    expect(pc.client.recovery.get()).toBe("on");
    await comeBack(world, code);
  });

  it("can be entered again when the answer of the relay got lost", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const code = await makeCode(world, pc);
    const device = new TestDevice(world);
    const ports = device.ports();
    const { transport } = ports.relay;
    const losing: typeof transport = {
      connect: (...args) => transport.connect(...args),
      async request(request) {
        const answer = await transport.request(request);
        return request.path === "/v1/recovery" ? { ok: false, error: "unreachable" } : answer;
      },
    };
    const relay = { ...ports.relay, transport: losing };
    const lost = recoverSpace({ ...ports, relay }, { code, device: LAPTOP });
    expect(await world.settle(lost)).toEqual({ ok: false, error: "offline" });
    const back = await comeBack(world, code, device);
    expect(back.client.devices.get()).toHaveLength(1);
  });

  it("tells apart what is wrong with a code", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const device = new TestDevice(world);
    const attempt = (code: string, ports = device.ports()) =>
      world.settle(recoverSpace(ports, { code, device: LAPTOP }));
    expect(await attempt("SRCV-2222")).toEqual({ ok: false, error: "not-a-code" });
    expect(await attempt(UNKNOWN)).toEqual({ ok: false, error: "code-unknown" });
    expect(await attempt(UNKNOWN, pc.ports())).toEqual({ ok: false, error: "already-joined" });
    device.network.offline();
    expect(await attempt(UNKNOWN)).toEqual({ ok: false, error: "offline" });
  });

  it("does not trust a relay that hands out other devices", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const code = await makeCode(world, pc);
    const space = world.relay.space(pc.spaceId);
    const { recovery } = space;
    const stranger = world.relay.space((await world.device("stranger")).spaceId);
    if (!recovery) throw new Error("no recovery");
    space.readRecovery = () => ({ ...stranger.readRecovery(recovery), bundle: recovery.bundle });
    const device = new TestDevice(world);
    const answer = recoverSpace(device.ports(), { code, device: LAPTOP });
    expect(await world.settle(answer)).toEqual({ ok: false, error: "refused" });
    const other = { registrationKey: FAKE_REGISTRATION_KEY, device: LAPTOP };
    unwrap(await world.settle(createSpace(device.ports(), other)));
  });
});
