// Downloads a published release like an installed app and like a person, and checks all of it.
// Usage: node scripts/check-release.mjs <version> [--wait]. Needs gh, and changes nothing.
// GitHub may lead to the previous release for some minutes, so right after publishing it needs --wait.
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

const WAIT_MS = 15 * 60_000;
const PAUSE_MS = 20_000;

const version = process.argv[2];
const deadline = process.argv[3] === "--wait" ? Date.now() + WAIT_MS : 0;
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

/** Runs a group of checks, and again until all of them pass or the time is up. */
async function check(group) {
  for (;;) {
    const results = [];
    try {
      await group((ok, what) => results.push({ ok, what }));
    } catch (error) {
      results.push({ ok: false, what: error.message });
    }
    const failed = results.filter(({ ok }) => !ok);
    if (failed.length > 0 && Date.now() < deadline) {
      console.log(`wait ${failed.map(({ what }) => what).join(", ")}`);
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
      continue;
    }
    for (const { ok, what } of results) console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
    failures.push(...failed);
    return;
  }
}

async function download(url) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
  return Buffer.from(await answer.arrayBuffer());
}

const base = `https://github.com/${REPOSITORY}/releases/download/v${version}`;
const files = new Map();

async function checkFiles(expect) {
  const sums = (await download(`${base}/SHA256SUMS`)).toString();
  const hashes = new Map(
    sums
      .trim()
      .split("\n")
      .map((line) => line.split("  ").reverse()),
  );
  const folder = mkdtempSync(join(tmpdir(), "sharely-release-"));
  try {
    for (const name of [...INSTALLERS, "latest.json"]) {
      const data = await download(`${base}/${name}`);
      files.set(name, data);
      expect(hashes.get(name) === hashOf(data), `${name} has the hash in SHA256SUMS`);
      const path = join(folder, name);
      writeFileSync(path, data);
      let proven = true;
      try {
        execFileSync("gh", ["attestation", "verify", path, "--repo", REPOSITORY], {
          stdio: "pipe",
        });
      } catch {
        proven = false;
      }
      expect(proven, `${name} was built by the workflow of this repository`);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

async function checkUpdates(expect) {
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
}

await check(checkFiles);
if (failures.length === 0) {
  await check(checkUpdates);
  for (const [system, name] of Object.entries(DOWNLOADS)) {
    await check(async (expect) => {
      const data = await download(`https://app.sharely.stream/download/${system}`);
      expect(hashOf(data) === hashOf(files.get(name)), `/download/${system} leads to ${name}`);
    });
  }
}
if (failures.length > 0) process.exitCode = 1;
else console.log(`Everything about ${version} is right.`);
