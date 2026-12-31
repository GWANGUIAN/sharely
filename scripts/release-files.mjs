// The last step before the release: signs the updates and writes what installed apps and people check.
// Usage: node scripts/release-files.mjs <folder> <version>. The key comes from the environment.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { problemOf } from "./updater-signature.mjs";

const REPOSITORY = "https://github.com/GWANGUIAN/sharely";

/** Fixed names, because app.sharely.stream/download/* leads to them in the latest release. */
export const INSTALLERS = [
  "Sharely-android.apk",
  "Sharely-macos.app.tar.gz",
  "Sharely-macos.dmg",
  "Sharely-windows.exe",
];

/** What the updater of each system downloads. */
export const UPDATES = {
  "darwin-aarch64": "Sharely-macos.app.tar.gz",
  "windows-x86_64": "Sharely-windows.exe",
};

/** Something else in the folder would be published too, so it is as wrong as a missing file. */
export function filesProblem(names) {
  const missing = INSTALLERS.filter((name) => !names.includes(name));
  const unknown = names.filter((name) => !INSTALLERS.includes(name));
  if (missing.length > 0) return `missing: ${missing.join(", ")}`;
  if (unknown.length > 0) return `not expected: ${unknown.join(", ")}`;
  return null;
}

/** latest.json, which every installed app reads. */
export function updateManifest({ version, date, signatures }) {
  const platforms = Object.entries(UPDATES).map(([platform, file]) => [
    platform,
    {
      signature: signatures[file],
      url: `${REPOSITORY}/releases/download/v${version}/${file}`,
    },
  ]);
  return { version, pub_date: date, platforms: Object.fromEntries(platforms) };
}

/** In the form that `sha256sum --check` reads. */
export function checksums(files) {
  return files
    .map(({ name, data }) => `${createHash("sha256").update(data).digest("hex")}  ${name}\n`)
    .join("");
}

function sign(file, version) {
  const cli = fileURLToPath(
    new URL("../apps/desktop/node_modules/@tauri-apps/cli/tauri.js", import.meta.url),
  );
  execFileSync(process.execPath, [cli, "signer", "sign", "--app-version", version, file], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  const signature = readFileSync(`${file}.sig`, "utf8").trim();
  rmSync(`${file}.sig`);
  return signature;
}

function publicKey() {
  const config = new URL("../apps/desktop/src-tauri/tauri.conf.json", import.meta.url);
  return JSON.parse(readFileSync(config, "utf8")).plugins.updater.pubkey;
}

export function prepare({ folder, version, key = publicKey(), date = new Date().toISOString() }) {
  const problem = filesProblem(readdirSync(folder));
  if (problem) throw new Error(`The files of the release are wrong. ${problem}`);
  const signatures = {};
  for (const name of Object.values(UPDATES)) {
    const path = join(folder, name);
    signatures[name] = sign(path, version);
    // With a key that the apps do not know, nobody could ever update from the installed version.
    const refused = problemOf({
      file: readFileSync(path),
      signature: signatures[name],
      publicKey: key,
      version,
    });
    if (refused) throw new Error(`Installed apps would refuse ${name}: ${refused}`);
  }
  const manifest = updateManifest({ version, date, signatures });
  writeFileSync(join(folder, "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  const names = readdirSync(folder).sort();
  const files = names.map((name) => ({ name, data: readFileSync(join(folder, name)) }));
  writeFileSync(join(folder, "SHA256SUMS"), checksums(files));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [folder, version] = process.argv.slice(2);
  if (!folder || !/^\d+\.\d+\.\d+$/.test(version ?? "")) {
    console.error("Usage: node scripts/release-files.mjs <folder> <version>");
    process.exit(1);
  }
  try {
    prepare({ folder: resolve(folder), version });
    console.log(`The files of ${version} are signed.`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
