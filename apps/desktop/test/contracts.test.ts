import { rmSync } from "node:fs";
import { databaseContract, filesContract, secureStoreContract } from "@sharely/testing/contracts";
import { afterEach, beforeAll, describe } from "vitest";
import { createFiles } from "../src/adapters/files.ts";
import { createDatabase, createSecureStore } from "../src/adapters/storage.ts";
import { buildBridge, createBridge } from "./bridge.ts";

/** Behind the tag that Rust puts in front. */
const pathOf = (ref: string) => ref.slice(ref.indexOf(":") + 1);

// The real Rust code, which only exists for these systems.
describe.runIf(["win32", "darwin"].includes(process.platform))("with the Rust part", () => {
  let program = "";
  beforeAll(() => {
    program = buildBridge();
  });
  const bridges: ReturnType<typeof createBridge>[] = [];
  const bridge = () => {
    const made = createBridge(program);
    bridges.push(made);
    return made;
  };
  afterEach(async () => {
    for (const made of bridges.splice(0)) await made.remove();
  });

  databaseContract("sqlite", async () => {
    const { open } = bridge();
    return { open: async () => createDatabase(await open(), "client") };
  });
  secureStoreContract("user account", async () => {
    const { open } = bridge();
    return { open: async () => createSecureStore(await open()) };
  });
  filesContract("downloads folder", async () => {
    const { open } = bridge();
    return {
      open: async () => createFiles(await open()),
      async lose(ref) {
        rmSync(`${pathOf(ref)}.sharely-part`, { force: true });
        rmSync(pathOf(ref), { force: true });
      },
    };
  });
});
