import { CHUNK_BYTES, INLINE_CIPHERTEXT_BYTES, type ItemHeader } from "@sharely/core";
import { fromBase64Url, type ItemContent, toBase64Url } from "@sharely/protocol";
import { expect, test } from "vitest";
import { createFile, openChunk, sealChunk } from "./file.ts";
import { openItem, sealItem } from "./item.ts";
import { randomBytes } from "./primitives.ts";
import { createSpaceKey, nextSpaceKey } from "./space-key.ts";
import { errorOf, errorsOfEveryBit, unwrap, uuid } from "./test-kit.ts";

const key = createSpaceKey(uuid(1));
const header = {
  itemId: uuid(2),
  senderId: uuid(3),
  targets: "all" as const,
  createdAt: 1_000,
  expiresAt: 2_000,
  blobId: null,
};
const content: ItemContent = { kind: "text", text: "hello" };
const now = 1_500;

const randomText = (length: number) =>
  Array.from(randomBytes(length), (byte) => String.fromCodePoint(0xac00 + byte)).join("");

test("opens random text of any length", async () => {
  const texts = Array.from({ length: 200 }, (_, length) => randomText(length));
  const opened = await Promise.all(
    texts.map(async (text) => {
      const item = unwrap(await sealItem(key, header, { kind: "text", text }));
      return unwrap(await openItem(key, item, now));
    }),
  );
  expect(opened).toEqual(texts.map((text) => ({ kind: "text", text })));
});

test("never gives the same ciphertext twice", async () => {
  const [a, b] = [
    unwrap(await sealItem(key, header, content)),
    unwrap(await sealItem(key, header, content)),
  ];
  expect(a.ciphertext.slice(0, 16)).not.toBe(b.ciphertext.slice(0, 16));
  expect(a.ciphertext.slice(16)).not.toBe(b.ciphertext.slice(16));
});

test("fails after a change of any bit", async () => {
  const item = unwrap(await sealItem(key, header, content));
  const bytes = fromBase64Url(item.ciphertext) ?? new Uint8Array();
  expect(bytes.length).toBeGreaterThan(28);
  const errors = await errorsOfEveryBit(bytes, (changed) =>
    openItem(key, { ...item, ciphertext: toBase64Url(changed) }, now),
  );
  expect(errors).toEqual(new Set(["decrypt-failed"]));
});

test("fails when shortened", async () => {
  const item = unwrap(await sealItem(key, header, content));
  const bytes = fromBase64Url(item.ciphertext) ?? new Uint8Array();
  const results = await Promise.all(
    Array.from(bytes, (_, length) =>
      openItem(key, { ...item, ciphertext: toBase64Url(bytes.slice(0, length)) }, now),
    ),
  );
  expect(new Set(results.map(errorOf))).toEqual(new Set(["decrypt-failed"]));
});

test.each<Partial<ItemHeader>>([
  { itemId: uuid(9) },
  { senderId: uuid(9) },
  { targets: [uuid(9)] },
  { createdAt: 1_001 },
  { expiresAt: 9_000 },
  { blobId: uuid(9) },
])("fails when the server changes the header to %j", async (change) => {
  const item = unwrap(await sealItem(key, header, content));
  const changed = { ...item, ...change } as typeof item;
  expect(errorOf(await openItem(key, changed, now))).toBe("decrypt-failed");
});

test("fails with another key, epoch or space", async () => {
  const item = unwrap(await sealItem(key, header, content));
  expect(errorOf(await openItem(createSpaceKey(uuid(1)), item, now))).toBe("decrypt-failed");
  expect(errorOf(await openItem({ ...key, spaceId: uuid(9) }, item, now))).toBe("decrypt-failed");
  expect(errorOf(await openItem(nextSpaceKey(key), item, now))).toBe("wrong-epoch");
  const relabelled = { ...item, epoch: 2 };
  expect(errorOf(await openItem({ ...key, epoch: 2 }, relabelled, now))).toBe("decrypt-failed");
});

test("refuses an item that is sent again after it expired", async () => {
  const item = unwrap(await sealItem(key, header, content));
  expect(errorOf(await openItem(key, item, 1_999))).toBeNull();
  expect(errorOf(await openItem(key, item, 2_000))).toBe("expired");
});

test("keeps the ciphertext within 64 KiB", async () => {
  const overhead = 28 + '{"kind":"text","text":""}'.length;
  const text = "a".repeat(INLINE_CIPHERTEXT_BYTES - overhead);
  expect(errorOf(await sealItem(key, header, { kind: "text", text }))).toBeNull();
  const longer = { kind: "text" as const, text: `${text}a` };
  expect(errorOf(await sealItem(key, header, longer))).toBe("too-large");
});

const blobId = uuid(4);

test("opens the chunks of a file and nothing else", async () => {
  const data = new Uint8Array(2 * CHUNK_BYTES + 5).map((_, index) => index % 251);
  const file = createFile(data.length);
  expect(file.chunks).toBe(3);
  const chunk = (index: number) => data.slice(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES);
  const sealed = [];
  for (const index of [0, 1, 2]) {
    sealed.push(unwrap(await sealChunk(file, blobId, index, chunk(index))));
  }
  const [first, second, last] = sealed as [
    (typeof sealed)[0],
    (typeof sealed)[0],
    (typeof sealed)[0],
  ];
  for (const [index, bytes] of sealed.entries()) {
    const opened = unwrap(await openChunk(file, blobId, index, bytes));
    // Comparing 8 MiB with toEqual takes seconds.
    expect(opened.length).toBe(chunk(index).length);
    expect(opened.every((byte, at) => byte === data[index * CHUNK_BYTES + at])).toBe(true);
  }

  const cut = { ...file, size: 2 * CHUNK_BYTES, chunks: 2 };
  const failures = {
    swapped: await openChunk(file, blobId, 0, second),
    repeated: await openChunk(file, blobId, 1, first),
    "end cut off": await openChunk(cut, blobId, 1, second),
    "last chunk moved": await openChunk(cut, blobId, 1, last),
    "past the end": await openChunk(file, blobId, 3, last),
    "chunk shortened": await openChunk(file, blobId, 2, last.slice(0, -1)),
    "other file": await openChunk(file, uuid(9), 2, last),
    "other key": await openChunk(createFile(data.length), blobId, 2, last),
    "wrong size": await openChunk({ ...file, size: file.size - 1 }, blobId, 2, last),
    empty: await openChunk(file, blobId, 2, new Uint8Array()),
  };
  for (const [name, result] of Object.entries(failures)) {
    expect(errorOf(result), name).toBe("decrypt-failed");
  }
}, 30_000);

test("fails after a change of any bit of a chunk", async () => {
  const file = createFile(3);
  const sealed = unwrap(await sealChunk(file, blobId, 0, Uint8Array.of(1, 2, 3)));
  const errors = await errorsOfEveryBit(sealed, (changed) => openChunk(file, blobId, 0, changed));
  expect(errors).toEqual(new Set(["decrypt-failed"]));
});

test("seals an empty file and refuses one that changed size", async () => {
  const file = createFile(0);
  const sealed = unwrap(await sealChunk(file, blobId, 0, new Uint8Array()));
  expect(unwrap(await openChunk(file, blobId, 0, sealed))).toEqual(new Uint8Array());
  expect(errorOf(await sealChunk(file, blobId, 0, Uint8Array.of(1)))).toBe("wrong-size");
  expect(errorOf(await sealChunk(file, blobId, 1, new Uint8Array()))).toBe("wrong-size");
});
