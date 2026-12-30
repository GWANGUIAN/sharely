// Tests that every implementation of an interface has to pass. Call them from a Vitest test file.
export { databaseContract } from "./database.ts";
export { type FileHarness, filesContract } from "./files.ts";
export { type RelayHarness, relayContract } from "./relay.ts";
export { secureStoreContract } from "./secure-store.ts";
