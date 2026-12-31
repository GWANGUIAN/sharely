import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { nextVersion, withVersion } from "./release-version.mjs";

test("counts on from the highest version, whatever the order of the tags", () => {
  const tags = ["v1.9.0", "v1.10.2", "v0.9.0", "v1.2.0", ""];
  assert.equal(nextVersion(tags, "patch"), "1.10.3");
  assert.equal(nextVersion(tags, "minor"), "1.11.0");
  assert.equal(nextVersion(tags, "major"), "2.0.0");
});

test("ignores tags that are no version, and starts without any", () => {
  assert.equal(nextVersion(["v1.0.0", "v9.9.9-beta", "vnext", "v3"], "patch"), "1.0.1");
  assert.equal(nextVersion([], "minor"), "0.1.0");
});

test("refuses another word and what Android cannot count", () => {
  for (const bump of ["", "1.2.0", "toString"])
    assert.throws(() => nextVersion(["v1.0.0"], bump), /not patch, minor or major/);
  assert.throws(() => nextVersion(["v1.999.0"], "minor"), /too high/);
});

test("changes only the version of the package.json that all apps read", () => {
  const source = readFileSync(new URL("../package.json", import.meta.url), "utf8");
  const before = JSON.parse(source);
  assert.deepEqual(JSON.parse(withVersion(source, "12.3.4")), { ...before, version: "12.3.4" });
  for (const version of ["", "v1.2.3", "1.2", '1.2.3", "x": "'])
    assert.throws(() => withVersion(source, version), /is no version/);
  assert.throws(() => withVersion("{}", "1.2.3"), /has no version/);
});
