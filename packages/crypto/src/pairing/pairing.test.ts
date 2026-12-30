import type { Device } from "@sharely/core";
import type { PairingMessage } from "@sharely/protocol";
import { encodeMessage, parsePairingMessage } from "@sharely/protocol";
import { expect, test } from "vitest";
import { changeRoster, createRoster } from "../roster.ts";
import { createSpaceKey, type SpaceKey } from "../space-key.ts";
import { createDevice, errorOf, unwrap, uuid } from "../test-kit.ts";
import { GuestPairing } from "./guest.ts";
import { HostPairing } from "./host.ts";
import { parsePairingLink } from "./link.ts";
import type { Pictures } from "./pictures.ts";

type Party = Awaited<ReturnType<typeof createDevice>>;
const [host, guest, attacker] = (await Promise.all([1, 2, 3].map(createDevice))) as [
  Party,
  Party,
  Party,
];
const pairingId = uuid(50);
const spaceKey = createSpaceKey(uuid(100));

function clock() {
  let time = 0;
  return { now: () => time, set: (value: number) => (time = value) };
}

const hostPairing = (owner: Party = host, now = () => 0) =>
  new HostPairing({ pairingId, host: owner.device, now });
const guestOptions = (owner: Party = guest, now = () => 0) => ({
  guest: owner.device,
  keys: owner.keys,
  now,
});

/** The roster that lets `newcomer` in, signed by `owner`. */
async function rosterWith(newcomer: Device, owner: Party = host, key: SpaceKey = spaceKey) {
  const first = await createRoster(key, owner.device, owner.keys);
  const signer = { id: owner.device.deviceId, keys: owner.keys };
  const devices = [owner.device, newcomer];
  return unwrap(await changeRoster(first, { devices }, key, signer));
}

/** Over the wire and back, as the relay passes it on. */
function wire(message: PairingMessage | null): PairingMessage {
  if (message === null) throw new Error("expected a message");
  const parsed = unwrap(parsePairingMessage(encodeMessage(message)));
  if (parsed.type === "unknown") throw new Error("unknown message");
  return parsed;
}

function picturesShown(pairing: GuestPairing): Pictures {
  const { step } = pairing;
  if (step.step === "awaiting-welcome" && step.pictures) return step.pictures;
  throw new Error(`no pictures in step ${step.step}`);
}

async function startWithLink(shower = hostPairing(), owner = guest) {
  const link = unwrap(parsePairingLink(shower.link));
  return GuestPairing.withLink(link, guestOptions(owner));
}

/** Runs the code method up to the pictures. `relay` can replace each message. */
async function exchangeCode(relay = (message: PairingMessage) => message) {
  const shower = hostPairing();
  const { pairing, message } = await GuestPairing.withCode(pairingId, guestOptions());
  const answer = unwrap(await shower.receive(relay(wire(message))));
  const reveal = unwrap(await pairing.receive(relay(wire(answer))));
  return { shower, pairing, revealed: await shower.receive(relay(wire(reveal))) };
}

test("connects with a QR code", async () => {
  const shower = hostPairing();
  const { pairing, message } = await startWithLink(shower);
  expect(unwrap(await shower.receive(wire(message)))).toBeNull();
  expect(shower.step).toMatchObject({ step: "approved", guest: guest.device });
  const roster = await rosterWith(guest.device);
  unwrap(await pairing.receive(wire(unwrap(await shower.welcome(roster, spaceKey)))));
  expect(pairing.step).toMatchObject({
    step: "joined",
    joined: { key: spaceKey, host: host.device, roster },
  });
});

test("connects with a code after both people's answers", async () => {
  const { shower, pairing } = await exchangeCode();
  const shown = picturesShown(pairing);
  const { step } = shower;
  if (step.step !== "comparing") throw new Error("not comparing");
  expect(step.choices).toHaveLength(3);
  expect(step.choices).toContainEqual(shown);
  expect(new Set(step.choices.flat()).size).toBeGreaterThanOrEqual(7);

  expect(unwrap(await shower.choose(shown))).toEqual(guest.device);
  const roster = await rosterWith(guest.device);
  unwrap(await pairing.receive(wire(unwrap(await shower.welcome(roster, spaceKey)))));
  expect(pairing.step.step).toBe("confirming");
  expect(unwrap(await pairing.confirm(true)).key).toEqual(spaceKey);
});

