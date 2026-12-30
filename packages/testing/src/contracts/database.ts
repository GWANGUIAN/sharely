import type { DatabasePort } from "@sharely/platform";
import { describe, expect, it } from "vitest";
import { unwrap } from "../virtual-device.ts";

const bytes = (...values: number[]) => Uint8Array.of(...values);

/**
 * `open` opens the same database each time within one test and an empty one in the next, as if the
 * app had restarted in between.
 */
export function databaseContract(
  name: string,
  createDatabase: () => Promise<{ open: () => Promise<DatabasePort> }>,
) {
  describe(`database contract: ${name}`, () => {
    it("answers null for a key that does not exist", async () => {
      const database = await (await createDatabase()).open();
      expect(unwrap(await database.get("nothing"))).toBeNull();
      expect(unwrap(await database.list(""))).toEqual([]);
    });

    it("keeps values over a restart, byte for byte", async () => {
      const { open } = await createDatabase();
      const all = Uint8Array.from({ length: 256 }, (_, index) => index);
      const database = await open();
      unwrap(await database.write([{ type: "put", key: "all", value: all }]));
      unwrap(await database.write([{ type: "put", key: "empty", value: bytes() }]));
      const again = await open();
      expect(unwrap(await again.get("all"))).toEqual(all);
      expect(unwrap(await again.get("empty"))).toEqual(bytes());
    });

    it("lists only keys with the prefix, in order", async () => {
      const database = await (await createDatabase()).open();
      const keys = ["b/2", "a/10", "a/9", "a", "a/", "a0", "a/%", "a/_", "A/1", "a/\uffff", "a/한"];
      unwrap(await database.write(keys.map((key) => ({ type: "put", key, value: bytes(1) }))));
      const found = unwrap(await database.list("a/")).map(([key]) => key);
      expect(found).toEqual(["a/", "a/%", "a/10", "a/9", "a/_", "a/한", "a/\uffff"]);
    });

    it("applies writes in the order given", async () => {
      const database = await (await createDatabase()).open();
      unwrap(
        await database.write([
          { type: "put", key: "a", value: bytes(1) },
          { type: "put", key: "a", value: bytes(2) },
          { type: "put", key: "b", value: bytes(1) },
          { type: "delete", key: "b" },
          { type: "delete", key: "never there" },
        ]),
      );
      const entries = unwrap(await database.list(""));
      expect(entries).toEqual([["a", bytes(2)]]);
    });

    it("keeps its own copy of what goes in and out", async () => {
      const database = await (await createDatabase()).open();
      const value = bytes(1);
      unwrap(await database.write([{ type: "put", key: "a", value }]));
      value[0] = 9;
      const read = unwrap(await database.get("a"));
      if (read) read[0] = 8;
      expect(unwrap(await database.get("a"))).toEqual(bytes(1));
    });

    it("takes writes that overlap, each as a whole", async () => {
      const { open } = await createDatabase();
      const database = await open();
      const pairs = Array.from({ length: 50 }, (_, index) => index);
      await Promise.all(
        pairs.map((index) =>
          database.write([
            { type: "put", key: "left", value: bytes(index) },
            { type: "put", key: "right", value: bytes(index) },
            { type: "put", key: `n/${index}`, value: bytes(index) },
          ]),
        ),
      );
      const again = await open();
      expect(unwrap(await again.get("left"))).toEqual(unwrap(await again.get("right")));
      expect(unwrap(await again.list("n/"))).toHaveLength(50);
    });

    it("holds a value as large as a long text", async () => {
      const { open } = await createDatabase();
      const value = new Uint8Array(3 * 1024 * 1024).fill(7);
      unwrap(await (await open()).write([{ type: "put", key: "long", value }]));
      expect(unwrap(await (await open()).get("long"))?.length).toBe(value.length);
    });
  });
}
