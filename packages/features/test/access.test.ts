import { err, ok } from "@sharely/core";
import { createFakeAccess } from "@sharely/platform";
import { expect, test } from "vitest";
import { watchOverlays } from "../src/state/overlays.ts";
import { createPair, type TestDevice } from "./world.ts";

const COPY = "Shift+Meta+KeyC";
const PASTE = "Shift+Meta+KeyV";
const hudOf = ({ space }: TestDevice) => space.shortcuts?.hud.get()?.message;

/** The first device of the pair is a Mac that has not allowed anything yet. */
async function withoutPermission() {
  const access = createFakeAccess({ isGranted: false, list: "accessibility" });
  const { world, pc: mac, mac: other } = await createPair({ access, keyboard: "mac" });
  const { shortcuts } = mac.space;
  if (!shortcuts) throw new Error("a computer has shortcuts");
  mac.apps.front = { name: "Notes", isElevated: false };
  mac.lifecycle.emit("paused");
  return { world, mac, other, access, shortcuts };
}

test("a Mac starts with its own keys, and knows that a permission is missing", async () => {
  const { shortcuts, mac } = await withoutPermission();
  expect(shortcuts.access.get()).toEqual({ isGranted: false, list: "accessibility" });
  expect(mac.app.preferences.get().shortcuts.copy).toEqual({
    modifiers: ["Shift", "Meta"],
    key: "C",
  });
});

test("copying says what is missing, and never sends what was on the clipboard", async () => {
  const { world, mac, other } = await withoutPermission();
  await mac.clipboard.write({ kind: "text", text: "older" });
  mac.selection.select(err("not-allowed"));
  mac.hotkeys.press(COPY);
  await world.until(() => hudOf(mac) !== undefined);
  expect(hudOf(mac)).toEqual({ kind: "notAllowed", isCopied: false });
  await world.clock.advance(1_000);
  expect(other.entries).toHaveLength(0);
});

test("an item that cannot be pasted is on the clipboard instead", async () => {
  const { world, mac, other } = await withoutPermission();
  await other.space.sending.send("from the other one", "all");
  await world.until(() => mac.entries.length === 1);
  mac.selection.refuse("not-allowed");
  mac.hotkeys.press(PASTE);
  await world.until(() => hudOf(mac) !== undefined);
  expect(hudOf(mac)).toEqual({ kind: "notAllowed", isCopied: true });
  const copied = await mac.clipboard.read();
  expect(copied.ok && copied.value.content).toEqual({ kind: "text", text: "from the other one" });

  mac.selection.refuse("timeout");
  mac.hotkeys.press(PASTE);
  await world.until(() => hudOf(mac)?.kind === "notPasted");
});

test("the message leads to the settings, and tells when it works", async () => {
  const { world, mac, access, shortcuts } = await withoutPermission();
  const overlays = watchOverlays(mac.app);
  overlays.act({ type: "request-access" });
  await world.until(() => hudOf(mac)?.kind === "howToAllow");
  expect(access.opened).toEqual(["access"]);
  access.grant();
  await world.until(() => hudOf(mac)?.kind === "allowed");
  expect(shortcuts.access.get()?.isGranted).toBe(true);
  mac.selection.select(ok({ content: { kind: "text", text: "x" }, isProtected: false }));
  mac.hotkeys.press(COPY);
  await world.until(() => hudOf(mac)?.kind === "sent");
});

test("a clipboard that is turned off has its own way out", async () => {
  const { world, mac, access } = await withoutPermission();
  mac.selection.select(err("clipboard-blocked"));
  mac.hotkeys.press(COPY);
  await world.until(() => hudOf(mac)?.kind === "clipboardBlocked");
  watchOverlays(mac.app).act({ type: "open-clipboard-settings" });
  await world.until(() => access.opened.length === 1);
  expect(access.opened).toEqual(["clipboard"]);
});
