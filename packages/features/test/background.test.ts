import { openClient } from "@sharely/client";
import { err, ok } from "@sharely/core";
import type { FrontApp } from "@sharely/platform";
import { expect, test } from "vitest";
import { createPair, createWorld, type TestDevice } from "./world.ts";

const COPY = "Ctrl+Shift+KeyC";
const PASTE = "Ctrl+Shift+KeyV";
const app = (name: string, isElevated = false): FrontApp => ({ name, isElevated });
const hudOf = ({ space }: TestDevice) => space.shortcuts?.hud.get()?.message;
const selected = (text: string, isProtected = false) =>
  ok({ content: { kind: "text", text }, isProtected } as const);

async function inOtherApp(front = app("Notepad"), taken: readonly string[] = []) {
  const pair = await createPair({ takenShortcuts: taken });
  pair.pc.apps.front = front;
  pair.pc.lifecycle.emit("paused");
  const { shortcuts } = pair.pc.space;
  if (!shortcuts) throw new Error("a computer has shortcuts");
  return { ...pair, shortcuts };
}

test("the copy shortcut sends the selection, and the answer goes away", async () => {
  const { world, pc, mac } = await inOtherApp();
  pc.selection.select(selected("from Notepad"));
  expect(pc.hotkeys.press(COPY)).toBe(true);
  await world.until(() => mac.entries.length === 1);
  expect(hudOf(pc)).toEqual({ kind: "sent", devices: ["MacBook"], overlap: null });
  await world.clock.advance(1_500);
  expect(hudOf(pc)).toBeUndefined();
});

test("nothing is sent when nothing is selected, or when it is an administrator's app", async () => {
  const { world, pc, mac } = await inOtherApp();
  pc.hotkeys.press(COPY);
  await world.until(() => hudOf(pc)?.kind === "nothing");
  pc.selection.select(err("timeout"));
  pc.hotkeys.press(COPY);
  await world.until(() => hudOf(pc)?.kind === "unreadable");
  pc.apps.front = app("Task Manager", true);
  pc.selection.select(selected("x"));
  pc.hotkeys.press(COPY);
  await world.until(() => hudOf(pc)?.kind === "elevated");
  await world.clock.advance(1_000);
  expect(mac.entries).toHaveLength(0);
});

test("marked content is only sent when the person says so, and the message waits", async () => {
  const { world, pc, mac, shortcuts } = await inOtherApp(app("1Password"));
  pc.selection.select(selected("secret", true));
  pc.hotkeys.press(COPY);
  await world.until(() => hudOf(pc)?.kind === "protected");
  shortcuts.holdHud();
  await world.clock.advance(60_000);
  expect(hudOf(pc)?.kind).toBe("protected");
  expect(mac.entries).toHaveLength(0);
  void shortcuts.sendOnce();
  await world.until(() => mac.entries.length === 1);

  pc.hotkeys.press(COPY);
  await world.until(() => hudOf(pc)?.kind === "protected");
  await world.clock.advance(8_000);
  await shortcuts.sendOnce();
  await world.clock.advance(1_000);
  expect(mac.entries).toHaveLength(1);
});

test("an app with the same shortcut is mentioned once, and can keep its own", async () => {
  const { world, pc, shortcuts } = await inOtherApp(app("Chrome"));
  pc.selection.select(selected("x"));
  pc.hotkeys.press(COPY);
  await world.until(() => hudOf(pc)?.kind === "sent");
  expect(hudOf(pc)).toMatchObject({ overlap: "Chrome" });
  shortcuts.hideHud();
  pc.hotkeys.press(COPY);
  await world.until(() => hudOf(pc)?.kind === "sent");
  expect(hudOf(pc)).toMatchObject({ overlap: null });
  await shortcuts.yieldTo("Chrome");
  expect(hudOf(pc)).toEqual({ kind: "yielded", app: "Chrome" });
  expect(pc.hotkeys.press(COPY)).toBe(false);
  expect(pc.app.preferences.get().exceptions).toEqual(["Chrome"]);
});

test("without a connection the shortcut says that it will send", async () => {
  const { world, pc } = await inOtherApp();
  pc.network.offline();
  await world.until(() => pc.space.status.get().step === "offline");
  pc.selection.select(selected("x"));
  pc.hotkeys.press(COPY);
  await world.until(() => hudOf(pc)?.kind === "offline");
});

test("the paste shortcut puts in the newest text, the panel an earlier one", async () => {
  const { world, pc, mac, shortcuts } = await inOtherApp();
  pc.hotkeys.press(PASTE);
  await world.until(() => hudOf(pc)?.kind === "nothingToPaste");
  await mac.space.sending.send("first", "all");
  await mac.space.sending.send("second", "all");
  await world.until(() => pc.entries.length === 2);
  pc.hotkeys.press(PASTE);
  await world.until(() => pc.selection.inserted.length === 1);
  pc.hotkeys.press("Ctrl+Shift+Space");
  expect(shortcuts.isPanelOpen.get()).toBe(true);
  void shortcuts.paste(pc.entry("first").id);
  await world.until(() => pc.selection.inserted.length === 2);
  expect(pc.selection.inserted).toEqual([
    { kind: "text", text: "second" },
    { kind: "text", text: "first" },
  ]);
  expect(shortcuts.isPanelOpen.get()).toBe(false);
});

