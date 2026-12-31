const RELEASE = "https://github.com/GWANGUIAN/sharely/releases/latest/download";

/** Names without a version, so that the address always leads to the newest one. */
const FILES = {
  android: "Sharely-android.apk",
  windows: "Sharely-windows.exe",
  macos: "Sharely-macos.dmg",
} as const;

type Build = keyof typeof FILES;
export const isBuild = (name: string): name is Build => Object.hasOwn(FILES, name);

/** Null while there is no such file, so that nobody ends up on an error page of GitHub. */
export async function downloadFrom(build: Build): Promise<Response | null> {
  const address = `${RELEASE}/${FILES[build]}`;
  try {
    const found = await fetch(address, { method: "HEAD", signal: AbortSignal.timeout(10_000) });
    if (found.status === 404) return null;
  } catch {
    // GitHub may still answer the person.
    return new Response(null, { status: 302, headers: { Location: address } });
  }
  return new Response(null, { status: 302, headers: { Location: address } });
}
