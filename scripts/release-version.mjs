// The version of a release comes from the tags, so nobody types one and no pull request is needed.
// Usage: node scripts/release-version.mjs next <patch|minor|major>   prints the version after the last tag
//        node scripts/release-version.mjs set <version>              all apps built here get it
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PACKAGE = new URL("../package.json", import.meta.url);
/** Android turns 1.2.3 into 1002003, so no part may reach 1000. */
const LIMIT = 1000;

const partsOf = (text) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text)?.slice(1).map(Number);

/** The highest and not the newest tag, because installed apps only take higher versions. */
export function nextVersion(tags, bump) {
  const versions = tags.map(partsOf).filter(Boolean);
  const [major, minor, patch] = versions.sort(
    (one, other) => other[0] - one[0] || other[1] - one[1] || other[2] - one[2],
  )[0] ?? [0, 0, 0];
  const next = {
    major: [major + 1, 0, 0],
    minor: [major, minor + 1, 0],
    patch: [major, minor, patch + 1],
  }[bump];
  if (!Array.isArray(next)) throw new Error(`"${bump}" is not patch, minor or major.`);
  if (next.some((part) => part >= LIMIT)) throw new Error(`${next.join(".")} is too high.`);
  return next.join(".");
}

/** Changes the version and nothing else in the text of a package.json. */
export function withVersion(source, version) {
  if (!partsOf(version) || version.startsWith("v")) throw new Error(`"${version}" is no version.`);
  const changed = source.replace(/^( {2}"version": )"[^"]*"/m, `$1"${version}"`);
  if (JSON.parse(changed).version !== version) throw new Error("package.json has no version.");
  return changed;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, value = ""] = process.argv.slice(2);
  try {
    if (command === "next") {
      const tags = execFileSync("git", ["tag", "--list", "v*"], { encoding: "utf8" });
      console.log(nextVersion(tags.split("\n"), value));
    } else if (command === "set") {
      writeFileSync(PACKAGE, withVersion(readFileSync(PACKAGE, "utf8"), value));
    } else {
      throw new Error("Usage: node scripts/release-version.mjs next <bump> | set <version>");
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
