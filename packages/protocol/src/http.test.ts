import { expect, test } from "vitest";
import { createBlobRequest, findPairingRequest, parseBody } from "./http.ts";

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
