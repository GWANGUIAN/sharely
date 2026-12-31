// Builds what people download into src-tauri/target/installer: an .exe on Windows, and on macOS a
// .dmg and the archive that installed apps update themselves with.
//
// --release refuses to build without the certificate that every release has to be signed with.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { makeDmg } from "./dmg.mjs";

const desktop = join(import.meta.dirname, "..");
const target = join(desktop, "src-tauri/target");
const out = join(target, "installer");
const OWN_CERTIFICATE = "Sharely";
const parameters = process.argv.slice(2);
const isRelease = parameters.includes("--release");
const others = parameters.filter((each) => each !== "--release");

// Nothing of an earlier build may end up in a release.
for (const each of ["release/bundle", "installer"])
  rmSync(join(target, each), { recursive: true, force: true });
mkdirSync(out, { recursive: true });
if (process.platform === "darwin") buildForMac();
else buildForWindows();
console.log(`\n${out}`);

function buildForMac() {
  const identity = macIdentity();
  build(["--bundles", "app", ...others], { APPLE_SIGNING_IDENTITY: identity });
  const folder = join(target, "release/bundle/macos");
  makeDmg({ app: join(folder, "Sharely.app"), out: join(out, "Sharely-macos.dmg"), identity });
  const archive = join(out, "Sharely-macos.app.tar.gz");
  // Without the extra files that macOS adds for attributes. They would break the signature.
  execFileSync("tar", ["--no-mac-metadata", "-czf", archive, "-C", folder, "Sharely.app"]);
}

function buildForWindows() {
  // With a certificate for Windows: the command that signs a file, with %1 for its path.
  const { WINDOWS_SIGN_COMMAND: signCommand } = process.env;
  const signing = signCommand ? { bundle: { windows: { signCommand } } } : null;
  build([...(signing ? ["--config", JSON.stringify(signing)] : []), ...others]);
  const folder = join(target, "release/bundle/nsis");
  const [file, ...more] = readdirSync(folder).filter((name) => name.endsWith(".exe"));
  if (!file || more.length > 0) throw new Error(`expected one installer in ${folder}`);
  cpSync(join(folder, file), join(out, "Sharely-windows.exe"));
}

function build(options, variables = {}) {
  const cli = join(desktop, "node_modules/@tauri-apps/cli/tauri.js");
  execFileSync(process.execPath, [cli, "build", ...options], {
    cwd: desktop,
    stdio: "inherit",
    env: { ...process.env, ...variables },
  });
}

/**
 * A paid certificate can take over: Tauri notarizes once `APPLE_API_KEY` or `APPLE_ID` are set as
 * well.
 */
function macIdentity() {
  const { APPLE_SIGNING_IDENTITY: chosen } = process.env;
  if (chosen) return chosen;
  const found = execFileSync("security", ["find-identity", "-p", "codesigning"], {
    encoding: "utf8",
  });
  if (found.includes(`"${OWN_CERTIFICATE}"`)) return OWN_CERTIFICATE;
  const problem = `No certificate "${OWN_CERTIFICATE}" on this Mac. See M-18.`;
  // People would have to grant the permission and connect again.
  if (isRelease) throw new Error(problem);
  console.warn(`${problem} So this build is only for trying out.`);
  return "-";
}
