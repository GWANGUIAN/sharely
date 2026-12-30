import assert from "node:assert/strict";
import { test } from "node:test";
import { findViolations } from "./dependency-rules.mjs";

const workspace = (...names) =>
  Object.fromEntries(names.map((name) => [`@sharely/${name}`, "workspace:*"]));

test("allows the dependencies in the table and ignores external packages", () => {
  const manifest = {
    name: "@sharely/protocol",
    dependencies: { ...workspace("core"), zod: "catalog:" },
    devDependencies: workspace("config-typescript", "testing"),
  };
  assert.deepEqual(findViolations([manifest]), []);
});

test("reports a reversed dependency in every dependency group", () => {
  for (const group of [
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "optionalDependencies",
  ]) {
    const manifest = { name: "@sharely/core", [group]: workspace("features") };
    assert.deepEqual(findViolations([manifest]), [
      "@sharely/core must not depend on @sharely/features",
    ]);
  }
});

test("allows test helpers only as devDependencies", () => {
  const manifest = { name: "@sharely/client", dependencies: workspace("testing") };
  assert.equal(findViolations([manifest]).length, 1);
});

test("keeps client code out of the relay and apps apart from each other", () => {
  assert.equal(
    findViolations([{ name: "@sharely/relay", dependencies: workspace("client") }]).length,
    1,
  );
  assert.equal(
    findViolations([{ name: "@sharely/web", dependencies: workspace("desktop") }]).length,
    1,
  );
});

test("requires new packages to be added to the table", () => {
  assert.equal(findViolations([{ name: "@sharely/unknown" }]).length, 1);
});
