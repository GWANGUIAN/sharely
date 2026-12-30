import { INLINE_CIPHERTEXT_BYTES } from "@sharely/core";
import { expect, test } from "vitest";
import { toBase64Url, toUtf8 } from "./bytes.ts";
import { decodeContent, encodeContent, type ItemContent } from "./content.ts";
import {
  encodeMessage,
  parseClientMessage,
  parsePairingEvent,
  parsePairingMessage,
  parsePairingOpen,
  parseServerMessage,
} from "./messages.ts";

const uuid = (end: number) => `0198c0de-0000-7000-8000-${String(end).padStart(12, "0")}`;
const bytes = (length: number) => toBase64Url(new Uint8Array(length));
const item = {
  itemId: uuid(1),
  senderId: uuid(2),
  targets: "all" as const,
  epoch: 1,
  createdAt: 1,
  expiresAt: 2,
  blobId: null,
  ciphertext: bytes(40),
};
const invalid = { ok: false, error: { code: "INVALID_MESSAGE", retryable: false } };

test("reads back what it writes and drops unknown fields", () => {
  const message = { type: "item.put" as const, item };
  expect(parseClientMessage(encodeMessage(message))).toEqual({ ok: true, value: message });
  const newer = JSON.stringify({ v: 1, ...message, extra: true, item: { ...item, extra: 1 } });
  expect(parseClientMessage(newer)).toEqual({ ok: true, value: message });
});

test("carries on after a type it does not know", () => {
  const unknown = { ok: true, value: { type: "unknown" } };
  expect(parseClientMessage('{"v":2,"type":"item.pin"}')).toEqual(unknown);
  expect(parseClientMessage('{"v":1,"type":"item.new"}')).toEqual(unknown);
  expect(parseClientMessage('{"v":1,"type":"toString"}')).toEqual(unknown);
});

test("asks an older peer to upgrade before reading the rest", () => {
  expect(parseClientMessage('{"v":1,"type":"auth"}', 2)).toEqual({
    ok: false,
    error: { code: "UPGRADE_REQUIRED", retryable: false },
  });
});

test.each([
  "",
  "null",
  "[]",
  '{"type":"device.leave"}',
  '{"v":"1","type":"device.leave"}',
  '{"v":1,"type":"item.put"}',
])("refuses %j", (text) => {
  expect(parseClientMessage(text)).toEqual(invalid);
});

test.each([
  { itemId: uuid(1).toUpperCase() },
  { targets: [] },
  { targets: "some" },
  { epoch: 0 },
  { createdAt: -1 },
  { expiresAt: 1.5 },
  { ciphertext: bytes(27) },
  { ciphertext: `${bytes(40)}=` },
  { ciphertext: bytes(INLINE_CIPHERTEXT_BYTES + 1) },
])("refuses an item with %j", (change) => {
  const put = { v: 1, type: "item.put", item: { ...item, ...change } };
  expect(parseClientMessage(JSON.stringify(put))).toEqual(invalid);
});

test("accepts a ciphertext of exactly 64 KiB", () => {
  const largest = { ...item, ciphertext: bytes(INLINE_CIPHERTEXT_BYTES) };
  expect(parseClientMessage(encodeMessage({ type: "item.put", item: largest })).ok).toBe(true);
});

test("keeps the number of an unknown event but refuses a broken known one", () => {
  const batch = (event: unknown) =>
    JSON.stringify({
      v: 1,
      type: "sync.batch",
      rosters: [],
      envelopes: [],
      events: [event],
      hasMore: false,
    });
  const result = parseServerMessage(batch({ type: "pinned", seq: 7 }));
  expect(result).toMatchObject({ ok: true, value: { events: [{ type: "unknown", seq: 7 }] } });
  expect(parseServerMessage(batch({ type: "item", seq: 7 }))).toEqual(invalid);
});

test("delivers items sealed by the relay but never accepts them from a device", () => {
  const { itemId, createdAt, expiresAt, blobId } = item;
  const sealed = { itemId, createdAt, expiresAt, blobId, inboxKey: bytes(65), sealed: bytes(90) };
  const delivered = { type: "item.new" as const, seq: 1, item: sealed };
  expect(parseServerMessage(encodeMessage(delivered))).toEqual({ ok: true, value: delivered });
  const put = JSON.stringify({ v: 1, type: "item.put", item: sealed });
  expect(parseClientMessage(put)).toEqual(invalid);
});

test("reads an unknown error code as UNKNOWN", () => {
  expect(parseServerMessage('{"v":1,"type":"error","code":"NEW","retryable":true}')).toEqual({
    ok: true,
    value: { type: "error", code: "UNKNOWN", retryable: true },
  });
});

const file = { key: bytes(32), size: 10, chunks: 1 };

test.each<ItemContent>([
  { kind: "text", text: "안녕 👋\u0000\ud800" },
  { kind: "text", file, preview: "안녕" },
  { kind: "link", url: "https://example.com/?q=1", source: { app: "Chrome" } },
  { kind: "image", name: "a.png", mime: "image/png", file },
  { kind: "file", name: "a.pdf", mime: "", file },
])("reads back content %j", (content) => {
  expect(decodeContent(encodeContent(content))).toEqual({ ok: true, value: content });
});

test("tells newer content from broken content", () => {
  const read = (value: unknown) => decodeContent(toUtf8(JSON.stringify(value)));
  expect(read({ kind: "drawing" })).toEqual({ ok: true, value: { kind: "unknown" } });
  const broken = { ok: false, error: "invalid-content" };
  expect(read({ kind: "text" })).toEqual(broken);
  expect(read({ kind: "link", url: "javascript:alert(1)" })).toEqual(broken);
  expect(read({ kind: "file", name: "a", mime: "", file: { ...file, chunks: 2 } })).toEqual(broken);
  expect(read("text")).toEqual(broken);
});

test("opens a pairing connection as host only with a ticket", () => {
  const host = { type: "pair.open", role: "host", ticket: bytes(32) } as const;
  const guest = { type: "pair.open", role: "guest" } as const;
  for (const message of [host, guest]) {
    expect(parsePairingOpen(encodeMessage(message))).toEqual({ ok: true, value: message });
  }
  expect(parsePairingOpen('{"v":1,"type":"pair.open","role":"host"}')).toEqual(invalid);
  expect(parsePairingOpen('{"v":1,"type":"pair.abort"}')).toMatchObject({
    value: { type: "unknown" },
  });
});

test("tells what the relay says from what the other device says", () => {
  const opened = encodeMessage({ type: "pair.opened" });
  expect(parsePairingEvent(opened)).toEqual({ ok: true, value: { type: "pair.opened" } });
  // A device cannot make the relay pass this on.
  expect(parsePairingMessage(opened)).toEqual({ ok: true, value: { type: "unknown" } });
  const error = { type: "error", code: "PAIRING_EXPIRED", retryable: false } as const;
  expect(parsePairingEvent(encodeMessage(error))).toEqual({ ok: true, value: error });
});
