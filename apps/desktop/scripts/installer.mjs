// Builds the file that people download: an .exe on Windows, a .dmg on macOS.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const desktop = join(import.meta.dirname, "..");
const OWN_CERTIFICATE = "Sharely";
const isMac = process.platform === "darwin";

if (isMac) makeBackground();
execFileSync("pnpm", ["tauri", "build", ...process.argv.slice(2)], {
  cwd: desktop,
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, ...(isMac ? { APPLE_SIGNING_IDENTITY: macIdentity() } : {}) },
});

/**
 * A paid certificate can take over: Tauri reads `APPLE_SIGNING_IDENTITY` and `APPLE_CERTIFICATE`,
 * and notarizes once `APPLE_API_KEY` or `APPLE_ID` are set as well.
 */
function macIdentity() {
  const { APPLE_SIGNING_IDENTITY: chosen } = process.env;
  if (chosen) return chosen;
  const found = execFileSync("security", ["find-identity", "-p", "codesigning"], {
    encoding: "utf8",
  });
  if (found.includes(`"${OWN_CERTIFICATE}"`)) return OWN_CERTIFICATE;
  console.warn(
    `No certificate "${OWN_CERTIFICATE}" on this Mac, so this build is only for trying out: ` +
      "after the next one, macOS asks for the permission and the key again. See M-18.",
  );
  return "-";
}

/** Finder takes the sharp picture from a file that has both sizes. */
function makeBackground() {
  const source = join(desktop, "../../packages/brand/generated/dmg-background@2x.png");
  const folder = join(desktop, "src-tauri/target/dmg");
  mkdirSync(folder, { recursive: true });
  const sizes = [1, 2].map((scale) => {
    const [width, height] = [660 * scale, 400 * scale];
    const file = join(folder, `background-${scale}.png`);
    // As high as needed first, and then the sides that are too much go.
    run("sips", ["--resampleHeight", String(height), source, "--out", file]);
    if (widthOf(file) < width)
      run("sips", ["--resampleWidth", String(width), source, "--out", file]);
    run("sips", ["--cropToHeightWidth", String(height), String(width), file]);
    run("sips", [
      "-s",
      "dpiWidth",
      String(72 * scale),
      "-s",
      "dpiHeight",
      String(72 * scale),
      file,
    ]);
    return file;
  });
  run("tiffutil", ["-cathidpicheck", ...sizes, "-out", join(folder, "background.tiff")]);
}

function widthOf(file) {
  const answer = execFileSync("sips", ["-g", "pixelWidth", file], { encoding: "utf8" });
  return Number(/pixelWidth: (\d+)/.exec(answer)?.[1]);
}

function run(program, parameters) {
  execFileSync(program, parameters, { stdio: ["ignore", "ignore", "inherit"] });
}
