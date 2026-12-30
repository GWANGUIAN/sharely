import { CHUNK_BYTES, DEFAULT_LIMITS, INLINE_CIPHERTEXT_BYTES } from "@sharely/core";
import { type Bytes, fromBase64Url, toBase64Url, toUtf8 } from "@sharely/protocol";
import { expect, test } from "vitest";
import { openChunk } from "./file.ts";
import { createInbox, openInboxItem } from "./inbox.ts";
import { openItem } from "./item.ts";
import { changeRoster, createRoster } from "./roster.ts";
import * as sealEntry from "./seal.ts";
import { type InboxTarget, sealForInbox } from "./seal.ts";
import { createSpaceKey, nextSpaceKey } from "./space-key.ts";
import { createDevice, errorOf, errorsOfEveryBit, unwrap, uuid } from "./test-kit.ts";

const key = createSpaceKey(uuid(1));
const inbox = await createInbox(key);
const target: InboxTarget = {
  spaceId: key.spaceId,
  inboxKey: inbox.publicKey,
  itemId: uuid(2),
  blobId: uuid(3),
  createdAt: 1_000,
};
const now = 1_500;
const received = (mime: string, bytes: Bytes) => ({ mime, name: "shared", bytes });
const hello = received("text/plain; charset=utf-8", toUtf8("안녕 👋"));

test("opens text that the relay sealed", async () => {
  const { item, chunk } = unwrap(await sealForInbox(target, hello));
  expect(chunk).toBeNull();
  expect(item).toMatchObject({ blobId: null, expiresAt: 1_000 + DEFAULT_LIMITS.textMs });
  const opened = unwrap(await openInboxItem(key, inbox, item, now));
  expect(opened).toEqual({ kind: "text", text: "안녕 👋" });
});

test.each([
  ["image/png", "image"],
  ["application/pdf", "file"],
  ["", "file"],
])("puts %j in a file", async (mime, kind) => {
  const bytes = Uint8Array.of(0, 255, 1);
  const { item, chunk } = unwrap(await sealForInbox(target, received(mime, bytes)));
  expect(item).toMatchObject({ blobId: target.blobId, expiresAt: 1_000 + DEFAULT_LIMITS.fileMs });
  const content = unwrap(await openInboxItem(key, inbox, item, now));
  expect(content).toMatchObject({ kind, name: "shared", mime });
  if (!("file" in content) || !chunk) throw new Error("expected a file");
  expect(unwrap(await openChunk(content.file, target.blobId, 0, chunk))).toEqual(bytes);
});

test("moves text into a file when it does not fit, and keeps a preview", async () => {
  const largest = INLINE_CIPHERTEXT_BYTES - 81 - '{"kind":"text","text":""}'.length;
  const fits = received("text/plain", toUtf8("a".repeat(largest)));
  expect(unwrap(await sealForInbox(target, fits)).item.blobId).toBeNull();

  const text = `${"👋".repeat(300)}${"a".repeat(largest)}`;
  const { item, chunk } = unwrap(await sealForInbox(target, received("text/plain", toUtf8(text))));
  const content = unwrap(await openInboxItem(key, inbox, item, now));
  expect(content).toMatchObject({ kind: "text", preview: "👋".repeat(200) });
  if (!("file" in content) || !chunk) throw new Error("expected a file");
  expect(unwrap(await openChunk(content.file, target.blobId, 0, chunk))).toEqual(toUtf8(text));
});

test("keeps bytes that only claim to be text as a file", async () => {
  const { item } = unwrap(
    await sealForInbox(target, received("text/plain", Uint8Array.of(0xff, 0xfe))),
  );
  expect(unwrap(await openInboxItem(key, inbox, item, now))).toMatchObject({ kind: "file" });
});

test("refuses empty and oversized content and a broken key", async () => {
  const send = (bytes: Bytes) => sealForInbox(target, received("image/png", bytes));
  expect(errorOf(await send(new Uint8Array()))).toBe("empty");
  expect(errorOf(await send(new Uint8Array(CHUNK_BYTES + 1)))).toBe("too-large");
  expect(errorOf(await sealForInbox({ ...target, inboxKey: "AAAA" }, hello))).toBe("invalid-key");
});

