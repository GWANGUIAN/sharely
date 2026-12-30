import { expect, test } from "vitest";
import { createFakeClipboard } from "./clipboard.ts";
import { createFakeApps, createFakeFile, createFakeFiles, createFakeHotkeys } from "./input.ts";
import { createFakeDatabase, createFakeSecureStore } from "./storage.ts";
import { createFakeLifecycle, createFakeNotifications } from "./system.ts";

test("clipboard: tells protected copies from its own writes", async () => {
  const clipboard = createFakeClipboard();
  expect(await clipboard.read()).toEqual({ ok: false, error: "empty" });
  clipboard.copy("password", { isProtected: true });
  expect(await clipboard.read()).toMatchObject({ ok: true, value: { isProtected: true } });
  const content = { kind: "text", text: "hello" } as const;
  await clipboard.write(content);
  expect(await clipboard.read()).toEqual({ ok: true, value: { content, isProtected: false } });
});

test("hotkeys: refuses a taken shortcut and frees a released one", async () => {
  const hotkeys = createFakeHotkeys(["Ctrl+KeyC"]);
  let presses = 0;
  const count = () => {
    presses += 1;
  };
  expect(await hotkeys.register("Ctrl+KeyC", count)).toEqual({ ok: false, error: "taken" });
  const registered = await hotkeys.register("Alt+KeyC", count);
  hotkeys.press("Alt+KeyC");
  if (registered.ok) registered.value();
  hotkeys.press("Alt+KeyC");
  expect(presses).toBe(1);
  expect((await hotkeys.register("Alt+KeyC", count)).ok).toBe(true);
});

test("files: reads in parts and shows a file only when finished", async () => {
  const file = createFakeFile("a.txt", "text/plain", Uint8Array.of(1, 2, 3));
  expect(await file.read(1, 9)).toEqual({ ok: true, value: Uint8Array.of(2, 3) });
  const files = createFakeFiles([file], 3);
  expect(await files.create({ ...file, size: 4 })).toEqual({ ok: false, error: "full" });
  const sink = await files.create(file);
  if (!sink.ok) throw new Error(sink.error);
  await sink.value.write(1, Uint8Array.of(2, 3));
  await sink.value.write(0, Uint8Array.of(1));
  expect(files.saved.size).toBe(0);
  await sink.value.finish();
  expect(files.saved.get("a.txt")).toEqual(Uint8Array.of(1, 2, 3));
});

test("database: lists in key order and keeps its own copy", async () => {
  const database = createFakeDatabase();
  const value = Uint8Array.of(1);
  await database.write([
    { type: "put", key: "item/2", value },
    { type: "put", key: "item/1", value },
    { type: "put", key: "other", value },
    { type: "delete", key: "other" },
  ]);
  value[0] = 9;
  const kept = Uint8Array.of(1);
  expect(await database.list("item/")).toEqual({
    ok: true,
    value: [
      ["item/1", kept],
      ["item/2", kept],
    ],
  });
  expect(await database.get("other")).toEqual({ ok: true, value: null });
});

test("secure store: takes only the values it can protect", async () => {
  const store = createFakeSecureStore("key");
  const key = { kind: "key", key: {} } as const;
  expect((await store.set("device", key)).ok).toBe(true);
  expect(await store.get("device")).toEqual({ ok: true, value: key });
  expect(await store.set("device", { kind: "bytes", bytes: Uint8Array.of(1) })).toEqual({
    ok: false,
    error: "unsupported-value",
  });
});

test("notifications: need permission first", async () => {
  const notifications = createFakeNotifications();
  const message = { id: "1", title: "Sharely", body: "" };
  expect(await notifications.show(message)).toEqual({ ok: false, error: "denied" });
  await notifications.requestPermission();
  await notifications.show(message);
  const opened: string[] = [];
  notifications.onOpen((id) => opened.push(id));
  notifications.open("1");
  expect(opened).toEqual(["1"]);
  expect(notifications.visible.size).toBe(0);
});

test("lifecycle: stops after unsubscribing", () => {
  const lifecycle = createFakeLifecycle();
  const events: string[] = [];
  const stop = lifecycle.subscribe((event) => events.push(event));
  lifecycle.emit("resumed");
  stop();
  lifecycle.emit("offline");
  expect(events).toEqual(["resumed"]);
});

test("hotkeys: leaves the keys to an app that keeps its own", async () => {
  const apps = createFakeApps();
  const hotkeys = createFakeHotkeys([], apps);
  let presses = 0;
  await hotkeys.register("Alt+KeyC", () => {
    presses += 1;
  });
  hotkeys.yieldTo(["Chrome"]);
  apps.front = { name: "Chrome", isElevated: false };
  expect(hotkeys.press("Alt+KeyC")).toBe(false);
  apps.front = { name: "Notepad", isElevated: false };
  expect(hotkeys.press("Alt+KeyC")).toBe(true);
  expect(presses).toBe(1);
});

test("clipboard: tells about copies until nobody listens", async () => {
  const clipboard = createFakeClipboard();
  const heard: boolean[] = [];
  const stop = clipboard.watch(({ isProtected }) => heard.push(isProtected));
  clipboard.copy("one");
  clipboard.copy("two", { isProtected: true });
  stop();
  clipboard.copy("three");
  expect(heard).toEqual([false, true]);
});
