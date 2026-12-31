import { createFakeFile } from "@sharely/platform";
import { expect, test } from "vitest";
import * as z from "zod/mini";
import { createClipboard } from "../src/adapters/clipboard.ts";
import { createShortcuts } from "../src/adapters/shortcuts.ts";
import { createDatabase } from "../src/adapters/storage.ts";
import { createFileDrops, createLinkTitles, createUpdater } from "../src/adapters/system.ts";
import { openDesktopSettings } from "../src/desktop-settings.ts";
import { type NativeEvent, parseNativeEvent } from "../src/native/events.ts";
import { decodeFrame, encodeFrame, type Frame } from "../src/native/frame.ts";
import { createNative, nothing, system } from "../src/native/native.ts";
import { linkOverlays } from "../src/overlay-link.ts";

type Answer = (request: Record<string, unknown>, blobs: Frame["blobs"]) => Frame | Promise<Frame>;
const done: Frame = { body: { ok: null }, blobs: [] };
const text = (value: string) => new TextEncoder().encode(value);

/** Rust, as the tests want it to answer. */
function fakeNative(answer: Answer = () => done) {
  const requests: Record<string, unknown>[] = [];
  const listeners = new Set<(event: NativeEvent) => void>();
  const native = createNative(
    async (_, bytes) => {
      const frame = decodeFrame(bytes);
      const body = z.parse(z.record(z.string(), z.unknown()), frame?.body);
      requests.push(body);
      return encodeFrame(await answer(body, frame?.blobs ?? []));
    },
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  );
  const emit = (event: NativeEvent) => {
    for (const listener of listeners) listener(event);
  };
  return { native, requests, emit };
}

test("a frame keeps its bytes, and a broken one is refused", () => {
  const frame = { body: { a: "한글" }, blobs: [Uint8Array.of(0, 255), new Uint8Array()] };
  const bytes = encodeFrame(frame);
  expect(decodeFrame(bytes)).toEqual(frame);
  for (let end = 0; end < bytes.length; end++) expect(decodeFrame(bytes.slice(0, end))).toBeNull();
  expect(decodeFrame(new Uint8Array([...bytes, 0]))).toBeNull();
});

test("an answer of another shape is a bug, a refusal is not", async () => {
  const strange = fakeNative(() => ({ body: { ok: 1 }, blobs: [] }));
  const request = { ...system({ do: "x" }), answer: nothing };
  await expect(strange.native.call(request)).rejects.toThrow("bad answer to x");
  const refusing = fakeNative(() => ({ body: { error: "taken" }, blobs: [] }));
  expect(await refusing.native.call(request)).toEqual({ ok: false, error: "taken" });
});

test("events of another shape are ignored", () => {
  const event = { type: "copied", text: "a", isProtected: false };
  expect(parseNativeEvent(event)).toEqual(event);
  for (const bad of [null, {}, { type: "copied" }, { type: "lifecycle", event: "x" }]) {
    expect(parseNativeEvent(bad)).toBeNull();
  }
});

test("a shortcut calls back until it is released", async () => {
  const { native, requests, emit } = fakeNative((request) =>
    request.accelerator === "Alt+KeyV" ? { body: { error: "taken" }, blobs: [] } : done,
  );
  const { hotkeys } = createShortcuts(native, "windows", async () => undefined);
  let presses = 0;
  const copy = await hotkeys.register("Alt+KeyC", () => {
    presses += 1;
  });
  const paste = await hotkeys.register("Alt+KeyV", () => expect.unreachable());
  expect(paste).toEqual({ ok: false, error: "taken" });
  emit({ type: "hotkey", id: 1 });
  emit({ type: "hotkey", id: 2 });
  expect(presses).toBe(1);
  if (copy.ok) copy.value();
  emit({ type: "hotkey", id: 1 });
  expect(presses).toBe(1);
  expect(requests.at(-1)).toEqual({ do: "hotkey-release", id: 1 });
});

