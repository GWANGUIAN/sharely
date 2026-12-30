import {
  authBytes,
  type Bytes,
  canonicalBytes,
  chunkBytes,
  decodeContent,
  encodeContent,
  fromBase64Url,
  fromUtf8,
  inboxItemBytes,
  inboxItemSchema,
  itemBytes,
  itemSchema,
  rosterBytes,
  toBase64Url,
  toUtf8,
} from "@sharely/protocol";
import { expect, test } from "vitest";
import vectors from "../vectors/v1.json" with { type: "json" };
import { type ExportedDeviceKeys, importDeviceKeys, verifySignature } from "./device-keys.ts";
import { openChunk, sealChunk } from "./file.ts";
import { createInbox, openInboxItem } from "./inbox.ts";
import { itemKey, openItem, sealItem } from "./item.ts";
import { GuestPairing } from "./pairing/guest.ts";
import { encodePairingLink, parsePairingLink } from "./pairing/link.ts";
import { picturesOf } from "./pairing/pictures.ts";
import { codeTranscript, commitmentTo, qrKeys } from "./pairing/transcript.ts";
import { hmac, sha256 } from "./primitives.ts";
import { openRecovery, recoverySecrets } from "./recovery.ts";
import { verifyOwnSignature, verifyRosterChange } from "./roster.ts";
import { sealForInbox } from "./seal.ts";
import { keyCheckOf, openSpaceKey, sealSpaceKey } from "./space-key.ts";
import { errorOf, unwrap } from "./test-kit.ts";

// Kotlin repeats these checks on the same file (S14).

const bytes = (text: string): Bytes => {
  const value = fromBase64Url(text);
  if (value === null) throw new Error("not base64url");
  return value;
};
const keysOf = async (party: { keys: ExportedDeviceKeys }) =>
  unwrap(await importDeviceKeys(party.keys, { extractable: true }));

const { host, guest, ephemeral } = vectors.parties;
const guestDevice = { ...guest.device, kind: "android" as const };
const hostDevice = { ...host.device, kind: "windows" as const };
const spaceKey = { ...vectors.spaceKey, secret: bytes(vectors.spaceKey.secret) };
const [firstRoster, secondRoster] = vectors.rosters as [
  (typeof vectors.rosters)[0],
  (typeof vectors.rosters)[1],
];

test("canonical bytes", () => {
  expect(toBase64Url(canonicalBytes("example", "é", 258, ["a", ["b"]], []))).toBe(
    vectors.canonicalBytes.bytes,
  );
});

test("space key", async () => {
  expect(await keyCheckOf(spaceKey)).toBe(vectors.spaceKey.keyCheck);
  const { envelope } = vectors.keyEnvelope;
  const { deviceId, agreeKey } = guest.device;
  const pair = (await keysOf(ephemeral)).agree;
  expect(unwrap(await sealSpaceKey(spaceKey, deviceId, agreeKey, pair))).toEqual(envelope);
  const { agree } = await keysOf(guest);
  const opened = await openSpaceKey(spaceKey.spaceId, envelope, agree, spaceKey.keyCheck);
  expect(unwrap(opened).secret).toEqual(spaceKey.secret);
});

test.each(vectors.items)("item: $name", async (vector) => {
  const item = itemSchema.parse(vector.item);
  expect(toBase64Url(await itemKey(spaceKey, item.itemId))).toBe(vector.itemKey);
  expect(toBase64Url(itemBytes(spaceKey.spaceId, item))).toBe(vector.additionalData);
  const content = unwrap(decodeContent(toUtf8(vector.plaintext)));
  expect(unwrap(await openItem(spaceKey, item, item.createdAt))).toEqual(content);
  if (content.kind === "unknown") return;
  expect(encodeContent(content)).toEqual(toUtf8(vector.plaintext));
  const sealed = await sealItem(spaceKey, item, content, () => bytes(vector.nonce));
  expect(unwrap(sealed)).toEqual(item);
});

test.each(vectors.invalidItems)("invalid item: $name", async (vector) => {
  const item = itemSchema.parse(vector.item);
  expect(errorOf(await openItem(spaceKey, item, item.createdAt))).toBe("decrypt-failed");
});

test("file", async () => {
  const { reference, blobId, index, plaintext, nonce, ciphertext, additionalData } = vectors.file;
  const sealed = await sealChunk(reference, blobId, index, toUtf8(plaintext), () => bytes(nonce));
  expect(toBase64Url(unwrap(sealed))).toBe(ciphertext);
  const opened = await openChunk(reference, blobId, index, bytes(ciphertext));
  expect(unwrap(opened)).toEqual(toUtf8(plaintext));
  for (const bound of additionalData) {
    expect(toBase64Url(chunkBytes(blobId, bound.index, bound.isLast))).toBe(bound.bytes);
  }
});

test("rosters", async () => {
  for (const { signed, signedBytes, hash } of vectors.rosters) {
    expect(toBase64Url(rosterBytes(bytes(signed.body)))).toBe(signedBytes);
    expect(toBase64Url(await sha256(bytes(signedBytes)))).toBe(hash);
  }
  const trusted = unwrap(await verifyOwnSignature(firstRoster.signed));
  const next = unwrap(await verifyRosterChange(trusted, secondRoster.signed));
  expect(next.roster).toEqual(secondRoster.roster);
});

