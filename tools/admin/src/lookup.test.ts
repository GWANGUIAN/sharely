import { expect, test } from "vitest";
import { addressesOf, type Dns } from "./lookup.ts";

const HOST = "new.example";
const failure = (code: string) => Object.assign(new Error(code), { code });
const dns = (parts: Partial<Dns>): Dns => ({
  system: () => Promise.reject(failure("ENOTFOUND")),
  zone: () => Promise.reject(failure("ESERVFAIL")),
  ...parts,
});

test("finds a new domain that the DNS server of this computer still remembers as missing", async () => {
  const found = await addressesOf(HOST, dns({ zone: async () => ["192.0.2.1"] }));
  expect(found).toEqual([{ address: "192.0.2.1", family: 4 }]);
});

test("does not ask the zone when the usual answer is there", async () => {
  const usual = [{ address: "192.0.2.2", family: 4 }];
  const zone = () => Promise.reject(new Error("asked for nothing"));
  expect(await addressesOf(HOST, dns({ system: async () => usual, zone }))).toBe(usual);
});

test("a domain that exists nowhere stays unknown", async () => {
  await expect(addressesOf(HOST, dns({}))).rejects.toMatchObject({ code: "ENOTFOUND" });
  await expect(addressesOf(HOST, dns({ zone: async () => [] }))).rejects.toMatchObject({
    code: "ENOTFOUND",
  });
});

test("other failures are not hidden", async () => {
  const system = () => Promise.reject(failure("EAI_AGAIN"));
  await expect(
    addressesOf(HOST, dns({ system, zone: async () => ["192.0.2.1"] })),
  ).rejects.toMatchObject({ code: "EAI_AGAIN" });
});