test("a shortcut of another app is refused, and the old ones still work", async () => {
  const { pc, shortcuts } = await inOtherApp(app("Notepad"), ["Alt+KeyV"]);
  const alt = (key: string) => ({ modifiers: ["Alt"], key }) as const;
  const { shortcuts: before } = pc.app.preferences.get();
  const refused = await shortcuts.change({ ...before, copy: alt("C"), paste: alt("V") });
  expect(refused).toEqual({ taken: alt("V") });
  expect(pc.app.preferences.get().shortcuts).toEqual(before);
  expect(pc.hotkeys.press(COPY)).toBe(true);
  expect(pc.hotkeys.press("Alt+KeyC")).toBe(false);

  expect(await shortcuts.change({ ...before, copy: alt("C") })).toBeNull();
  expect(pc.hotkeys.press("Alt+KeyC")).toBe(true);
  expect(pc.hotkeys.press(COPY)).toBe(false);
});

test("a shortcut that is taken from the start is reported", async () => {
  const { shortcuts } = await inOtherApp(app("Notepad"), [PASTE]);
  expect(shortcuts.taken.get()).toEqual([{ modifiers: ["Ctrl", "Shift"], key: "V" }]);
});

test("received text is copied only when that is on, and never sent back", async () => {
  const { world, pc, mac } = await createPair();
  await pc.space.sending.send("quiet", "all");
  await world.until(() => mac.entries.length === 1);
  await world.clock.advance(1_000);
  expect(mac.clipboard.text).toBeNull();

  await mac.app.changePreferences({ autoCopy: true, autoShare: true });
  await pc.app.changePreferences({ autoCopy: true, autoShare: true });
  await pc.space.sending.send("ping", "all");
  await world.until(() => mac.clipboard.text === "ping");
  await world.clock.advance(60_000);
  expect(mac.entries).toHaveLength(2);

  mac.clipboard.copy("pong");
  await world.until(() => pc.clipboard.text === "pong");
  mac.clipboard.copy("password", { isProtected: true });
  await world.clock.advance(60_000);
  expect(pc.entries).toHaveLength(3);
});

test("the clipboard is only watched while copies are shared", async () => {
  const pc = createWorld().device("PC");
  let watching = 0;
  Object.assign(pc.clipboard, {
    watch: () => {
      watching += 1;
      return () => {
        watching -= 1;
      };
    },
  });
  await pc.create();
  expect(watching).toBe(0);
  await pc.app.changePreferences({ autoShare: true });
  await pc.app.changePreferences({ autoCopy: true });
  expect(watching).toBe(1);
  await pc.app.changePreferences({ autoShare: false });
  expect(watching).toBe(0);
  await pc.app.changePreferences({ autoShare: true });
  pc.app.close();
  expect(watching).toBe(0);
});

test("notifications name the sender, and show content only when that is on", async () => {
  const { world, pc, mac } = await createPair();
  await mac.space.askPermission();
  await pc.space.sending.send("seen in the app", "all");
  await world.until(() => mac.entries.length === 1);
  await world.clock.advance(1_000);
  expect(mac.notifications.visible.size).toBe(0);

  mac.lifecycle.emit("paused");
  await pc.space.sending.send("private", "all");
  await world.until(() => mac.notifications.visible.size === 1);
  expect([...mac.notifications.visible.values()]).toMatchObject([
    { title: "PC sent text", body: "Tap to copy" },
  ]);
  await mac.app.changePreferences({ preview: true });
  await pc.space.sending.send("shown", "all");
  await world.until(() => [...mac.notifications.visible.values()][0]?.body === "shown");
  expect(mac.notifications.visible.size).toBe(1);

  mac.notifications.open(mac.entry("shown").id);
  await world.until(() => mac.clipboard.text === "shown");
  expect(mac.space.highlightedId.get()).toBe(mac.entry("shown").id);
});

test("after a time without a connection only the newest item is announced and copied", async () => {
  const { world, pc, mac } = await createPair();
  await mac.space.askPermission();
  await mac.app.changePreferences({ autoCopy: true });
  mac.lifecycle.emit("paused");
  mac.network.offline();
  await world.until(() => pc.space.devices.get().some(({ isOnline }) => !isOnline));
  for (const text of ["one", "two", "three"]) await pc.space.sending.send(text, "all");
  const written: string[] = [];
  mac.clipboard.watch(({ content }) => content.kind === "text" && written.push(content.text));
  mac.network.online();
  await world.until(() => mac.entries.length === 3 && mac.clipboard.text !== null);
  await world.clock.advance(1_000);
  expect(written).toEqual(["three"]);
  expect(mac.notifications.visible.size).toBe(1);
});

test("what the native part has received is neither copied nor announced again", async () => {
  const { world, pc, mac } = await createPair();
  await mac.space.askPermission();
  await mac.app.changePreferences({ autoCopy: true });
  expect(await mac.app.handOver()).toBe(true);
  const other = await openClient(mac.app.ports.client);
  if (!other.ok) throw new Error(other.error);
  other.value.start();
  await pc.space.sending.send("while away", "all");
  await world.until(() => other.value.items.get().length === 1);
  await other.value.handOver();

  await mac.app.takeBack();
  await world.until(() => mac.space.status.get().step === "online");
  await world.clock.advance(1_000);
  expect(mac.entries).toHaveLength(1);
  expect(mac.clipboard.text).toBeNull();
  await pc.space.sending.send("and now", "all");
  await world.until(() => mac.clipboard.text === "and now");
});

test("there is nothing to hand over without a space", async () => {
  const phone = createWorld().device("Phone");
  await phone.open();
  expect(await phone.app.handOver()).toBe(false);
  await phone.app.takeBack();
  expect(phone.app.phase.get().step).toBe("start");
});