test("a shortcut that is held passes on its arrows and its release", async () => {
  const { native, requests, emit } = fakeNative();
  const { hotkeys } = createShortcuts(native, "windows", async () => undefined);
  const heard: unknown[] = [];
  await hotkeys.register("Alt+KeyC", () => heard.push("copy"));
  const paste = await hotkeys.register("Alt+KeyV", () => heard.push("press"), {
    onArrow: (arrow) => heard.push(arrow),
    onRelease: (isSameApp) => heard.push(isSameApp),
  });
  expect(requests.map(({ holds }) => holds)).toEqual([false, true]);
  const events: NativeEvent[] = [
    { type: "hotkey", id: 2 },
    { type: "hotkey-arrow", id: 2, arrow: "left" },
    { type: "hotkey-arrow", id: 1, arrow: "right" },
    { type: "hotkey-released", id: 2, isSameApp: true },
  ];
  for (const event of events) {
    expect(parseNativeEvent(event)).toEqual(event);
    emit(event);
  }
  expect(heard).toEqual(["press", "left", true]);
  if (paste.ok) paste.value();
  emit({ type: "hotkey-released", id: 2, isSameApp: true });
  expect(heard).toHaveLength(3);
});

test("only a Mac asks for a permission, and hears when it is there", async () => {
  const answer = { isGranted: false, list: "accessibility" };
  const { native, requests, emit } = fakeNative(() => ({ body: { ok: answer }, blobs: [] }));
  expect(createShortcuts(native, "windows", async () => undefined).access).toBeNull();
  const { access, keyboard } = createShortcuts(native, "macos", async () => undefined);
  if (!access) throw new Error("a Mac has this permission");
  expect(keyboard).toBe("mac");
  expect(await access.read()).toEqual(answer);
  let grants = 0;
  const stop = access.onGranted(() => {
    grants += 1;
  });
  emit({ type: "access-granted" });
  stop();
  emit({ type: "access-granted" });
  expect(grants).toBe(1);
  expect(requests).toEqual([{ do: "access" }]);
});

test("pasting without the permission has an answer of its own", async () => {
  const { native } = fakeNative(() => ({ body: { error: "not-allowed" }, blobs: [] }));
  const { selection } = createShortcuts(native, "macos", async () => undefined);
  const refused = { ok: false, error: "not-allowed" };
  expect(await selection.replace({ kind: "text", text: "a" })).toEqual(refused);
  expect(await selection.read()).toEqual(refused);
});

test("pasting waits until the panel has given the focus back", async () => {
  const steps: string[] = [];
  let finish: () => void = () => undefined;
  const { native } = fakeNative(async (request) => {
    if (request.do === "overlays") {
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
    }
    steps.push(String(request.do));
    return done;
  });
  const link = linkOverlays(native);
  const state = { locale: "en", keyboard: "pc", hud: null, panel: null, preview: null } as const;
  link.follow({
    state: { get: () => state, subscribe: () => () => undefined },
    act: () => undefined,
    close: () => undefined,
  });
  const { selection } = createShortcuts(native, "windows", link.settled);
  const pasted = selection.replace({ kind: "text", text: "a" });
  await new Promise((resolve) => setImmediate(resolve));
  expect(steps).toEqual([]);
  finish();
  expect(await pasted).toEqual({ ok: true, value: undefined });
  expect(steps).toEqual(["overlays", "selection-replace"]);
});

test("a selection comes with its bytes and its mark", async () => {
  const { native } = fakeNative(() => ({
    body: { ok: { content: { kind: "text" }, isProtected: true } },
    blobs: [text("비밀")],
  }));
  const { selection } = createShortcuts(native, "windows", async () => undefined);
  expect(await selection.read()).toEqual({
    ok: true,
    value: { content: { kind: "text", text: "비밀" }, isProtected: true },
  });
});

test("only files with a place on this computer can be pasted", async () => {
  const { native, requests } = fakeNative();
  const clipboard = createClipboard(native);
  const file = (ref: string | null) => createFakeFile("a", "", new Uint8Array(), ref);
  const nowhere = await clipboard.write({ kind: "files", files: [file("1"), file(null)] });
  expect(nowhere).toEqual({ ok: false, error: "unsupported" });
  expect(requests).toEqual([]);
  await clipboard.write({ kind: "files", files: [file("1"), file("2")] });
  expect(requests).toEqual([
    { do: "clipboard-write", content: { kind: "files", refs: ["1", "2"] } },
  ]);
});