test("QR: refuses a public key changed on the way", async () => {
  for (const change of [
    { agreeKey: attacker.device.agreeKey },
    { signKey: attacker.device.signKey },
    { name: "someone else" },
  ]) {
    const shower = hostPairing();
    const { message } = await startWithLink(shower);
    if (message.type !== "pair.join") throw new Error("not a join");
    const changed = { ...message, guest: { ...message.guest, ...change } };
    expect(errorOf(await shower.receive(changed))).toBe("not-authentic");
    expect(errorOf(await shower.welcome(await rosterWith(guest.device), spaceKey))).toBe(
      "not-authentic",
    );
  }
});

test("QR: refuses a welcome from anyone who did not see the code", async () => {
  const { pairing } = await startWithLink();
  // The attacker runs its own pairing and swaps in a guest that carries the real guest's keys.
  const fake = hostPairing(attacker);
  const own = await startWithLink(fake);
  unwrap(await fake.receive(own.message));
  const evil = createSpaceKey(uuid(666));
  const welcome = unwrap(await fake.welcome(await rosterWith(guest.device, attacker, evil), evil));
  expect(errorOf(await pairing.receive(wire(welcome)))).toBe("not-authentic");
});

test("QR: cannot be moved to the weaker method", async () => {
  const { pairing } = await startWithLink();
  const { device } = attacker;
  const nonce = "A".repeat(43);
  expect(errorOf(await pairing.receive({ type: "pair.host", host: device, nonce }))).toBe(
    "out-of-order",
  );
});

test("code: a relay that swaps both public keys gives different pictures", async () => {
  // One full attack: the relay plays a guest to the host and a host to the guest.
  const shower = hostPairing();
  const fakeGuest = await GuestPairing.withCode(pairingId, guestOptions(attacker));
  const answer = unwrap(await shower.receive(wire(fakeGuest.message)));
  unwrap(await shower.receive(wire(unwrap(await fakeGuest.pairing.receive(wire(answer))))));

  const fakeHost = hostPairing(attacker);
  const { pairing, message } = await GuestPairing.withCode(pairingId, guestOptions());
  const fakeAnswer = unwrap(await fakeHost.receive(wire(message)));
  unwrap(await fakeHost.receive(wire(unwrap(await pairing.receive(wire(fakeAnswer))))));

  const shown = picturesShown(pairing);
  const { step } = shower;
  if (step.step !== "comparing") throw new Error("not comparing");
  expect(step.answer).not.toEqual(shown);
  // Whatever the person does, the host lets nobody in.
  expect(errorOf(await shower.choose(shown))).toBe("pictures-differ");
  expect(errorOf(await shower.welcome(await rosterWith(guest.device), spaceKey))).toBe(
    "pictures-differ",
  );

  // The fake host needs no person, but the guest does not join until its own person confirms.
  const { step: fakeStep } = fakeHost;
  if (fakeStep.step !== "comparing") throw new Error("not comparing");
  unwrap(await fakeHost.choose(fakeStep.answer));
  const evil = createSpaceKey(uuid(666));
  const roster = await rosterWith(guest.device, attacker, evil);
  unwrap(await pairing.receive(wire(unwrap(await fakeHost.welcome(roster, evil)))));
  expect(pairing.step.step).toBe("confirming");
  expect(errorOf(await pairing.confirm(false))).toBe("pictures-differ");
  expect(pairing.step).toEqual({ step: "failed", reason: "pictures-differ" });
});

test("code: any value changed on the way is noticed", async () => {
  const swap = (type: PairingMessage["type"], change: object) => (message: PairingMessage) =>
    message.type === type ? ({ ...message, ...change } as PairingMessage) : message;
  const other = "A".repeat(43);

  for (const relay of [
    swap("pair.commit", { commitment: other }),
    swap("pair.reveal", { guest: attacker.device }),
    swap("pair.reveal", { nonce: other }),
  ]) {
    expect(errorOf((await exchangeCode(relay)).revealed)).toBe("not-authentic");
  }
  for (const relay of [
    swap("pair.host", { host: attacker.device }),
    swap("pair.host", { nonce: other }),
  ]) {
    const { shower, pairing } = await exchangeCode(relay);
    expect(errorOf(await shower.choose(picturesShown(pairing)))).toBe("pictures-differ");
  }
});

