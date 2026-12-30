import { translator } from "@sharely/i18n";
import { FAKE_REGISTRATION_KEY } from "@sharely/testing";
import { expect, test } from "vitest";
import { createPair, createWorld, untilStep } from "./world.ts";

const english = translator("en");

test("a registration key starts a space, and an unknown one is refused", async () => {
  const world = createWorld();
  const pc = await world.device("PC").create();
  expect(pc.space.devices.get()).toMatchObject([{ name: "PC", isSelf: true }]);
  expect(pc.space.isWelcome).toBe(false);

  const other = await world.device("Other").open();
  void other.start.enter({ kind: "key", key: "SHRL-3333-3333-3333-3333" });
  await world.until(() => !isBusy(other));
  expect(other.start.state.get()).toMatchObject({ problem: "keyRejected" });
});

const isBusy = (device: Awaited<ReturnType<typeof createPair>>["pc"]) => {
  const state = device.start.state.get();
  return state.step === "entry" && state.isBusy;
};

test("says when there is no connection, and lets the person try again", async () => {
  const world = createWorld();
  const pc = await world.device("PC").open();
  pc.network.offline();
  void pc.start.enter({ kind: "key", key: FAKE_REGISTRATION_KEY });
  await world.until(() => !isBusy(pc));
  expect(pc.start.state.get()).toMatchObject({ problem: "offline" });
  pc.network.online();
  void pc.start.enter({ kind: "key", key: FAKE_REGISTRATION_KEY });
  await pc.online();
});

test("connects with six digits after both people have looked", async () => {
  const world = createWorld();
  const pc = await world.device("PC").create();
  pc.space.inviting.open();
  const { code } = await untilStep(world, pc.space.inviting.state, "showing");
  const mac = await world.device("MacBook").open();
  void mac.start.enter({ kind: "code", code });
  const { choices, guest } = await untilStep(world, pc.space.inviting.state, "comparing");
  expect(guest.name).toBe("MacBook");
  const { pictures } = await untilStep(world, mac.start.state, "pictures");
  const same = choices.find((choice) => choice.join() === pictures.join());
  pc.space.inviting.choose(same ?? null);
  await world.until(() => {
    const state = mac.start.state.get();
    return state.step === "pictures" && state.isConfirming;
  });
  expect(pc.space.inviting.state.get()).toMatchObject({ step: "adding", isConfirming: true });

  // Closing the panel now must not throw the device out again.
  pc.space.inviting.close();
  mac.start.confirm(true);
  await mac.online();
  await world.until(() => pc.space.arrival.get() !== null);
  expect(pc.space.arrival.get()).toMatchObject({ guest: { name: "MacBook" }, undoUntil: null });
  expect(mac.space.isWelcome).toBe(true);
});

test("different pictures stop the connection on both sides", async () => {
  const world = createWorld();
  const pc = await world.device("PC").create();
  pc.space.inviting.open();
  const { code } = await untilStep(world, pc.space.inviting.state, "showing");
  const mac = await world.device("MacBook").open();
  void mac.start.enter({ kind: "code", code });
  await untilStep(world, pc.space.inviting.state, "comparing");
  pc.space.inviting.choose(null);
  const failed = await untilStep(world, pc.space.inviting.state, "failed");
  expect(failed.reason).toBe("mismatch");
  const entry = await untilStep(world, mac.start.state, "entry");
  expect(entry.notice).toBe("cancelled");
});

test("a wrong code gets an answer", async () => {
  const world = createWorld();
  const mac = await world.device("MacBook").open();
  void mac.start.enter({ kind: "code", code: "123456" });
  await world.until(() => !isBusy(mac));
  expect(mac.start.state.get()).toMatchObject({ problem: "codeWrong" });
});

