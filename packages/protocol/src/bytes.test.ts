import { expect, test } from "vitest";
import { fromBase64Url, fromUtf8, toBase64Url, toUtf8 } from "./bytes.ts";
import { canonicalBytes, itemBytes } from "./canonical.ts";

test.each([
  ["", ""],
  ["f", "Zg"],
  ["fo", "Zm8"],
  ["foo", "Zm9v"],
  ["foob", "Zm9vYg"],
  ["??>>~~", "Pz8-Pn5-"],
])("writes %j as base64url", (text, encoded) => {
  expect(toBase64Url(toUtf8(text))).toBe(encoded);
  expect(fromBase64Url(encoded)).toEqual(toUtf8(text));
});

test("reads back every byte at every length", () => {
  for (let length = 0; length < 300; length++) {
    const bytes = Uint8Array.from({ length }, (_, index) => (index * 7 + length) & 0xff);
    expect(fromBase64Url(toBase64Url(bytes))).toEqual(bytes);
  }
});

test.each(["Zh", "Zg==", "Z", "Zm9 v", "Zm+v", "Zm9w\n"])("refuses %j", (text) => {
  expect(fromBase64Url(text)).toBeNull();
});

test("refuses bytes that are not UTF-8 and keeps a leading mark", () => {
  expect(fromUtf8(Uint8Array.of(0xff))).toBeNull();
  expect(fromUtf8(toUtf8("\ufeffa"))).toBe("\ufeffa");
});

test("gives different bytes to different lists", () => {
  const lists = [["ab", "c"], ["a", "bc"], [["ab"], "c"], [["ab", "c"]], ["abc"], ["ab", 0, "c"]];
  const encoded = lists.map((fields) => toBase64Url(canonicalBytes("test", ...fields)));
  expect(new Set(encoded).size).toBe(lists.length);
  expect(canonicalBytes("a", "b")).not.toEqual(canonicalBytes("b", "b"));
});

test("covers every field of the item header", () => {
  const header = {
    itemId: "i",
    senderId: "s",
    targets: ["x", "y"],
    epoch: 1,
    createdAt: 2,
    expiresAt: 3,
    blobId: null,
  };
  const variants = [
    header,
    { ...header, itemId: "j" },
    { ...header, senderId: "t" },
    { ...header, targets: "all" as const },
    { ...header, targets: ["all"] },
    { ...header, targets: ["y", "x"] },
    { ...header, epoch: 2 },
    { ...header, createdAt: 3 },
    { ...header, expiresAt: 4 },
    { ...header, blobId: "" },
  ];
  const encoded = variants.map((variant) => toBase64Url(itemBytes("space", variant)));
  expect(new Set([...encoded, toBase64Url(itemBytes("other", header))]).size).toBe(
    variants.length + 1,
  );
});

test("refuses numbers that other languages would write differently", () => {
  for (const number of [-1, 0.5, Number.NaN, 2 ** 53]) {
    expect(() => canonicalBytes("test", number)).toThrow(RangeError);
  }
});
