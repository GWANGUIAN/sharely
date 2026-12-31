import { ok } from "@sharely/core";
import { createFakeFile } from "@sharely/platform";
import { expect, test } from "vitest";
import {
  type OverlayAction,
  parseOverlayAction,
  parseOverlayState,
  watchOverlays,
} from "../src/state/overlays.ts";
import { createPair } from "./world.ts";

const COPY = "Ctrl+Shift+KeyC";
const PASTE = "Ctrl+Shift+KeyV";
const PANEL = "Ctrl+Shift+Space";

async function behindOtherApp(options: Parameters<typeof createPair>[0] = {}) {
  const pair = await createPair(options);
  const { pc } = pair;
  pc.apps.front = { name: "Notepad", isElevated: false };
  pc.lifecycle.emit("paused");
  return { ...pair, overlays: watchOverlays(pc.app) };
}

test("another window gets what it shows as plain data, and answers the same way", async () => {
  const { world, pc, mac, overlays } = await behindOtherApp();
  expect(overlays.state.get()).toEqual({
    ...{ locale: "en", keyboard: "pc" },
    ...{ hud: null, panel: null, preview: null },
  });
  await mac.space.sending.send("first", "all");
  await mac.space.sending.send("x".repeat(5_000), "all");
  await world.until(() => pc.entries.length === 2);
  pc.hotkeys.press(PANEL);
  const state = overlays.state.get();
  expect(parseOverlayState(JSON.parse(JSON.stringify(state)))).toEqual(state);
  expect(state.panel?.openedAt).toBe(world.clock.now());
  expect(state.panel?.entries.map(({ body }) => body.length)).toEqual([2_000, 5]);

  overlays.act({ type: "pick", id: pc.entry("first").id });
  await world.until(() => pc.selection.inserted.length === 1);
  expect(pc.selection.inserted).toEqual([{ kind: "text", text: "first" }]);
  await world.until(() => overlays.state.get().hud?.message.kind === "pasted");
  expect(overlays.state.get().panel).toBeNull();
});

test("an open panel shows what arrives, and keeps the time at which it opened", async () => {
  const { world, pc, mac, overlays } = await behindOtherApp();
  pc.hotkeys.press(PANEL);
  const openedAt = overlays.state.get().panel?.openedAt;
  await mac.space.sending.send("new", "all");
  await world.until(() => overlays.state.get().panel?.entries.length === 1);
  expect(overlays.state.get().panel?.openedAt).toBe(openedAt);
  overlays.act({ type: "close-panel" });
  expect(overlays.state.get().panel).toBeNull();
});

test("the message about marked content waits while the pointer is on it", async () => {
  const { world, pc, mac, overlays } = await behindOtherApp();
  pc.selection.select(ok({ content: { kind: "text", text: "secret" }, isProtected: true }));
  pc.hotkeys.press(COPY);
  await world.until(() => overlays.state.get().hud?.message.kind === "protected");
  overlays.act({ type: "hold" });
  await world.clock.advance(60_000);
  expect(overlays.state.get().hud).not.toBeNull();
  overlays.act({ type: "send-once" });
  await world.until(() => mac.entries.length === 1);
});

test("nothing from another window is believed without a check", () => {
  const good: OverlayAction = { type: "yield", app: "Chrome" };
  expect(parseOverlayAction(good)).toEqual(good);
  for (const bad of [null, "pick", { type: "pick" }, { type: "quit" }, { type: "yield", app: 1 }]) {
    expect(parseOverlayAction(bad)).toBeNull();
  }
  expect(parseOverlayState({ locale: "en", hud: { message: { kind: "x" }, id: 1 } })).toBeNull();
});

test("copied files are sent one by one, and received ones are pasted as files", async () => {
  const files = ["a.txt", "b.png"].map((name) => createFakeFile(name, "", new Uint8Array(10)));
  const { world, pc, mac } = await behindOtherApp({ files });
  pc.selection.select(ok({ content: { kind: "files", files }, isProtected: false }));
  pc.hotkeys.press(COPY);
  await world.until(() => mac.entries.filter(({ isAvailable }) => isAvailable).length === 2);
  expect(mac.entries.map(({ body }) => body).sort()).toEqual(["a.txt", "b.png"]);

  mac.apps.front = { name: "Notepad", isElevated: false };
  mac.hotkeys.press(PASTE);
  await world.until(() => mac.selection.inserted.length === 1);
  const [pasted] = mac.selection.inserted;
  expect(pasted?.kind === "files" && pasted.files.map(({ name }) => name)).toEqual([
    mac.entries[0]?.body,
  ]);
});
