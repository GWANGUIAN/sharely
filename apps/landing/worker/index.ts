export interface LandingEnv {
  VERSION: { id: string };
}

/** Only `/healthz` comes here, for the check after a release. The pages are plain files. */
export default {
  fetch(request: Request, env: LandingEnv): Response {
    if (new URL(request.url).pathname !== "/healthz") {
      return new Response("Not found", { status: 404 });
    }
    return Response.json(
      { ok: true, version: env.VERSION.id },
      { headers: { "Cache-Control": "no-store" } },
    );
  },
};
