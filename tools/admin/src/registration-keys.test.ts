import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { parseCode, REGISTRATION_KEY } from "@sharely/core";
import { beforeEach, describe, expect, it } from "vitest";
import type { Query } from "./cloudflare.ts";
import {
  createKey,
  hashKey,
  listKeys,
  readUsage,
  revokeKey,
  statusOf,
} from "./registration-keys.ts";

const schema = new URL("../../../apps/relay/migrations/0001_initial.sql", import.meta.url);

let database: DatabaseSync;
const query: Query = async <Row>(sql: string, ...values: (number | string | null)[]) =>
  database.prepare(sql).all(...values) as Row[];

beforeEach(() => {
  database = new DatabaseSync(":memory:");
  database.exec(readFileSync(schema, "utf8"));
});

const wanted = { memo: "a friend", uses: 1, days: null };

describe("registration keys", () => {
  it("hashes like the relay", () => {
    // The same values are in apps/relay/test/hash.test.ts.
    expect(hashKey("pepper", "SHRL-2345-6789-ABCD-EFGH")).toBe(
      "sHRJrufZsfQeLmvLIqt4ooNIicGlme1WQ_dZYH1Sa7M",
    );
  });

  it("stores only a hash of a key", async () => {
    const { key } = await createKey(query, "pepper", wanted);
    const body = parseCode(REGISTRATION_KEY, key);
    expect(body).toHaveLength(16);
    const stored = JSON.stringify(database.prepare("SELECT * FROM registration_keys").all());
    expect(stored).toContain(hashKey("pepper", key));
    expect(stored).not.toContain(body);
    expect(stored).not.toContain(key);
  });

  it("lists how keys are doing", async () => {
    const now = 1_000;
    const used = await createKey(query, "pepper", wanted, now);
    const revoked = await createKey(query, "pepper", wanted, now + 1);
    await createKey(query, "pepper", { ...wanted, days: 1 }, now + 2);
    await createKey(query, "pepper", { ...wanted, uses: 3 }, now + 3);
    database
      .prepare(
        "INSERT INTO spaces (id, registration_key_id, created_at, stored_bytes) VALUES (?, ?, 1, 5)",
      )
      .run("space", used.id);
    expect(await revokeKey(query, revoked.id)).toBe(true);
    expect(await revokeKey(query, "unknown")).toBe(false);
    const later = now + 2 * 24 * 60 * 60 * 1000;
    const keys = await listKeys(query);
    expect(keys.map((key) => statusOf(key, later))).toEqual([
      "used",
      "revoked",
      "expired",
      "active",
    ]);
    expect(await readUsage(query)).toEqual({ spaces: 1, bytes: 5 });
  });

  it.each([{ uses: 0 }, { uses: Number.NaN }, { days: 0 }, { days: Number.NaN }])(
    "refuses %o",
    async (wrong) => {
      await expect(createKey(query, "pepper", { ...wanted, ...wrong })).rejects.toThrow("must be");
    },
  );
});
