import { err, ok } from "@sharely/core";
import { expect, test, vi } from "vitest";
import { createFiles } from "../src/adapters/files.ts";
import { createDatabase } from "../src/adapters/storage.ts";
import { createFakeNative } from "./fake-native.ts";

const bytes = (...values: number[]) => new Uint8Array(values);
const now = () => Promise.resolve();

test("values go to the native part and back as bytes", async () => {
  const saved = new Map<string, Uint8Array<ArrayBuffer>>();
  const { native } = createFakeNative((request, blobs) => {
    if (request.do === "write") {
      const writes = request.writes as { type: string; key: string }[];
      writes.forEach(({ key }, index) => {
        saved.set(key, new Uint8Array(blobs[index] ?? []));
      });
      return { ok: null };
    }
    if (request.do === "list") return { ok: [...saved.keys()], blobs: [...saved.values()] };
    const value = saved.get(String(request.key));
    return { ok: value !== undefined, blobs: value ? [value] : [] };
  });
  const database = createDatabase(native, "client");
  const writes = [
    { type: "put", key: "a", value: bytes(0, 255) },
    { type: "put", key: "b", value: bytes() },
  ] as const;
  expect(await database.write(writes)).toEqual(ok(undefined));
  expect(await database.get("a")).toEqual(ok(bytes(0, 255)));
  expect(await database.get("none")).toEqual(ok(null));
  expect(await database.list("")).toEqual(
    ok([
      ["a", bytes(0, 255)],
      ["b", bytes()],
    ]),
  );
});

test("errors keep their meaning, and unknown ones become a common one", async () => {
  const words = ["full", "something new"];
  const { native } = createFakeNative(() => ({ error: words.shift() ?? "" }));
  const database = createDatabase(native, "client");
  expect(await database.get("a")).toEqual(err("full"));
  expect(await database.get("a")).toEqual(err("unavailable"));
});

test("picked files wait until the page may write again", async () => {
  const info = { ref: "picked:1", name: "a.txt", mime: "text/plain", size: 3, modifiedAt: null };
  const { native } = createFakeNative(({ do: name }) =>
    name === "pick-files" ? { ok: [info] } : { ok: null, blobs: [bytes(1, 2, 3)] },
  );
  let isOwner: () => void = () => undefined;
  const whenOwner = () => new Promise<void>((resolve) => (isOwner = resolve));
  const picked = vi.fn();
  const picking = createFiles(native, whenOwner).pick().then(picked);
  await new Promise((resolve) => setImmediate(resolve));
  expect(picked).not.toHaveBeenCalled();
  isOwner();
  await picking;
  const [file] = picked.mock.calls[0]?.[0] ?? [];
  expect(file).toMatchObject(info);
  expect(await file.read(0, 3)).toEqual(ok(bytes(1, 2, 3)));
});

test("names of received files cannot lead out of the folder", async () => {
  const names: unknown[] = [];
  const { native } = createFakeNative((request) => {
    names.push(request.name);
    return { ok: "download:1" };
  });
  const wanted = { name: "../../evil.apk", mime: "", size: 1 };
  expect((await createFiles(native, now).create(wanted)).ok).toBe(true);
  expect(names[0]).not.toContain("/");
});
