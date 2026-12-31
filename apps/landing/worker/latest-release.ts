import * as z from "zod/mini";
import { type Release, releaseSchema } from "../src/release.ts";

const RELEASES = "https://github.com/GWANGUIAN/sharely/releases";
const WAIT_MS = 10_000;

/** The files behind the buttons, see docs/architecture/release.md. */
const FILES = {
  windows: "Sharely-windows.exe",
  mac: "Sharely-macos.dmg",
  android: "Sharely-android.apk",
} as const;

const manifest = z.object({ version: releaseSchema.shape.version });

/**
 * The release that the download buttons lead to. Null while there is none, or if GitHub does not
 * answer. Reads the public files, because the API of GitHub allows only a few requests.
 */
export async function latestRelease(): Promise<Release | null> {
  try {
    const answer = await ask(`${RELEASES}/latest/download/latest.json`);
    if (!answer.ok) return null;
    const { version } = manifest.parse(await answer.json());
    // Of exactly this version, even if a newer one comes out in between.
    const sizeOf = async (file: string) => {
      const found = await ask(`${RELEASES}/download/v${version}/${file}`, "HEAD");
      return found.ok ? Number(found.headers.get("Content-Length")) : 0;
    };
    const [windows, mac, android] = await Promise.all([
      sizeOf(FILES.windows),
      sizeOf(FILES.mac),
      sizeOf(FILES.android),
    ]);
    return releaseSchema.parse({ version, sizes: { windows, mac, android } });
  } catch {
    return null; // The page then shows the buttons without these details.
  }
}

const ask = (address: string, method = "GET") =>
  fetch(address, { method, signal: AbortSignal.timeout(WAIT_MS) });
