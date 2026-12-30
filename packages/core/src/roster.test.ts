import { expect, test } from "vitest";
import type { Device } from "./device.ts";
import { checkFirstRoster, checkRosterChange, RECOVERY_SIGNER, type Roster } from "./roster.ts";

const device = (deviceId: string): Device => ({
  deviceId,
  name: deviceId,
  kind: "windows",
  signKey: `${deviceId}-sign`,
  agreeKey: `${deviceId}-agree`,
});
const recovery = { signKey: "r-sign", agreeKey: "r-agree" };

const first: Roster = {
  spaceId: "space",
  revision: 1,
  previous: null,
  epoch: 1,
  keyCheck: "check-1",
  devices: [device("a")],
  recovery: null,
  inbox: null,
  signerId: "a",
};
const two: Roster = {
  ...first,
  revision: 2,
  previous: "hash",
  devices: [device("a"), device("b")],
};
const next = (change: Partial<Roster>): Roster => ({ ...two, revision: 3, ...change });
const rotated = { epoch: 2, keyCheck: "check-2" };
const errorOf = (result: { ok: boolean; error?: string }) => (result.ok ? null : result.error);

test("accepts only a first roster signed by its single device", () => {
  expect(checkFirstRoster(first).ok).toBe(true);
  expect(errorOf(checkFirstRoster({ ...first, revision: 2 }))).toBe("wrong-revision");
  expect(errorOf(checkFirstRoster({ ...first, signerId: "b" }))).toBe("unknown-signer");
  expect(errorOf(checkFirstRoster({ ...two, revision: 1, previous: null }))).toBe("unknown-signer");
});

test("lets a member add, rename and turn on recovery without a new key", () => {
  expect(checkRosterChange(first, two).ok).toBe(true);
  const renamed = [{ ...device("a"), name: "new" }, device("b")];
  expect(checkRosterChange(two, next({ devices: renamed })).ok).toBe(true);
  expect(checkRosterChange(two, next({ recovery })).ok).toBe(true);
});

test.each<[string, Partial<Roster>]>([
  ["wrong-space", { spaceId: "other" }],
  ["wrong-revision", { revision: 2 }],
  ["wrong-revision", { revision: 4 }],
  ["unknown-signer", { signerId: "stranger", devices: [device("a"), device("stranger")] }],
  ["unknown-signer", { signerId: RECOVERY_SIGNER, recovery }],
  ["signer-removed", { ...rotated, signerId: "b", devices: [device("a")] }],
  ["invalid-devices", { devices: [device("a"), device("b"), device("b")] }],
  ["invalid-devices", { devices: [device("a"), device("b"), { ...device("a"), deviceId: "c" }] }],
  ["device-keys-changed", { devices: [device("a"), { ...device("b"), agreeKey: "evil" }] }],
  ["key-not-rotated", { devices: [device("a")] }],
  ["wrong-epoch", { epoch: 3, keyCheck: "check-3" }],
  ["key-check-mismatch", { epoch: 2 }],
  ["key-check-mismatch", { keyCheck: "check-2" }],
])("refuses with %s", (error, change) => {
  expect(errorOf(checkRosterChange(two, next(change)))).toBe(error);
});

test("needs a new key to remove a device or replace the recovery code", () => {
  expect(checkRosterChange(two, next({ ...rotated, devices: [device("a")] })).ok).toBe(true);
  const covered: Roster = { ...two, recovery };
  expect(errorOf(checkRosterChange(covered, next({ recovery: null })))).toBe("key-not-rotated");
  expect(checkRosterChange(covered, next({ ...rotated, recovery: null })).ok).toBe(true);
});

test("lets the recovery key bring in a device", () => {
  const covered: Roster = { ...two, recovery };
  const recovered = next({
    ...rotated,
    recovery,
    signerId: RECOVERY_SIGNER,
    devices: [device("c")],
  });
  expect(checkRosterChange(covered, recovered).ok).toBe(true);
});

test("needs a new inbox key, or none, with a new space key", () => {
  const inbox = { publicKey: "inbox-1", wrappedPrivateKey: "wrapped-1" };
  const open: Roster = { ...two, inbox };
  expect(checkRosterChange(two, next({ inbox })).ok).toBe(true);
  expect(checkRosterChange(open, next({ inbox: null })).ok).toBe(true);
  const rewrapped = { ...inbox, wrappedPrivateKey: "wrapped-2" };
  expect(errorOf(checkRosterChange(open, next({ ...rotated, inbox: rewrapped })))).toBe(
    "inbox-not-rotated",
  );
  const fresh = { ...inbox, publicKey: "inbox-2" };
  expect(checkRosterChange(open, next({ ...rotated, inbox: fresh })).ok).toBe(true);
  expect(checkRosterChange(open, next({ ...rotated, inbox: null })).ok).toBe(true);
  const deviceKey = { ...inbox, publicKey: "a-agree" };
  expect(errorOf(checkRosterChange(two, next({ inbox: deviceKey })))).toBe("invalid-devices");
});

test("limits the number of devices", () => {
  expect(errorOf(checkRosterChange(first, two, 1))).toBe("invalid-devices");
});
