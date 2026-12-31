import { latestRelease } from "./latest-release.ts";

export interface LandingEnv {
  VERSION: { id: string };
}

/** How long a new release may take to show up on the page. */
const FIVE_MINUTES = "public, max-age=300";

/** Only these two addresses come here. The pages are plain files. */
export default {
  async fetch(request: Request, env: LandingEnv): Promise<Response> {
    const { origin, pathname } = new URL(request.url);
    if (pathname === "/healthz") {
      return Response.json(
        { ok: true, version: env.VERSION.id },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    // Without what follows the "?", which could otherwise get around the cache.
    if (pathname === "/release.json") return releaseAnswer(`${origin}${pathname}`);
    return new Response("Not found", { status: 404 });
  },
};

async function releaseAnswer(address: string): Promise<Response> {
  const cache = await caches.open("release");
  const known = await cache.match(address);
  if (known) return known;
  const release = await latestRelease();
  // Not kept, so that the first release and the end of a failure show up at once.
  if (!release)
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  const answer = Response.json(release, { headers: { "Cache-Control": FIVE_MINUTES } });
  await cache.put(address, answer.clone());
  return answer;
}
