// Fails when a workspace package depends on something docs/architecture/packages.md forbids.
// `turbo boundaries` covers the rest: undeclared imports and imports of files in other packages.
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { findViolations } from "./dependency-rules.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const files = globSync("{apps,packages,tools}/*/package.json", { cwd: root });
const manifests = files.map((file) =>
  JSON.parse(readFileSync(new URL(`../${file.replaceAll("\\", "/")}`, import.meta.url), "utf8")),
);
const violations = findViolations(manifests);

for (const violation of violations) console.error(violation);
if (violations.length > 0) process.exitCode = 1;
else console.log(`Dependency rules: ${manifests.length} packages OK`);
