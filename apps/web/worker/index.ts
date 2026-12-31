import { resolveLocale } from "@sharely/i18n";
import { isPage } from "../sw/routes.ts";
import { downloadFrom, isBuild } from "./downloads.ts";
import { secure } from "./headers.ts";
import { androidPage, notReadyPage, oldSystemPage } from "./pages.ts";

export interface WebEnv {
  ASSETS: { fetch(request: Request | URL): Promise<Response> };
  VERSION: { id: string };
  RELAY: string;
}

const NEVER = "no-store";
/** Asks each time whether there is a newer version. */
const ALWAYS_CHECK = "no-cache";
/** `private`, so that no cache on the way hands a file of the web app to an Android phone. */
const FOREVER = "private, max-age=31536000, immutable";
const DAY = "private, max-age=86400";

/** One address for all: the web app for iPhones, a guide for computers, one button for Android. */
export default {
  async fetch(request: Request, env: WebEnv): Promise<Response> {
    const url = new URL(request.url);
    // Only local work has a relay without encryption, and there the pages have none either.
    if (url.protocol === "http:" && env.RELAY.startsWith("https:")) {
      url.protocol = "https:";
      return new Response(null, { status: 301, headers: { Location: url.href } });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return secure(new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } }), env);
    }
    const response = await answer(request, env);
    return secure(response, env);
  },
};

async function answer(request: Request, env: WebEnv): Promise<Response> {
  const { pathname } = new URL(request.url);
  const locale = resolveLocale(languagesOf(request));
  if (pathname === "/healthz") {
    return withCache(Response.json({ ok: true, version: env.VERSION.id }), NEVER);
  }
  const build = pathname.replace("/download/", "");
  if (pathname.startsWith("/download/") && isBuild(build)) {
    return withCache((await downloadFrom(build)) ?? html(notReadyPage(locale), 404), NEVER);
  }
  if (isAndroid(request)) {
    return withCache(isPage(pathname) ? html(androidPage(locale)) : notFound(), NEVER);
  }
  if (isPage(pathname)) {
    if (isOldIphone(request)) return withCache(html(oldSystemPage(locale)), NEVER);
    const page = await env.ASSETS.fetch(new URL("/index.html", request.url));
    return withCache(page, ALWAYS_CHECK);
  }
  const file = pathname === "/index.html" ? notFound() : await env.ASSETS.fetch(request);
  // 304 is an answer too, to a browser that has the file already.
  if (!file.ok && file.status !== 304) return withCache(notFound(), NEVER);
  if (pathname.startsWith("/assets/")) return withCache(file, FOREVER);
  return withCache(file, pathname.endsWith(".png") ? DAY : ALWAYS_CHECK);
}

/** Every browser on Android says so, unless the person asked for the page of a computer. */
function isAndroid({ headers }: Request): boolean {
  const platform = headers.get("Sec-CH-UA-Platform") ?? "";
  return /android/i.test(platform) || /android/i.test(headers.get("User-Agent") ?? "");
}

/** Before iOS 16.4 there are no notifications for web apps, and our scripts do not even start. */
function isOldIphone({ headers }: Request): boolean {
  const [, major, minor] =
    /(?:iPhone|CPU) OS (\d+)_(\d+)/.exec(headers.get("User-Agent") ?? "") ?? [];
  return Number(major) < 16 || (Number(major) === 16 && Number(minor) < 4);
}

const languagesOf = ({ headers }: Request): string[] =>
  (headers.get("Accept-Language") ?? "").split(",").map((part) => part.split(";")[0]?.trim() ?? "");

const notFound = () => new Response("Not found", { status: 404 });

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });

function withCache(response: Response, cacheControl: string): Response {
  const copy = new Response(response.body, response);
  copy.headers.set("Cache-Control", cacheControl);
  copy.headers.set("Vary", "User-Agent, Sec-CH-UA-Platform, Accept-Language");
  return copy;
}
