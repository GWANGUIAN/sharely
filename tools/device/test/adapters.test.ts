import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { databaseContract, filesContract, secureStoreContract } from "@sharely/testing/contracts";
import { expect, onTestFinished, test } from "vitest";
import { type NodeDatabase, openNodeDatabase } from "../src/node/database.ts";
import { createNodeFiles } from "../src/node/files.ts";
import { createFileSecureStore } from "../src/node/secure-store.ts";

async function createFolder(cleanUp: () => void = () => undefined) {
  const folder = await mkdtemp(join(tmpdir(), "sharely-device-"));
  onTestFinished(async () => {
    cleanUp();
    await rm(folder, { recursive: true });
  });
  return folder;
}

databaseContract("SQLite", async () => {
  let current: NodeDatabase | null = null;
  const folder = await createFolder(() => current?.close());
  return {
    async open() {
      current?.close();
      current = openNodeDatabase(join(folder, "test.sqlite"));
      return current;
    },
  };
});

secureStoreContract("files", async () => {
  const folder = await createFolder();
  return { open: async () => createFileSecureStore(folder) };
});

filesContract("Node", async () => {
  const folder = await createFolder();
  return {
    open: async () => createNodeFiles(folder),
    async lose(ref) {
      await rm(`${ref}.sharely-part`, { force: true });
      await rm(ref, { force: true });
    },
  };
});

test("a second process cannot open the same device", async () => {
  let first: NodeDatabase | null = null;
  const folder = await createFolder(() => first?.close());
  const path = join(folder, "test.sqlite");
  first = openNodeDatabase(path);
  expect(() => openNodeDatabase(path)).toThrow("locked");
});