test("copies are watched only while someone listens", () => {
  const { native, requests, emit } = fakeNative();
  const clipboard = createClipboard(native);
  const heard: unknown[] = [];
  const stop = clipboard.watch(({ content }) => heard.push(content));
  const stopOther = clipboard.watch(() => undefined);
  emit({ type: "copied", text: "a", isProtected: false });
  stop();
  stopOther();
  emit({ type: "copied", text: "b", isProtected: false });
  expect(heard).toEqual([{ kind: "text", text: "a" }]);
  expect(requests).toEqual([
    { do: "clipboard-watch", on: true },
    { do: "clipboard-watch", on: false },
  ]);
});

test("a read sees what was written just before it", async () => {
  const steps: unknown[] = [];
  const { native } = fakeNative(async (request) => {
    if (request.do === "write") await new Promise((resolve) => setImmediate(resolve));
    steps.push(request.do);
    return request.do === "get" ? { body: { ok: false }, blobs: [] } : done;
  });
  const database = createDatabase(native, "client");
  const write = database.write([{ type: "put", key: "a", value: text("1") }]);
  expect(await database.get("a")).toEqual({ ok: true, value: null });
  await write;
  expect(steps).toEqual(["write", "get"]);
});

test("a title that takes too long is given up", async () => {
  const { native } = fakeNative(() => new Promise(() => undefined));
  const abort = new AbortController();
  const title = createLinkTitles(native).titleOf("https://example.com", abort.signal);
  abort.abort();
  expect(await title).toBeNull();
});

test("dropped files can be read", async () => {
  const { native, emit } = fakeNative((request) =>
    request.do === "file-read" ? { body: { ok: null }, blobs: [text("hi")] } : done,
  );
  const names: string[] = [];
  createFileDrops(native).subscribe(async (event) => {
    if (event.kind !== "dropped") return void names.push(event.kind);
    const read = await event.files[0]?.read(0, 2);
    names.push(read?.ok ? new TextDecoder().decode(read.value) : "failed");
  });
  const info = { name: "a.txt", mime: "text/plain", size: 2, modifiedAt: null, ref: "1" };
  emit({ type: "files-over" });
  emit({ type: "files-dropped", files: [info] });
  await expect.poll(() => names).toEqual(["over", "hi"]);
});

test("settings of the window survive, and damaged ones fall back", async () => {
  const saved = new Map<string, Uint8Array<ArrayBuffer>>();
  const { native } = fakeNative((request, blobs) => {
    if (request.do === "write" && blobs[0]) saved.set("desktop", blobs[0]);
    if (request.do !== "get") return done;
    const value = saved.get("desktop");
    return { body: { ok: value !== undefined }, blobs: value ? [value] : [] };
  });
  const open = () => openDesktopSettings(createDatabase(native, "preferences"));
  const settings = await open();
  expect(settings.get()).toEqual({ keepRunning: true, toldAboutTray: false });
  await settings.change({ keepRunning: false });
  expect((await open()).get()).toEqual({ keepRunning: false, toldAboutTray: false });
  saved.set("desktop", text("{"));
  expect((await open()).get().keepRunning).toBe(true);
});

test("an update keeps the words of Rust, and a wrong signature is not a bad connection", async () => {
  const answers: Record<string, Frame["body"]> = {
    "update-check": { ok: { version: "1.0.1" } },
    "update-download": { error: "invalid-signature" },
    "update-install": { error: "something else" },
  };
  const { native } = fakeNative(({ do: name }) => ({
    body: answers[String(name)] ?? { error: "unavailable" },
    blobs: [],
  }));
  const updater = createUpdater(native, "1.0.0");
  expect(await updater.check()).toEqual({ ok: true, value: { version: "1.0.1" } });
  expect(await updater.download()).toEqual({ ok: false, error: "invalid-signature" });
  expect(await updater.install()).toEqual({ ok: false, error: "unavailable" });
});
