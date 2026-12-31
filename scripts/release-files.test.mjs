import assert from "node:assert/strict";
import { test } from "node:test";
import { checksums, filesProblem, INSTALLERS, updateManifest } from "./release-files.mjs";
import { problemOf } from "./updater-signature.mjs";

// Made with `tauri signer sign --app-version 1.2.3` and a key that was thrown away.
const file = Buffer.from("an update");
const publicKey =
  "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDQ5Q0U5RDJGQUM3OTMxRDgKUldUWU1YbXNMNTNPU1hKOEtuUWI2S3NHYVJRQnNYNGFCbjBmTWw5SDhza1piOUYxNFFRNmdiRGEK";
const otherKey =
  "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEU2M0FFNTc3MTNCRTYxNzMKUldSelliNFRkK1U2NXRRTmU4MU9XNWNuMmptT21iUmNSYkpkUm5RUTkvTDEzbWRtZHF1RWRCT1EK";
const signature =
  "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVUWU1YbXNMNTNPU1R6WUVIbm40RTVFRTNIRmtabEhkOEkyODZVb0MyQUFrMmtFSjJkZGkxQjMxSW1CTGMxeWF0L2UvWnV3ODJzWWNSUE5keVV3QVl4OCtVVWpvWlpteHdJPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4NjgyNjU5CWZpbGU6dXBkYXRlLmJpbgl2ZXJzaW9uOjEuMi4zCmRGdWFYYjUzZ1dUcFg0WUEvTXdsT2Nnb2VPdlZlcVM1eXRoZHhBTEhQSHJXY0dGOCtEOTdoT0hKKzNSVEJJVWJxNG5jVG5NQ2NjWjh5TEFHcHBFckNBPT0K";
const withoutVersion =
  "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVUWU1YbXNMNTNPU1ltYTdEZDF3dTkvVEdjdXRDOW1TcmFGSkU4eTRrdDQzdENTYUJwQzVkRFhwS0tHaHRaYitUb1ZiSGR4UHhjZmJ2Y2ZqYWc5cS84a2U4ZHFDMFdKcHdJPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4NjgyNjU5CWZpbGU6dXBkYXRlLmJpbgpqaFA3WFVqU2d0ZmZtRmVPWkpvNER1dWF3L2w5VDFMSGhNbVJyQU5XYnBZdXZnRGFWNkdQR0QxazhsTU1JNkZYa2JicHJTeEJEK1BXZ2dVb0dlSm5EZz09Cg==";
const signed = { file, signature, publicKey, version: "1.2.3" };

test("accepts what the Tauri CLI has signed", () => {
  assert.equal(problemOf(signed), null);
});

test("refuses what installed apps refuse", () => {
  const changed = Buffer.from(signature, "base64")
    .toString()
    .replace("version:1.2.3", "version:1.2.4");
  const cases = [
    [{ file: Buffer.from("another") }, /not of this file/],
    [{ publicKey: otherKey }, /another key/],
    [{ version: "1.2.4" }, /for version 1\.2\.3/],
    [{ signature: withoutVersion }, /\(none\)/],
    [{ signature: Buffer.from(changed).toString("base64"), version: "1.2.4" }, /comment/],
    [{ signature: "" }, /damaged/],
    [{ publicKey: "" }, /damaged/],
  ];
  for (const [change, reason] of cases) assert.match(problemOf({ ...signed, ...change }), reason);
});

test("wants exactly the files of a release", () => {
  assert.equal(filesProblem(INSTALLERS), null);
  assert.match(filesProblem(INSTALLERS.slice(1)), /missing: Sharely-android\.apk/);
  assert.match(filesProblem([...INSTALLERS, "debug.log"]), /not expected: debug\.log/);
});

test("points installed apps to the files of this version, not of the latest", () => {
  const signatures = { "Sharely-windows.exe": "w", "Sharely-macos.app.tar.gz": "m" };
  const manifest = updateManifest({ version: "1.2.3", date: "2026-12-31T00:00:00Z", signatures });
  assert.deepEqual(manifest.platforms["windows-x86_64"], {
    signature: "w",
    url: "https://github.com/GWANGUIAN/sharely/releases/download/v1.2.3/Sharely-windows.exe",
  });
  assert.equal(manifest.platforms["darwin-aarch64"].signature, "m");
});

test("writes hashes the way sha256sum reads them", () => {
  assert.equal(
    checksums([{ name: "a", data: "" }]),
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  a\n",
  );
});
