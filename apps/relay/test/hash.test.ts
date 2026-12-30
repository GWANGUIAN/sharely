import { expect, it } from "vitest";
import { hmac } from "../src/security/hash.ts";

it("hashes registration keys like the admin tool", async () => {
  // The same values are in tools/admin/src/registration-keys.test.ts.
  expect(await hmac("pepper", "23456789ABCDEFGH")).toBe(
    "sHRJrufZsfQeLmvLIqt4ooNIicGlme1WQ_dZYH1Sa7M",
  );
});
