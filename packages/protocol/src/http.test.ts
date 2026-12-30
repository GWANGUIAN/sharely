import { expect, test } from "vitest";
import { toBase64Url } from "./bytes.ts";
import {
  createBlobRequest,
  findPairingRequest,
  parseBody,
  pushAddressSchema,
  pushMessageSchema,
} from "./http.ts";

const invalid = { ok: false, error: { code: "INVALID_MESSAGE", retryable: false } };

test("reads a body and drops unknown fields", () => {
  expect(parseBody(findPairingRequest, '{"code":"012345","extra":1}')).toEqual({
    ok: true,
    value: { code: "012345" },
  });
});

test.each(["", "null", "{}", '{"code":123456}', '{"code":"12345"}', '{"code":"1234567"}'])(
  "refuses %j",
  (text) => {
    expect(parseBody(findPairingRequest, text)).toEqual(invalid);
  },
);

test.each([-1, 1.5, "1"])("refuses a file of size %j", (size) => {
  const blobId = "0198c0de-0000-7000-8000-000000000001";
  expect(parseBody(createBlobRequest, JSON.stringify({ blobId, size }))).toEqual(invalid);
});

const subscription = {
  kind: "web-push",
  endpoint: "https://web.push.apple.com/abc",
  p256dh: toBase64Url(new Uint8Array(65)),
  auth: toBase64Url(new Uint8Array(16)),
};

test("reads both kinds of push address", () => {
  for (const address of [{ kind: "fcm", installationId: "c".repeat(22) }, subscription]) {
    expect(parseBody(pushAddressSchema, JSON.stringify(address))).toEqual({
      ok: true,
      value: address,
    });
  }
});

test.each([
  { kind: "fcm" },
  { kind: "fcm", installationId: "with space and more" },
  { kind: "apns", installationId: "c".repeat(22) },
  { ...subscription, auth: "short" },
  { ...subscription, p256dh: undefined },
])("refuses the push address %j", (address) => {
  expect(parseBody(pushAddressSchema, JSON.stringify(address))).toEqual(invalid);
});

test("a push message has nothing but an item ID", () => {
  const message = { v: "1", itemId: "0198c0de-0000-7000-8000-000000000001" };
  const text = JSON.stringify({ ...message, title: "dropped" });
  expect(parseBody(pushMessageSchema, text)).toEqual({ ok: true, value: message });
});
