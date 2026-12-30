import { RECOVERY_SIGNER, type Roster } from "@sharely/core";
import { rosterBytes, toBase64Url, toUtf8 } from "@sharely/protocol";
import { expect, test } from "vitest";
import { exportDeviceKeys, importDeviceKeys, sign, verifySignature } from "./device-keys.ts";
import {
  createRecoveryCode,
  createRecoveryKeys,
  openRecovery,
  recoverySecrets,
  sealRecovery,
} from "./recovery.ts";
import {
  changeRoster,
  createRoster,
  sealForAll,
  type VerifiedRoster,
  verifyOwnSignature,
  verifyRosterChange,
  verifyRosterChanges,
} from "./roster.ts";
import { createSpaceKey, nextSpaceKey, openSpaceKey, sealSpaceKey } from "./space-key.ts";
import { createDevice, errorOf, unwrap, uuid } from "./test-kit.ts";

const [a, b, c, server] = (await Promise.all([1, 2, 3, 4].map(createDevice))) as [
  Awaited<ReturnType<typeof createDevice>>,
  Awaited<ReturnType<typeof createDevice>>,
  Awaited<ReturnType<typeof createDevice>>,
  Awaited<ReturnType<typeof createDevice>>,
];
const key = createSpaceKey(uuid(100));
const signerA = { id: a.device.deviceId, keys: a.keys };
const signerB = { id: b.device.deviceId, keys: b.keys };
const first = await createRoster(key, a.device, a.keys);
const two = unwrap(await changeRoster(first, { devices: [a.device, b.device] }, key, signerA));

/** What a server could build: a roster of its choice under a signature it can make. */
async function forge(base: VerifiedRoster, change: Partial<Roster>) {
  const honest = unwrap(await changeRoster(base, {}, key, signerA)).roster;
  const body = toUtf8(JSON.stringify({ ...honest, ...change }));
  return { body: toBase64Url(body), signature: await sign(server.keys, rosterBytes(body)) };
}

test("follows signed changes from the roster it trusts", async () => {
  const three = unwrap(
    await changeRoster(two, { devices: [a.device, b.device, c.device] }, key, signerB),
  );
  const latest = unwrap(await verifyRosterChanges(first, [two.signed, three.signed]));
  expect(latest.roster).toEqual(three.roster);
  expect(errorOf(await verifyRosterChanges(first, [three.signed]))).toBe("wrong-revision");
  expect(errorOf(await verifyRosterChange(three, two.signed))).toBe("wrong-revision");
});

test("refuses a device that the server adds", async () => {
  const devices = [a.device, b.device, server.device];
  const underItsOwnName = await forge(two, { devices, signerId: server.device.deviceId });
  expect(errorOf(await verifyRosterChange(two, underItsOwnName))).toBe("unknown-signer");
  const underAName = await forge(two, { devices });
  expect(errorOf(await verifyRosterChange(two, underAName))).toBe("invalid-signature");
});

test("refuses a change of one letter in a signed roster", async () => {
  const body = toUtf8(JSON.stringify({ ...two.roster, devices: [a.device, server.device] }));
  const altered = { ...two.signed, body: toBase64Url(body) };
  expect(errorOf(await verifyRosterChange(first, altered))).toBe("invalid-signature");
});

test("refuses a roster made for another history", async () => {
  const renamed = { ...a.device, name: "renamed" };
  const branch = unwrap(await changeRoster(first, { devices: [renamed, b.device] }, key, signerA));
  const onBranch = unwrap(await changeRoster(branch, {}, key, signerA));
  expect(errorOf(await verifyRosterChange(two, onBranch.signed))).toBe("wrong-previous");
});

test("gives a new key to the devices that stay and not to the one that left", async () => {
  const newKey = nextSpaceKey(key);
  const without = { devices: [a.device] };
  expect(errorOf(await changeRoster(two, without, key, signerA))).toBe("key-not-rotated");
  expect(errorOf(await changeRoster(two, without, newKey, signerB))).toBe("signer-removed");
  const after = unwrap(await changeRoster(two, without, newKey, signerA));
  const envelopes = unwrap(await sealForAll(after.roster, newKey));
  expect(envelopes.map(({ recipientId }) => recipientId)).toEqual([a.device.deviceId]);

  const [envelope] = envelopes as [(typeof envelopes)[0]];
  const { spaceId, keyCheck } = after.roster;
  expect(unwrap(await openSpaceKey(spaceId, envelope, a.keys.agree, keyCheck))).toEqual(newKey);
  expect(errorOf(await openSpaceKey(spaceId, envelope, b.keys.agree, keyCheck))).toBe(
    "decrypt-failed",
  );
  const back = unwrap(await changeRoster(after, {}, newKey, signerA));
  expect(errorOf(await changeRoster(back, {}, newKey, signerB))).toBe("unknown-signer");
});

