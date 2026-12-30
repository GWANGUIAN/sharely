import { expect, test } from "vitest";
import { isExpired, isTarget } from "./item.ts";
import { CHUNK_BYTES, checkUpload, chunkCount, DEFAULT_LIMITS, expiryOf } from "./limits.ts";
import { decideShare } from "./share-policy.ts";
import { formatCode, parseCode, RECOVERY_CODE, REGISTRATION_KEY } from "./start-code.ts";

const copy = { text: "hello", trigger: "automatic", isProtected: false } as const;

test("does not send back what Sharely wrote to the clipboard", () => {
  expect(decideShare(copy, "hello")).toBe("skip-repeat");
  expect(decideShare(copy, "something else")).toBe("share");
  expect(decideShare(copy, null)).toBe("share");
  expect(decideShare({ ...copy, trigger: "manual" }, "hello")).toBe("share");
});

test("sends protected content only when the person insists", () => {
  const secret = { ...copy, isProtected: true };
  expect(decideShare(secret, null)).toBe("skip-protected");
  expect(decideShare({ ...secret, allowProtected: true }, null)).toBe("skip-protected");
  expect(decideShare({ ...secret, trigger: "manual" }, null)).toBe("skip-protected");
  expect(decideShare({ ...secret, trigger: "manual", allowProtected: true }, null)).toBe("share");
});

test("never sends nothing", () => {
  expect(decideShare({ ...copy, trigger: "manual", text: "" }, null)).toBe("skip-empty");
});

test("targets every device but the sender, or the listed ones", () => {
  expect(isTarget({ senderId: "a", targets: "all" }, "b")).toBe(true);
  expect(isTarget({ senderId: "a", targets: "all" }, "a")).toBe(false);
  expect(isTarget({ senderId: "a", targets: ["b"] }, "c")).toBe(false);
});

test("keeps text for seven days and files for one", () => {
  const day = 24 * 60 * 60 * 1000;
  const expiresAt = expiryOf({ createdAt: 0, blobId: null });
  expect(expiresAt).toBe(7 * day);
  expect(expiryOf({ createdAt: 0, blobId: "file" })).toBe(day);
  expect(isExpired({ expiresAt }, expiresAt - 1)).toBe(false);
  expect(isExpired({ expiresAt }, expiresAt)).toBe(true);
});

test("counts chunks", () => {
  expect([0, 1, CHUNK_BYTES, CHUNK_BYTES + 1].map(chunkCount)).toEqual([1, 1, 1, 2]);
});

test("says which quota is exceeded", () => {
  const { fileBytes, spaceBytes, totalBytes } = DEFAULT_LIMITS;
  const none = { space: 0, total: 0 };
  expect(checkUpload(fileBytes, none).ok).toBe(true);
  expect(checkUpload(fileBytes + 1, none)).toEqual({ ok: false, error: "file-too-large" });
  expect(checkUpload(1, { space: spaceBytes, total: 0 })).toEqual({
    ok: false,
    error: "space-full",
  });
  expect(checkUpload(1, { space: 0, total: totalBytes })).toEqual({
    ok: false,
    error: "server-full",
  });
});

test("reads back a formatted code and nothing else", () => {
  const body = "ABCDEFGHJKMNPQRSTUVWXYZ23456";
  const code = formatCode(RECOVERY_CODE, body);
  expect(code).toBe("SRCV-ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2-3456");
  expect(parseCode(RECOVERY_CODE, ` ${code.toLowerCase()} `)).toBe(body);
  expect(parseCode(RECOVERY_CODE, code.slice(0, -1))).toBeNull();
  expect(parseCode(RECOVERY_CODE, code.replace("A", "0"))).toBeNull();
  expect(parseCode(REGISTRATION_KEY, code)).toBeNull();
});
