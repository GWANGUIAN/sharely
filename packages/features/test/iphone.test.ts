import { err } from "@sharely/core";
import { translator } from "@sharely/i18n";
import { expect, test } from "vitest";
import { createWorld, untilStep } from "./world.ts";

const english = translator("en");

async function createPhone() {
  const world = createWorld();
  const pc = await world.device("PC").create();
  pc.space.inviting.open();
  const { link } = await untilStep(world, pc.space.inviting.state, "showing");
  const phone = await world.device("iPhone", { scans: () => link, isIphone: true }).open();
  void phone.start.scan();
  await phone.online();
  await world.until(() => pc.space.arrival.get() !== null);
  pc.space.inviting.close();
  return { world, pc, phone };
}

test("offers the newest item that came while the person was away", async () => {
  const { world, pc, phone } = await createPhone();
  await pc.space.sending.send("while it is open", "all");
  await world.until(() => phone.entries.length === 1);
  expect(phone.space.offeredId.get()).toBeNull();

  phone.lifecycle.emit("paused");
  await phone.app.handOver();
  await pc.space.sending.send("first", "all");
  await pc.space.sending.send("second", "all");
  await world.clock.advance(1_000);
  await phone.app.takeBack();
  phone.lifecycle.emit("resumed");
  await world.until(() => phone.entries.length === 3);
  await world.until(() => phone.space.offeredId.get() !== null);
  const second = phone.entry("second");
  expect(phone.space.offeredId.get()).toBe(second.id);
  // Only a press may change the clipboard.
  expect(phone.space.copiedId.get()).not.toBe(second.id);
  await phone.space.use(second);
  expect(phone.space.copiedId.get()).toBe(second.id);
  phone.space.closeOffer();
  expect(phone.space.offeredId.get()).toBeNull();
});

test("says how to paste when the clipboard was not allowed", async () => {
  const { phone } = await createPhone();
  phone.clipboard.read = async () => err("denied");
  await phone.space.sending.sendClipboard("all");
  const said = phone.notices.at(-1)?.say(english);
  expect(said).toBe(english("compose.clipboardNotPasted"));
});

test("shows the token of the shortcut until the person is done", async () => {
  const { world, phone } = await createPhone();
  const { iphoneShortcut } = phone.space;
  void iphoneShortcut.create();
  await world.until(() => iphoneShortcut.token.get() !== null);
  expect(iphoneShortcut.isOn.get()).toBe(true);
  iphoneShortcut.finish();
  expect(iphoneShortcut.token.get()).toBeNull();
  void iphoneShortcut.turnOff();
  await world.until(() => !iphoneShortcut.isOn.get());
});