test("code: the welcome must come from the device in the pictures", async () => {
  const { shower, pairing } = await exchangeCode();
  unwrap(await shower.choose(picturesShown(pairing)));
  const evil = createSpaceKey(uuid(666));
  const signedByOther = await rosterWith(guest.device, attacker, evil);
  const welcome = unwrap(await shower.welcome(signedByOther, evil));
  expect(errorOf(await pairing.receive(wire(welcome)))).toBe("not-authentic");
});

test("the welcome must fit the guest and the space key", async () => {
  const cases = [
    { roster: await rosterWith(attacker.device), key: spaceKey },
    { roster: await rosterWith(guest.device), key: createSpaceKey(spaceKey.spaceId) },
  ];
  for (const { roster, key } of cases) {
    const shower = hostPairing();
    const { pairing, message } = await startWithLink(shower);
    unwrap(await shower.receive(wire(message)));
    const welcome = unwrap(await shower.welcome(roster, key));
    expect(errorOf(await pairing.receive(wire(welcome)))).toBe("not-authentic");
  }
});

test("refuses messages out of order, twice, or after a failure", async () => {
  const { message: commit } = await GuestPairing.withCode(pairingId, guestOptions());
  const reveal: PairingMessage = {
    type: "pair.reveal",
    guest: guest.device,
    nonce: "A".repeat(43),
  };
  const early = hostPairing();
  expect(errorOf(await early.receive(reveal))).toBe("out-of-order");
  expect(errorOf(await early.receive(commit))).toBe("out-of-order");

  const twice = hostPairing();
  unwrap(await twice.receive(commit));
  expect(errorOf(await twice.receive(commit))).toBe("out-of-order");
  expect(twice.step).toEqual({ step: "failed", reason: "out-of-order" });

  const wrongWay = hostPairing();
  expect(errorOf(await wrongWay.receive({ type: "pair.welcome", sealed: "" }))).toBe(
    "out-of-order",
  );
  const unapproved = hostPairing();
  expect(errorOf(await unapproved.welcome(await rosterWith(guest.device), spaceKey))).toBe(
    "out-of-order",
  );
});

test("refuses two messages at the same time", async () => {
  const shower = hostPairing();
  const { message } = await startWithLink(shower);
  const results = await Promise.all([shower.receive(message), shower.receive(message)]);
  expect(results.map(errorOf)).toEqual(["out-of-order", "out-of-order"]);
});

test("a link works once", async () => {
  const shower = hostPairing();
  unwrap(await shower.receive((await startWithLink(shower)).message));
  const late = await startWithLink(shower, attacker);
  expect(errorOf(await shower.receive(late.message))).toBe("out-of-order");
});

test("ends after two minutes on both sides", async () => {
  const time = clock();
  const shower = hostPairing(host, time.now);
  const link = unwrap(parsePairingLink(shower.link));
  const { message, pairing } = await GuestPairing.withLink(link, guestOptions(guest, time.now));
  time.set(2 * 60 * 1000);
  expect(errorOf(await shower.receive(message))).toBe("expired");
  expect(errorOf(await pairing.receive({ type: "pair.welcome", sealed: "" }))).toBe("expired");
});

test("stops when either side cancels, also while a message is being checked", async () => {
  const shower = hostPairing();
  const receiving = shower.receive((await startWithLink(shower)).message);
  shower.cancel();
  expect(errorOf(await receiving)).toBe("cancelled");
  expect(shower.step).toEqual({ step: "failed", reason: "cancelled" });

  const other = hostPairing();
  expect(errorOf(await other.receive({ type: "pair.abort" }))).toBe("aborted");
});

test("reads only its own links", () => {
  const { link } = hostPairing();
  expect(unwrap(parsePairingLink(link)).pairingId).toBe(pairingId);
  expect(errorOf(parsePairingLink("https://example.com/"))).toBe("not-a-pairing-link");
  expect(errorOf(parsePairingLink(link.slice(0, -4)))).toBe("not-a-pairing-link");
  expect(errorOf(parsePairingLink(link.replace("#A", "#B")))).toBe("unsupported-version");
});
