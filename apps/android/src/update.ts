import { err, ok, type Result } from "@sharely/core";
import * as z from "zod/mini";

const LATEST = "https://api.github.com/repos/GWANGUIAN/sharely/releases/latest";
const WAIT_MS = 10_000;

const release = z.object({
  tag_name: z.string(),
  assets: z.array(z.object({ name: z.string(), browser_download_url: z.url() })),
});

export interface NewVersion {
  version: string;
  /** Of the file to install. */
  url: string;
}

const numbersOf = (version: string) =>
  /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number) ?? null;

export function isNewer(version: string, than: string): boolean {
  const [a, b] = [numbersOf(version), numbersOf(than)];
  if (!a || !b) return false; // Such as a preview, which nobody should get by accident.
  const index = a.findIndex((part, at) => part !== b[at]);
  return index >= 0 && (a[index] ?? 0) > (b[index] ?? 0);
}

/** Looks at the releases on GitHub. Null when this is the latest version. */
export async function findUpdate(
  current: string,
  ask: typeof fetch = fetch,
): Promise<Result<NewVersion | null, "unavailable">> {
  try {
    const answer = await ask(LATEST, { signal: AbortSignal.timeout(WAIT_MS) });
    if (answer.status === 404) return ok(null); // Nothing has been released yet.
    const read = release.safeParse(await answer.json());
    if (!answer.ok || !read.success) return err("unavailable");
    const { tag_name: tag, assets } = read.data;
    const file = assets.find(({ name }) => name.endsWith(".apk"));
    if (!file || !isNewer(tag, current)) return ok(null);
    return ok({ version: tag.replace(/^v/, ""), url: file.browser_download_url });
  } catch {
    return err("unavailable"); // No network, no answer in time, or not JSON.
  }
}