test("refuses a space key that the server made", async () => {
  const { spaceId, keyCheck } = two.roster;
  const id = a.device.deviceId;
  const evil = unwrap(await sealSpaceKey(createSpaceKey(spaceId), id, a.device.agreeKey));
  expect(errorOf(await openSpaceKey(spaceId, evil, a.keys.agree, keyCheck))).toBe(
    "key-check-mismatch",
  );
  const real = unwrap(await sealSpaceKey(key, id, a.device.agreeKey));
  for (const change of [{ epoch: 2 }, { recipientId: b.device.deviceId }]) {
    const relabelled = { ...real, ...change };
    expect(errorOf(await openSpaceKey(spaceId, relabelled, a.keys.agree, keyCheck))).toBe(
      "decrypt-failed",
    );
  }
});

test("stores and loads device keys", async () => {
  const loaded = unwrap(
    await importDeviceKeys(await exportDeviceKeys(a.keys), { extractable: false }),
  );
  const data = toUtf8("data");
  const signature = await sign(loaded, data);
  expect(await verifySignature(a.device.signKey, signature, data)).toBe(true);
  expect(await verifySignature(b.device.signKey, signature, data)).toBe(false);
  expect(await verifySignature(a.device.signKey, signature, toUtf8("date"))).toBe(false);
  await expect(exportDeviceKeys(loaded)).rejects.toThrow();
  const broken = { ...(await exportDeviceKeys(a.keys)), signPrivate: "AAAA" };
  expect(errorOf(await importDeviceKeys(broken, { extractable: false }))).toBe("invalid-key");
});

test("brings a new device in with the recovery code, also after the key changed", async () => {
  const code = createRecoveryCode();
  const { keys, publicKeys } = await createRecoveryKeys();
  const anchor = unwrap(await changeRoster(two, { recovery: publicKeys }, key, signerA));
  const { bundle } = unwrap(await sealRecovery(code, keys, anchor));

  // Device B is removed later. Nobody needs the code for that.
  const newKey = nextSpaceKey(key);
  const later = unwrap(await changeRoster(anchor, { devices: [a.device] }, newKey, signerA));
  const envelopes = unwrap(await sealForAll(later.roster, newKey));

  const opened = unwrap(await openRecovery(code.toLowerCase(), bundle));
  const latest = unwrap(await verifyRosterChanges(opened.anchor, [later.signed]));
  const envelope = envelopes.find(({ recipientId }) => recipientId === RECOVERY_SIGNER);
  if (!envelope) throw new Error("no envelope for the recovery key");
  const { spaceId, keyCheck } = latest.roster;
  const current = unwrap(await openSpaceKey(spaceId, envelope, opened.keys.agree, keyCheck));
  expect(current).toEqual(newKey);

  const signer = { id: RECOVERY_SIGNER, keys: opened.keys };
  const recovered = unwrap(
    await changeRoster(latest, { devices: [c.device] }, nextSpaceKey(current), signer),
  );
  expect(errorOf(await verifyRosterChange(later, recovered.signed))).toBeNull();
});

test("opens a recovery bundle only with its code", async () => {
  const code = createRecoveryCode();
  expect(code).toMatch(/^SRCV(-[2-9A-HJKMNP-Z]{4}){7}$/);
  const { keys, publicKeys } = await createRecoveryKeys();
  const anchor = unwrap(await changeRoster(two, { recovery: publicKeys }, key, signerA));
  const { bundle, lookup } = unwrap(await sealRecovery(code, keys, anchor));
  expect(errorOf(await openRecovery(createRecoveryCode(), bundle))).toBe("invalid-bundle");
  expect(errorOf(await openRecovery("SRCV-1", bundle))).toBe("invalid-code");
  const { wrapKey } = unwrap(await recoverySecrets(code));
  expect(toBase64Url(wrapKey)).not.toBe(lookup);
});

test("makes recovery codes without favouring letters", () => {
  // 248…255 would favour the first letters, so they are skipped.
  const bytes = [255, 248, 247, 0];
  const code = createRecoveryCode((length) =>
    Uint8Array.from({ length }, (_, index) => bytes[index % 4] ?? 0),
  );
  expect(code.replace(/^SRCV|-/g, "")).toBe("Z2".repeat(14));
});

test("checks who signed a roster that stands alone", async () => {
  expect(errorOf(await verifyOwnSignature(two.signed))).toBeNull();
  const forged = await forge(two, {});
  expect(errorOf(await verifyOwnSignature(forged))).toBe("invalid-signature");
  expect(errorOf(await verifyOwnSignature({ ...forged, body: "AAAA" }))).toBe("invalid-roster");
});
