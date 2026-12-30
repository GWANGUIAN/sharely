import { translator } from "@sharely/i18n";
import { expect, test } from "vitest";
import { createPair, type TestDevice, untilStep, type World } from "./world.ts";

const english = translator("en");
const UNKNOWN = "SRCV-2222-2222-2222-2222-2222-2222-2222";

async function makeCode(world: World, { space }: TestDevice): Promise<string> {
  void space.recovery.create();
  await world.until(() => space.recovery.code.get() !== null);
  return space.recovery.code.get() ?? "";
}
const last = ({ notices }: TestDevice) => notices.at(-1)?.say(english);

test("a new device comes back with the code, after the person agreed", async () => {
  const { world, pc, mac } = await createPair();
  const code = await makeCode(world, pc);
  const fresh = await world.device("New PC").open();
  await fresh.start.enter({ kind: "recovery", code });
  expect(fresh.start.state.get()).toEqual({ step: "recover", isBusy: false, problem: null });
  expect(pc.space.devices.get()).toHaveLength(2);

  fresh.network.offline();
  await agree(world, fresh);
  expect(fresh.start.state.get()).toMatchObject({ step: "recover", problem: "offline" });
  fresh.network.online();
  void fresh.start.recover();
  await fresh.online();
  expect(fresh.space.devices.get()).toMatchObject([{ name: "New PC", isSelf: true }]);
  expect(await untilStep(world, pc.space.status, "stopped")).toMatchObject({ reason: "removed" });
  // Nothing had arrived there yet, so it starts over.
  await world.until(() => mac.phase === "start");
});

async function agree(world: World, device: TestDevice) {
  void device.start.recover();
  await world.until(() => {
    const state = device.start.state.get();
    return !("isBusy" in state && state.isBusy);
  });
}

test("a wrong code leads back to the first screen, and nothing changes on the way", async () => {
  const { world, pc } = await createPair();
  const fresh = await world.device("New PC").open();
  await fresh.start.enter({ kind: "recovery", code: await makeCode(world, pc) });
  fresh.start.back();
  await fresh.start.recover();
  expect(fresh.start.state.get()).toMatchObject({ step: "entry", notice: null });
  expect(pc.space.devices.get()).toHaveLength(2);
  await fresh.start.enter({ kind: "recovery", code: UNKNOWN });
  await agree(world, fresh);
  expect(fresh.start.state.get()).toMatchObject({ step: "entry", notice: "recoveryUnknown" });
});

test("copies the code without sending it to the other devices", async () => {
  const { world, pc, mac } = await createPair();
  await pc.app.changePreferences({ autoShare: true });
  const code = await makeCode(world, pc);
  await pc.space.recovery.copy();
  expect(last(pc)).toBe(english("recovery.copied"));
  expect(await pc.clipboard.read()).toMatchObject({ value: { content: { text: code } } });
  pc.space.recovery.finish();
  expect(pc.space.recovery.code.get()).toBeNull();
  pc.clipboard.copy("something else");
  await world.until(() => mac.entries.length > 0);
  expect(mac.entries.map(({ body }) => body)).toEqual(["something else"]);
});

test("removes the code, and says when it cannot", async () => {
  const { world, pc } = await createPair();
  await makeCode(world, pc);
  pc.network.offline();
  void pc.space.recovery.remove();
  await world.until(() => last(pc) === english("recovery.offline"));
  expect(pc.space.recovery.state.get()).toBe("on");
  pc.network.online();
  await pc.online();
  void pc.space.recovery.remove();
  await world.until(() => last(pc) === english("recovery.removed"));
  expect(pc.space.recovery.state.get()).toBe("off");
});
