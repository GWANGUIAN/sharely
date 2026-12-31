import { ok } from "@sharely/core";
import { createFakeFile } from "@sharely/platform";
import { expect, test } from "vitest";
import { watchOverlays } from "../src/state/overlays.ts";
import { createPair } from "./world.ts";

const PASTE = "Ctrl+Shift+KeyV";

/** `texts` have arrived in this order, so the last one is the newest. */
async function withItems(...texts: string[]) {
  const { world, pc, mac } = await createPair();
  pc.apps.front = { name: "Notepad", isElevated: false };
  pc.lifecycle.emit("paused");
  for (const [index, text] of texts.entries()) {
    await mac.space.sending.send(text, "all");
    await world.until(() => pc.entries.length === index + 1);
  }
  const overlays = watchOverlays(pc.app);
  const hold = () => {
    const keys = pc.hotkeys.hold(PASTE);
    if (!keys) throw new Error("the shortcut is not registered");
    return keys;
  };
  const shown = () => overlays.state.get().preview?.entry.body ?? null;
  const hud = () => overlays.state.get().hud?.message.kind ?? null;
  const pasted = () =>
    pc.selection.inserted.map((content) => (content.kind === "text" ? content.text : content.kind));
  /** Long enough for everything that could still happen. */
  const settle = () => world.clock.advance(1_000);
  return { world, pc, mac, overlays, hold, shown, hud, pasted, settle };
}

test("nothing is pasted while the keys are held, and the shown item once after that", async () => {
  const { hold, shown, hud, pasted, settle } = await withItems("old", "new");
  const keys = hold();
  expect(shown()).toBe("new");
  await settle();
  expect(pasted()).toEqual([]);
  keys.release();
  expect(shown()).toBeNull();
  keys.release();
  await settle();
  expect(pasted()).toEqual(["new"]);
  // The person has just seen it, so there is nothing to tell.
  expect(hud()).toBeNull();
});

test("right goes to older items and left to newer ones, and both ends hold", async () => {
  const { hold, overlays, shown, pasted, settle } = await withItems("1", "2", "3");
  const keys = hold();
  const seen = (["left", "right", "right", "right", "right", "left"] as const).map((arrow) => {
    keys.arrow(arrow);
    return shown();
  });
  expect(seen).toEqual(["3", "2", "1", "1", "1", "2"]);
  expect(overlays.state.get().preview).toMatchObject({ index: 1, count: 3 });
  keys.release();
  await settle();
  expect(pasted()).toEqual(["2"]);
});

test("a single item stays, and without any there is only a message", async () => {
  const one = await withItems("only");
  const keys = one.hold();
  keys.arrow("left");
  keys.arrow("right");
  expect(one.shown()).toBe("only");
  keys.release();
  await one.settle();
  expect(one.pasted()).toEqual(["only"]);

  const none = await withItems();
  const empty = none.hold();
  empty.arrow("left");
  expect(none.shown()).toBeNull();
  expect(none.hud()).toBe("nothingToPaste");
  empty.release();
  await none.settle();
  expect(none.pasted()).toEqual([]);
});

test("what arrives in the meantime does not change what is pasted", async () => {
  const { world, pc, mac, hold, shown, pasted, settle } = await withItems("1", "2");
  const keys = hold();
  await mac.space.sending.send("3", "all");
  await world.until(() => pc.entries.length === 3);
  expect(shown()).toBe("2");
  keys.arrow("left");
  expect(shown()).toBe("2");
  keys.release();
  await settle();
  expect(pasted()).toEqual(["2"]);
  const next = hold();
  expect(shown()).toBe("3");
  next.release();
});

test("nothing goes into another app that has come to the front", async () => {
  const { hold, shown, hud, pasted, settle } = await withItems("1");
  hold().release(false);
  expect(shown()).toBeNull();
  expect(hud()).toBe("notPasted");
  await settle();
  expect(pasted()).toEqual([]);
});

test("without the preview it pastes at the press and says so, also after a restart", async () => {
  const { world, pc, hold, shown, hud, pasted } = await withItems("1", "2");
  expect(pc.app.preferences.get().pastePreview).toBe(true);
  await pc.app.changePreferences({ pastePreview: false });
  const pasteAndCheck = async (count: number) => {
    const keys = hold();
    expect(shown()).toBeNull();
    await world.until(() => pasted().length === count);
    await world.until(() => hud() === "pasted");
    keys.release();
  };
  await pasteAndCheck(1);
  pc.app.close();
  await pc.open();
  await pc.online();
  expect(pc.app.preferences.get().pastePreview).toBe(false);
  pc.hotkeys.press(PASTE);
  await world.until(() => pasted().length === 2);
  expect(pasted()).toEqual(["2", "2"]);
  await pc.app.changePreferences({ pastePreview: true });
  pc.hotkeys.hold(PASTE);
  const { space } = pc;
  expect(space.shortcuts?.preview.get()?.entry.body).toBe("2");
});

test("an update from a version without the setting turns it on", async () => {
  const { pc } = await withItems();
  const saved = new TextEncoder().encode(JSON.stringify({ autoCopy: true }));
  pc.app.close();
  await pc.preferences.write([{ type: "put", key: "preferences", value: saved }]);
  await pc.open();
  expect(pc.app.preferences.get()).toMatchObject({ autoCopy: true, pastePreview: true });
});

test("changing the shortcuts closes a preview, because its release is never heard", async () => {
  const { pc, hold, shown } = await withItems("1");
  hold();
  const { shortcuts } = pc.app.preferences.get();
  await pc.space.shortcuts?.change({
    ...shortcuts,
    paste: { modifiers: ["Ctrl", "Alt"], key: "V" },
  });
  expect(shown()).toBeNull();
});

test("a file shows its name, and is pasted as a file", async () => {
  const files = [createFakeFile("plan.pdf", "application/pdf", new Uint8Array(10))];
  const { world, pc, mac } = await createPair({ files });
  pc.selection.select(ok({ content: { kind: "files", files }, isProtected: false }));
  pc.hotkeys.press("Ctrl+Shift+KeyC");
  await world.until(() => mac.entries.some(({ isAvailable }) => isAvailable));
  const overlays = watchOverlays(mac.app);
  const keys = mac.hotkeys.hold(PASTE);
  expect(overlays.state.get().preview?.entry).toMatchObject({
    ...{ kind: "file", body: "plan.pdf", size: 10, picture: null },
  });
  keys?.release();
  await world.until(() => mac.selection.inserted.length === 1);
  expect(mac.selection.inserted[0]?.kind).toBe("files");
});
