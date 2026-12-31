import { createFakeSecureStore } from "@sharely/platform";
import { FAKE_REGISTRATION_KEY, unwrap } from "@sharely/testing";
import { describe, expect, it } from "vitest";
import { createSpace, forgetSpace, joinSpace, openClient } from "../src/index.ts";
import { createWorld, TestDevice } from "./world.ts";

const DAY = 24 * 60 * 60 * 1000;
const NEW_PHONE = { name: "phone", kind: "android" } as const;

describe("devices", () => {
  it("shows who is there and who is online", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const phone = await world.device("phone", pc);
    const view = () =>
      pc.client.devices.get().map(({ name, isOnline, isSelf }) => [name, isOnline, isSelf]);
    await world.until(() => view().length === 2 && view().every(([, isOnline]) => isOnline));
    expect(view()).toEqual([
      ["pc", true, true],
      ["phone", true, false],
    ]);
    unwrap(await world.settle(phone.client.rename("Galaxy")));
    phone.network.offline();
    await world.until(() => JSON.stringify(view()[1]) === '["Galaxy",false,false]');
  });

  it("removes a device that left, though all others try at the same time", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const phone = await world.device("phone", pc);
    const laptop = await world.device("laptop", pc);
    const old = await world.device("old", pc);
    laptop.network.offline();
    unwrap(await world.settle(old.client.leave()));
    laptop.network.online();
    const left = [pc, phone, laptop];
    await world.until(() => left.every(({ client }) => client.devices.get().length === 3));
    await pc.send("still works");
    await world.until(() => laptop.received.length + phone.received.length === 2);
    expect(world.relay.space(pc.spaceId).left.size).toBe(0);
    // Nothing stays on the device that left.
    expect(unwrap(await old.database.list(""))).toEqual([]);
  });

  it("lets the last device leave, which ends the space", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const { spaceId } = pc;
    const left = pc.client.leave();
    await world.until(() => !world.relay.spaces.has(spaceId));
    const before = world.clock.now();
    unwrap(await world.settle(left));
    expect(world.clock.now() - before).toBeLessThan(1_000);
    expect(unwrap(await pc.database.list(""))).toEqual([]);
  });

  it("tells a device that was away that its space is gone", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const phone = await world.device("phone", pc);
    phone.network.offline();
    unwrap(await world.settle(pc.client.removeDevice(phone.client.deviceId)));
    unwrap(await world.settle(pc.client.leave()));
    phone.network.online();
    phone.lifecycle.emit("online");
    await world.until(() => phone.client.connection.get().step === "stopped");
    expect(phone.client.connection.get()).toEqual({ step: "stopped", reason: "removed" });
  });

  it("removes a device although the answer of the relay got lost", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const phone = await world.device("phone", pc);
    const removal = pc.client.removeDevice(phone.client.deviceId);
    await world.until(() => world.relay.space(pc.spaceId).current.devices.length === 1);
    pc.network.cut();
    unwrap(await world.settle(removal));
    expect(world.relay.space(pc.spaceId).current.revision).toBe(3);
  });

  it("says that it is offline instead of waiting", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    pc.network.offline();
    expect(await pc.client.rename("x")).toEqual({ ok: false, error: "offline" });
  });

  it("stops when the relay hands out a roster that no device signed", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const other = await world.device("stranger");
    const stolen = world.relay.space(other.spaceId).rosters[0];
    if (!stolen) throw new Error("no roster");
    world.relay.space(pc.spaceId).send(pc.client.deviceId, {
      type: "roster.changed",
      roster: { ...stolen.signed, body: stolen.signed.body },
      envelope: null,
    });
    await world.until(() => pc.client.connection.get().step === "stopped");
    expect(pc.client.connection.get()).toEqual({ step: "stopped", reason: "untrusted" });
  });
});

describe("connecting a new device", () => {
  it("works by six digits, with pictures on both sides", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const invitation = pc.client.invite();
    await world.until(() => invitation.state.get().step === "showing");
    const showing = invitation.state.get();
    if (showing.step !== "showing") throw new Error("no code");
    const phone = new TestDevice(world);
    const guest = joinSpace(phone.ports(), { from: showing.code, device: NEW_PHONE });
    await world.until(() => invitation.state.get().step === "comparing");
    await world.until(() => guest.state.get().step === "waiting");
    const comparing = invitation.state.get();
    const waiting = guest.state.get();
    if (comparing.step !== "comparing" || waiting.step !== "waiting")
      throw new Error("no pictures");
    expect(comparing.guest).toEqual(NEW_PHONE);
    const match = comparing.choices.find(
      (choice) => JSON.stringify(choice) === JSON.stringify(waiting.pictures),
    );
    if (!match) throw new Error("the pictures are not among the choices");
    await world.settle(invitation.choose(match));
    await world.until(() => guest.state.get().step === "confirming");
    await guest.confirm(true);
    await phone.open();
    await phone.ready();
    await phone.send("hello");
    await world.until(() => pc.received.length === 1);
  });

  it("takes the device out again when its owner refuses", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const invitation = pc.client.invite();
    await world.until(() => invitation.state.get().step === "showing");
    const showing = invitation.state.get();
    if (showing.step !== "showing") throw new Error("no code");
    const phone = new TestDevice(world);
    const guest = joinSpace(phone.ports(), { from: showing.code, device: NEW_PHONE });
    await world.until(() => invitation.state.get().step === "comparing");
    const comparing = invitation.state.get();
    if (comparing.step !== "comparing") throw new Error("no pictures");
    await world.until(() => guest.state.get().step === "waiting");
    const waiting = guest.state.get();
    const right = "pictures" in waiting ? JSON.stringify(waiting.pictures) : "";
    const match = comparing.choices.find((choice) => JSON.stringify(choice) === right);
    await world.settle(invitation.choose(match ?? null));
    await world.until(() => guest.state.get().step === "confirming");
    await guest.confirm(false);
    await world.until(() => invitation.state.get().step === "failed");
    await world.until(() => pc.client.devices.get().length === 1);
    expect(unwrap(await phone.database.list(""))).toEqual([]);
  });

  it("ends when the time is up, and when the wrong pictures are picked", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const late = pc.client.invite();
    await world.until(() => late.state.get().step === "failed");
    expect(late.state.get()).toEqual({ step: "failed", reason: "expired" });

    const wrong = pc.client.invite();
    await world.until(() => wrong.state.get().step === "showing");
    const showing = wrong.state.get();
    if (showing.step !== "showing") throw new Error("no code");
    const phone = new TestDevice(world);
    const guest = joinSpace(phone.ports(), { from: showing.code, device: NEW_PHONE });
    await world.until(() => wrong.state.get().step === "comparing");
    await wrong.choose(null);
    expect(wrong.state.get()).toEqual({ step: "failed", reason: "pictures-differ" });
    await world.until(() => guest.state.get().step === "failed");
    expect(pc.client.devices.get()).toHaveLength(1);
  });
});

