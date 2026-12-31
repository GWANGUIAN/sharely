import { unwrap } from "@sharely/testing";
import { databaseContract, filesContract, secureStoreContract } from "@sharely/testing/contracts";
import { expect, it } from "vitest";
import { createDatabase } from "../src/storage/database.ts";
import { createFiles } from "../src/storage/files.ts";
import { createSecureStore } from "../src/storage/secure-store.ts";
import { openWebStore } from "../src/storage/web-store.ts";

const newName = () => `test-${crypto.randomUUID()}`;
const noFiles = async () => [];

databaseContract("IndexedDB", async () => {
  const name = newName();
  return { open: async () => createDatabase(openWebStore(name), "client") };
});

secureStoreContract("IndexedDB", async () => {
  const name = newName();
  return { open: async () => createSecureStore(openWebStore(name)) };
});

filesContract("IndexedDB", async () => {
  const name = newName();
  const open = async () => createFiles(openWebStore(name), noFiles);
  return { open, lose: async (ref) => (await open()).delete([ref]) };
});

const file = { name: "photo.png", mime: "image/png", size: 3 };

it("opens again after the connection to the database was lost", async () => {
  const name = newName();
  const database = createDatabase(openWebStore(name), "client");
  unwrap(await database.write([{ type: "put", key: "a", value: Uint8Array.of(1) }]));
  // A newer version of the database closes the open connection, as Safari does by itself.
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
  });
  unwrap(await database.write([{ type: "put", key: "a", value: Uint8Array.of(2) }]));
  expect(unwrap(await database.get("a"))).toEqual(Uint8Array.of(2));
});

it("gives a finished file to the share sheet, and never an unfinished one", async () => {
  const files = createFiles(openWebStore(newName()), noFiles);
  const sink = unwrap(await files.create(file));
  unwrap(await sink.write(0, Uint8Array.of(1, 2, 3)));
  expect(await files.fileOf(sink.ref)).toEqual({ ok: false, error: "missing" });
  unwrap(await sink.finish());
  const shared = unwrap(await files.fileOf(sink.ref));
  expect([shared.name, shared.type, shared.size]).toEqual(["photo.png", "image/png", 3]);
});

it("keeps nothing of a deleted file, not even a part that arrives late", async () => {
  const store = openWebStore(newName());
  const files = createFiles(store, noFiles);
  const sink = unwrap(await files.create(file));
  unwrap(await sink.write(0, Uint8Array.of(1)));
  expect(await files.refs()).toEqual([sink.ref]);
  await files.delete([sink.ref]);
  expect(await sink.write(1, Uint8Array.of(2))).toEqual({ ok: false, error: "missing" });
  expect(await files.refs()).toEqual([]);
  const parts = await store.read(["parts"], (transaction) => {
    const count = transaction.objectStore("parts").count();
    return () => count.result;
  });
  expect(unwrap(parts)).toBe(0);
});

it("refuses a file that is larger than the free space", async () => {
  const files = createFiles(openWebStore(newName()), noFiles);
  const size = Number.MAX_SAFE_INTEGER;
  expect(await files.create({ ...file, size })).toEqual({ ok: false, error: "full" });
});
