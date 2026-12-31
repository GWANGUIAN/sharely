// Downloads a published release like an installed app and like a person, and checks all of it.
// Usage: node scripts/check-release.mjs <version>. Needs gh, and changes nothing.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { INSTALLERS, UPDATES } from "./release-files.mjs";
import { problemOf } from "./updater-signature.mjs";

const REPOSITORY = "GWANGUIAN/sharely";
const DOWNLOADS = {
  windows: "Sharely-windows.exe",
  macos: "Sharely-macos.dmg",
  android: "Sharely-android.apk",
};

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) {
  console.error("Usage: node scripts/check-release.mjs <version>");
  process.exit(1);
}

const config = JSON.parse(
  readFileSync(new URL("../apps/desktop/src-tauri/tauri.conf.json", import.meta.url), "utf8"),
);
const { pubkey, endpoints } = config.plugins.updater;
const hashOf = (data) => createHash("sha256").update(data).digest("hex");
const failures = [];
const expect = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

async function download(url) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
  return Buffer.from(await answer.arrayBuffer());
}

const folder = mkdtempSync(join(tmpdir(), "sharely-release-"));
try {
  const base = `https://github.com/${REPOSITORY}/releases/download/v${version}`;
  const sums = (await download(`${base}/SHA256SUMS`)).toString();
  const hashes = new Map(
    sums
      .trim()
      .split("\n")
      .map((line) => line.split("  ").reverse()),
  );
  const files = new Map();
  for (const name of [...INSTALLERS, "latest.json"]) {
    const data = await download(`${base}/${name}`);
    files.set(name, data);
    expect(hashes.get(name) === hashOf(data), `${name} has the hash in SHA256SUMS`);
    const path = join(folder, name);
    writeFileSync(path, data);
    let proven = true;
    try {
      execFileSync("gh", ["attestation", "verify", path, "--repo", REPOSITORY], { stdio: "pipe" });
    } catch {
      proven = false;
    }
    expect(proven, `${name} was built by the workflow of this repository`);
  }

  const latest = JSON.parse((await download(endpoints[0])).toString());
  expect(latest.version === version, `installed apps are offered ${version} (${latest.version})`);
  for (const [platform, name] of Object.entries(UPDATES)) {
    const update = latest.platforms[platform];
    const problem = problemOf({
      file: files.get(name),
      signature: update?.signature ?? "",
      publicKey: pubkey,
      version,
    });
    expect(problem === null, `${platform} accepts the update${problem ? `: ${problem}` : ""}`);
    expect(update?.url === `${base}/${name}`, `${platform} downloads it from this release`);
  }
  for (const [system, name] of Object.entries(DOWNLOADS)) {
    const data = await download(`https://app.sharely.stream/download/${system}`);
    expect(hashOf(data) === hashOf(files.get(name)), `/download/${system} leads to ${name}`);
  }
} finally {
  rmSync(folder, { recursive: true, force: true });
}
if (failures.length > 0) process.exit(1);
console.log(`Everything about ${version} is right.`);