describe("creating a space", () => {
  it("does not lose the registration key when the answer gets lost", async () => {
    const world = createWorld();
    const pc = new TestDevice(world);
    const wanted = {
      registrationKey: "SHRL-2222-2222-2222-2222",
      device: { name: "pc", kind: "windows" },
    } as const;
    const request = world.relay.request.bind(world.relay);
    world.relay.request = async (sent) => {
      const answer = await request(sent);
      pc.network.offline(); // The relay did it, but the answer never arrives.
      return answer;
    };
    const lost = { ok: false, error: "offline" };
    expect(await world.settle(createSpace(pc.ports(), wanted))).toEqual(lost);
    expect(world.relay.spaces.size).toBe(1);
    world.relay.request = request;
    pc.network.online();
    unwrap(await world.settle(createSpace(pc.ports(), wanted)));
    expect(world.relay.spaces.size).toBe(1);
    await pc.open();
    await pc.ready();
  });

  it("works with keys that nobody can read out, as on the iPhone", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const iphone = new TestDevice(world);
    iphone.secureStore = createFakeSecureStore("key");
    await iphone.join(pc, { name: "iphone", kind: "windows" });
    await iphone.open();
    await iphone.restart();
    await iphone.ready();
    await pc.send("hello");
    await world.until(() => iphone.received.length === 1);
    const stored = unwrap(await iphone.secureStore.get("device-keys"));
    const keys = stored?.kind === "key" && "sign" in stored.key ? stored.key.sign : null;
    expect(keys).toMatchObject({ privateKey: { extractable: false } });
  });

  it("says that the space is damaged when its keys are gone", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    pc.crash();
    unwrap(await pc.secureStore.set("device-keys", { kind: "bytes", bytes: Uint8Array.of(1) }));
    expect(await openClient(pc.ports())).toEqual({ ok: false, error: "damaged" });
    const request = {
      registrationKey: FAKE_REGISTRATION_KEY,
      device: { name: "pc", kind: "windows" },
    } as const;
    const again = await world.settle(createSpace(pc.ports(), request));
    expect(again).toEqual({ ok: false, error: "already-joined" });
    unwrap(await forgetSpace(pc.ports()));
    expect(await openClient(pc.ports())).toEqual({ ok: false, error: "no-space" });
    unwrap(await world.settle(createSpace(pc.ports(), request)));
    unwrap(await openClient(pc.ports()));
  });

  it("explains a key that does not work", async () => {
    const world = createWorld();
    const pc = new TestDevice(world);
    const wanted = {
      registrationKey: "SHRL-3333-3333-3333-3333",
      device: { name: "pc", kind: "windows" },
    } as const;
    const refused = { ok: false, error: "key-invalid" };
    expect(await world.settle(createSpace(pc.ports(), wanted))).toEqual(refused);
  });
});

describe("cleaning up", () => {
  it("forgets items after the chosen time, but not those that are pinned", async () => {
    const world = createWorld();
    const pc = await world.device("pc");
    const phone = await world.device("phone", pc);
    unwrap(await phone.client.updateSettings({ keepMs: 2 * DAY }));
    const pinned = await pc.send("keep");
    await pc.send("old");
    await world.until(() => phone.received.length === 2);
    unwrap(await phone.client.setPinned(pinned, true));
    await world.clock.advance(1.5 * DAY);
    await pc.send("new");
    await world.until(() => phone.received.length === 3);
    await world.clock.advance(DAY);
    expect(phone.received).toEqual(["keep", "new"]);
    expect(pc.items).toHaveLength(3); // Each device decides for itself.
    await phone.restart();
    expect(phone.received).toEqual(["keep", "new"]);
    // Also what only served to recognise repeated items is gone in the end.
    await world.clock.advance(8 * DAY);
    expect(unwrap(await phone.database.list("seen/"))).toEqual([]);
  }, 60_000);
});
