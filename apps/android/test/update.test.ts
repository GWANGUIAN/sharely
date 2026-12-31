import { err, ok } from "@sharely/core";
import { expect, test } from "vitest";
import { toBrightness } from "../src/adapters/scanner.ts";
import { findUpdate, isNewer } from "../src/update.ts";

const url = "https://github.com/GWANGUIAN/sharely/releases/download/v0.2.0/sharely.apk";
const answering =
  (body: unknown, status = 200) =>
  async () =>
    new Response(JSON.stringify(body), { status });
const release = (tag_name: string, name = "sharely-0.2.0.apk") => ({
  tag_name,
  assets: [
    { name: "sharely.msi", browser_download_url: `${url}.msi` },
    { name, browser_download_url: url },
  ],
});

test("versions compare as numbers, and previews are not offered", () => {
  expect(isNewer("v0.10.0", "0.9.9")).toBe(true);
  expect(isNewer("1.0.0", "0.9.9")).toBe(true);
  expect(isNewer("0.9.9", "1.0.0")).toBe(false);
  expect(isNewer("0.1.0", "0.1.0")).toBe(false);
  expect(isNewer("v0.2.0-beta.1", "0.1.0")).toBe(false);
});

test("a newer version comes with the file for Android", async () => {
  const found = await findUpdate("0.1.0", answering(release("v0.2.0")));
  expect(found).toEqual(ok({ version: "0.2.0", url }));
});

test("nothing is offered without a release, a file for Android, or a newer version", async () => {
  expect(await findUpdate("0.1.0", answering({}, 404))).toEqual(ok(null));
  expect(await findUpdate("0.1.0", answering(release("v0.2.0", "sharely.exe")))).toEqual(ok(null));
  expect(await findUpdate("0.2.0", answering(release("v0.2.0")))).toEqual(ok(null));
});

test("a failure is told apart from being up to date", async () => {
  const failed = err("unavailable");
  expect(await findUpdate("0.1.0", answering({ message: "limit" }, 403))).toEqual(failed);
  expect(await findUpdate("0.1.0", () => Promise.reject(new Error("offline")))).toEqual(failed);
});

test("the camera's colours become brightness", () => {
  const colours = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 0, 255, 0, 255]);
  expect([...toBrightness(colours)]).toEqual([255, 0, 149]);
});