test("inbox", async () => {
  const { inbox } = secondRoster.roster;
  if (!inbox) throw new Error("no inbox");
  const { wrapNonce } = vectors.inbox;
  const pair = (await keysOf(vectors.parties.inbox)).agree;
  // Engines may write the same private key differently, so only opening is compared across them.
  const wrapped = await createInbox(spaceKey, () => bytes(wrapNonce), pair);
  expect(wrapped.publicKey).toBe(inbox.publicKey);
});

test.each(vectors.inbox.items)("inbox item: $name", async (vector) => {
  const { inbox, spaceId } = secondRoster.roster;
  if (!inbox) throw new Error("no inbox");
  const item = inboxItemSchema.parse(vector.item);
  expect(toBase64Url(inboxItemBytes(spaceId, item))).toBe(vector.info);

  const content = { ...vector.content, bytes: bytes(vector.content.bytes) };
  const { itemId, inboxKey, createdAt } = item;
  const blobId = vectors.inbox.items[1]?.item.blobId ?? "";
  const target = { spaceId, inboxKey, itemId, blobId, createdAt };
  const random = (length: number) =>
    bytes(length === 32 ? vectors.inbox.fileKey : vectors.inbox.chunkNonce);
  const pair = (await keysOf(ephemeral)).agree;
  const sealed = unwrap(await sealForInbox(target, content, random, pair));
  expect(sealed.item).toEqual(item);
  expect(sealed.chunk && toBase64Url(sealed.chunk)).toBe(vector.chunk);

  const opened = unwrap(await openInboxItem(spaceKey, inbox, item, createdAt));
  if (vector.chunk === null) {
    expect(opened).toEqual({ kind: "text", text: fromUtf8(content.bytes) });
  } else {
    if (!("file" in opened)) throw new Error("expected a file");
    const chunk = await openChunk(opened.file, blobId, 0, bytes(vector.chunk));
    expect(unwrap(chunk)).toEqual(content.bytes);
  }
});

test("authentication", async () => {
  const { signedBytes, signature, ...auth } = vectors.auth;
  expect(toBase64Url(authBytes(auth))).toBe(signedBytes);
  expect(await verifySignature(host.device.signKey, signature, bytes(signedBytes))).toBe(true);
});

const joinedWith = { key: { epoch: 1, secret: spaceKey.secret }, host: hostDevice };

test("pairing with a QR code", async () => {
  const { pairingId, qr } = vectors.pairing;
  const link = { pairingId, secret: bytes(qr.secret) };
  expect(encodePairingLink(link)).toBe(qr.link);
  expect(unwrap(parsePairingLink(qr.link))).toEqual(link);
  const keys = await qrKeys(pairingId, link.secret);
  expect(toBase64Url(keys.join)).toBe(qr.joinKey);
  expect(toBase64Url(keys.welcome.key)).toBe(qr.welcomePsk);
  expect(toBase64Url(keys.welcome.id)).toBe(qr.welcomePskId);
  expect(toBase64Url(await hmac(keys.join, bytes(qr.transcript)))).toBe(qr.mac);

  const options = { guest: guestDevice, keys: await keysOf(guest), now: () => 0 };
  const { pairing, message } = await GuestPairing.withLink(link, options);
  expect(message).toEqual({ type: "pair.join", guest: guestDevice, mac: qr.mac });
  unwrap(await pairing.receive({ type: "pair.welcome", sealed: qr.welcome }));
  expect(pairing.step).toMatchObject({ step: "joined", joined: joinedWith });
});

test("pairing with a code", async () => {
  const { pairingId, code } = vectors.pairing;
  const { commitment, guestNonce, hostNonce } = code;
  expect(await commitmentTo(pairingId, guestDevice, guestNonce)).toBe(commitment);
  const seen = {
    pairingId,
    commitment,
    host: hostDevice,
    hostNonce,
    guest: guestDevice,
    guestNonce,
  };
  const transcript = await codeTranscript(seen);
  expect(toBase64Url(transcript)).toBe(code.transcript);
  expect(await picturesOf(transcript)).toEqual(code.pictures);

  const options = {
    guest: guestDevice,
    keys: await keysOf(guest),
    now: () => 0,
    random: () => bytes(guestNonce),
  };
  const { pairing, message } = await GuestPairing.withCode(pairingId, options);
  expect(message).toEqual({ type: "pair.commit", commitment });
  unwrap(await pairing.receive({ type: "pair.host", host: hostDevice, nonce: hostNonce }));
  expect(pairing.step).toMatchObject({ pictures: code.pictures });
  unwrap(await pairing.receive({ type: "pair.welcome", sealed: code.welcome }));
  expect(unwrap(await pairing.confirm(true))).toMatchObject(joinedWith);
});

test("recovery", async () => {
  const { code, lookup, wrapKey, bundle } = vectors.recovery;
  const secrets = unwrap(await recoverySecrets(code));
  expect(secrets.lookup).toBe(lookup);
  expect(toBase64Url(secrets.wrapKey)).toBe(wrapKey);
  expect(unwrap(await openRecovery(code, bundle)).anchor.roster).toEqual(secondRoster.roster);
});