test("fails after a change of any bit", async () => {
  const { item } = unwrap(await sealForInbox(target, hello));
  const bytes = fromBase64Url(item.sealed) ?? new Uint8Array();
  const errors = await errorsOfEveryBit(bytes, (changed) =>
    openInboxItem(key, inbox, { ...item, sealed: toBase64Url(changed) }, now),
  );
  expect(errors).toEqual(new Set(["decrypt-failed"]));
});

test("fails when the header, the space or the keys differ", async () => {
  const { item } = unwrap(await sealForInbox(target, hello));
  for (const change of [
    { itemId: uuid(9) },
    { createdAt: 1_001 },
    { expiresAt: item.expiresAt + 1 },
    { blobId: uuid(9) },
  ]) {
    expect(errorOf(await openInboxItem(key, inbox, { ...item, ...change }, now))).toBe(
      "decrypt-failed",
    );
  }
  for (const wrong of [
    createSpaceKey(key.spaceId),
    { ...key, epoch: 2 },
    { ...key, spaceId: uuid(9) },
  ]) {
    expect(errorOf(await openInboxItem(wrong, inbox, item, now))).toBe("decrypt-failed");
  }
  expect(errorOf(await openInboxItem(key, inbox, item, item.expiresAt))).toBe("expired");
});

test("does not open what was sealed for a key that the server made", async () => {
  const evil = await createInbox(createSpaceKey(key.spaceId));
  const { item } = unwrap(await sealForInbox({ ...target, inboxKey: evil.publicKey }, hello));
  expect(errorOf(await openInboxItem(key, inbox, item, now))).toBe("wrong-inbox");
  // The server's private key under the genuine public key, or its whole pair.
  const mixed = { ...inbox, wrappedPrivateKey: evil.wrappedPrivateKey };
  const { item: genuine } = unwrap(await sealForInbox(target, hello));
  expect(errorOf(await openInboxItem(key, mixed, genuine, now))).toBe("decrypt-failed");
  expect(errorOf(await openInboxItem(key, evil, item, now))).toBe("decrypt-failed");
});

test("cannot pass for an item of a device", async () => {
  const { item } = unwrap(await sealForInbox(target, hello));
  const disguised = {
    itemId: item.itemId,
    senderId: uuid(8),
    targets: "all" as const,
    epoch: 1,
    createdAt: item.createdAt,
    expiresAt: item.expiresAt,
    blobId: null,
    ciphertext: item.sealed,
  };
  expect(errorOf(await openItem(key, disguised, now))).toBe("decrypt-failed");
});

test("shuts a removed device out of new shortcut content", async () => {
  const [a, b] = [await createDevice(1), await createDevice(2)];
  const signer = { id: a.device.deviceId, keys: a.keys };
  const first = await createRoster(key, a.device, a.keys);
  const both = { devices: [a.device, b.device], inbox };
  const two = unwrap(await changeRoster(first, both, key, signer));

  const newKey = nextSpaceKey(key);
  const alone = { devices: [a.device] };
  expect(errorOf(await changeRoster(two, alone, newKey, signer))).toBe("inbox-not-rotated");
  const newInbox = await createInbox(newKey);
  const after = unwrap(await changeRoster(two, { ...alone, inbox: newInbox }, newKey, signer));
  if (!after.roster.inbox) throw new Error("no inbox");
  const { publicKey } = after.roster.inbox;
  const { item } = unwrap(await sealForInbox({ ...target, inboxKey: publicKey }, hello));
  expect(errorOf(await openInboxItem(newKey, newInbox, item, now))).toBeNull();
  // The removed device knows only the old space key, and can read the new roster at most.
  expect(errorOf(await openInboxItem(key, newInbox, item, now))).toBe("decrypt-failed");
});

test("the entry point of the relay offers nothing but sealing", () => {
  expect(Object.keys(sealEntry)).toEqual(["sealForInbox"]);
});
