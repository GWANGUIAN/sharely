// Makes the .dmg without Finder, so that it also works for an account that nobody is logged in to.
// Tauri leaves the background and the places of the icons out there.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const desktop = join(import.meta.dirname, "..");
const brand = join(desktop, "../../packages/brand");

/** `identity` is what `codesign` calls the certificate. `-` for none. */
export function makeDmg({ app, out, identity }) {
  const work = mkdtempSync(join(tmpdir(), "sharely-dmg-"));
  try {
    const content = join(work, "content");
    mkdirSync(join(content, ".background"), { recursive: true });
    run("ditto", [app, join(content, "Sharely.app")]);
    symlinkSync("/Applications", join(content, "Applications"));
    makeBackground(work, join(content, ".background/background.tiff"));
    // Refers to the names above and to the one of the volume below. Made by dmg-layout.py.
    cpSync(join(import.meta.dirname, "dmg-layout.ds_store"), join(content, ".DS_Store"));
    cpSync(join(brand, "icons/app-icon.icns"), join(content, ".VolumeIcon.icns"));
    const draft = join(work, "draft.dmg");
    const volume = ["-volname", "Sharely", "-fs", "HFS+", "-format", "UDRW"];
    run("hdiutil", ["create", ...volume, "-srcfolder", content, draft]);
    // That the volume has an icon of its own can only be said on the volume.
    const mount = join(work, "volume");
    run("hdiutil", ["attach", "-nobrowse", "-noautoopen", "-mountpoint", mount, draft]);
    try {
      run("xcrun", ["SetFile", "-a", "C", mount]);
    } finally {
      run("hdiutil", ["detach", "-force", mount]);
    }
    rmSync(out, { force: true });
    run("hdiutil", ["convert", draft, "-format", "UDZO", "-imagekey", "zlib-level=9", "-o", out]);
    run("codesign", ["--sign", identity, out]);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** Finder takes the sharp picture from a file that has both sizes. */
function makeBackground(work, out) {
  const source = join(brand, "generated/dmg-background@2x.png");
  const sizes = [1, 2].map((scale) => {
    const [width, height] = [660 * scale, 400 * scale];
    const file = join(work, `background-${scale}.png`);
    // As high as needed first, and then the sides that are too much go.
    run("sips", ["--resampleHeight", String(height), source, "--out", file]);
    if (widthOf(file) < width)
      run("sips", ["--resampleWidth", String(width), source, "--out", file]);
    run("sips", ["--cropToHeightWidth", String(height), String(width), file]);
    const dots = String(72 * scale);
    run("sips", ["-s", "dpiWidth", dots, "-s", "dpiHeight", dots, file]);
    return file;
  });
  run("tiffutil", ["-cathidpicheck", ...sizes, "-out", out]);
}

function widthOf(file) {
  const answer = execFileSync("sips", ["-g", "pixelWidth", file], { encoding: "utf8" });
  return Number(/pixelWidth: (\d+)/.exec(answer)?.[1]);
}

function run(program, parameters) {
  execFileSync(program, parameters, { stdio: ["ignore", "ignore", "inherit"] });
}