test("the code on the screen is replaced before it runs out, and stops when it closes", async () => {
  const world = createWorld();
  const pc = await world.device("PC").create();
  pc.space.inviting.open();
  const first = await untilStep(world, pc.space.inviting.state, "showing");
  await world.until(() => {
    const state = pc.space.inviting.state.get();
    return state.step === "showing" && state.link !== first.link;
  });
  expect(pc.space.inviting.state.get()).toMatchObject({ isReplaced: false });
  pc.space.inviting.close();
  expect(pc.space.inviting.state.get()).toEqual({ step: "preparing" });
});

test("the code comes back by itself after a time without a connection", async () => {
  const world = createWorld();
  const pc = await world.device("PC").create();
  pc.network.offline();
  await world.until(() => pc.space.status.get().step === "offline");
  pc.space.inviting.open();
  expect(pc.space.inviting.state.get()).toEqual({ step: "offline" });
  pc.network.online();
  await untilStep(world, pc.space.inviting.state, "showing");
});

test("a connection by QR code can be taken back for ten seconds", async () => {
  const { world, pc, mac } = await createPair();
  expect(pc.space.arrival.get()?.undoUntil).not.toBeNull();
  pc.space.undoArrival();
  await world.until(() => mac.phase === "start");
  expect(mac.start.state.get()).toMatchObject({ step: "entry", notice: "cancelled" });
  await world.until(() => pc.space.devices.get().length === 1);
  expect(pc.notices.at(-1)?.say(english)).toBe("MacBook disconnected");
});

test("the way back goes away", async () => {
  const { world, pc } = await createPair();
  await world.clock.advance(10_000);
  expect(pc.space.arrival.get()).toBeNull();
});

test("another QR code and a camera that is off are told apart", async () => {
  const world = createWorld();
  const phone = await world.device("Phone", { scans: () => "https://example.com" }).open();
  await phone.start.scan();
  await world.until(() => phone.start.state.get().step === "scan");
  expect(phone.start.state.get()).toEqual({ step: "scan", camera: "wrong" });
  phone.start.back();
  expect(phone.start.state.get().step).toBe("entry");
});

test("a device that was shut out later keeps its items until the person starts over", async () => {
  const { world, pc, mac } = await createPair();
  await pc.space.sending.send("hello", "all");
  await world.until(() => mac.entries.length === 1);
  const device = pc.space.devices.get().find(({ isSelf }) => !isSelf);
  if (device) void pc.space.removeDevice(device);
  const { reason } = await untilStep(world, mac.space.status, "stopped");
  expect(reason).toBe("removed");
  expect(mac.entries).toHaveLength(1);
  await mac.space.forget();
  expect(mac.phase).toBe("start");
});

test("leaving the space keeps the preferences", async () => {
  const { world, mac } = await createPair();
  await mac.app.changePreferences({ locale: "ko", hasPracticed: true });
  const self = mac.space.devices.get().find(({ isSelf }) => isSelf);
  if (self) void mac.space.removeDevice(self);
  await world.until(() => mac.phase === "start");
  expect(mac.app.preferences.get()).toMatchObject({ locale: "ko", hasPracticed: true });
  expect(mac.app.locale.get()).toBe("ko");
});

test("a full storage has its own screen, and trying again helps", async () => {
  const world = createWorld();
  const pc = await world.device("PC").create();
  pc.app.close();
  const { get, list } = pc.database;
  const broken = async () => ({ ok: false, error: "unavailable" }) as const;
  Object.assign(pc.database, { get: broken, list: broken });
  await pc.open();
  expect(pc.app.phase.get()).toEqual({ step: "unavailable", isFull: false });
  Object.assign(pc.database, { get, list });
  void pc.app.retry();
  await pc.online();
});

test("does not say that there is no connection while the first one is made", async () => {
  const world = createWorld();
  const pc = await world.device("PC").open();
  void pc.start.enter({ kind: "key", key: FAKE_REGISTRATION_KEY });
  await world.until(() => pc.phase === "home");
  const steps: string[] = [];
  const { inviting } = pc.space;
  inviting.state.subscribe(() => steps.push(inviting.state.get().step));
  inviting.open();
  await untilStep(world, inviting.state, "showing");
  expect(new Set(steps)).toEqual(new Set(["preparing", "showing"]));
});
