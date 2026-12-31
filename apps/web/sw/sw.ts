/// <reference no-default-lib="true" />
import { resolveLocale, translate } from "@sharely/i18n";
import { ACTIVATE } from "./messages.ts";
import { cacheNames, isPage, isRuntimeFile } from "./routes.ts";

declare const self: ServiceWorkerGlobalScope;
/** Filled in by the build, see `vite.config.ts`. */
declare const __VERSION__: string;
declare const __FILES__: readonly string[];

const { app, fonts } = cacheNames(__VERSION__);

self.addEventListener("install", (event) => {
  // All files or none: a version with a missing part must never run.
  event.waitUntil(caches.open(app).then((cache) => cache.addAll(["/", ...__FILES__])));
});

self.addEventListener("message", ({ data }) => {
  if (data === ACTIVATE) void self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  const tidy = async () => {
    for (const name of await caches.keys()) {
      if (name !== app && name !== fonts) await caches.delete(name);
    }
    await self.clients.claim();
  };
  event.waitUntil(tidy());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    if (isPage(url.pathname)) event.respondWith(fromCache(app, "/", request));
  } else if (__FILES__.includes(url.pathname)) {
    event.respondWith(fromCache(app, url.pathname, request));
  } else if (isRuntimeFile(url.pathname)) {
    event.respondWith(keep(request));
  }
});

async function fromCache(cache: string, key: string, request: Request): Promise<Response> {
  const saved = await (await caches.open(cache)).match(key);
  // iOS can clear the cache of an app that was not used for long.
  return saved ?? fetch(request);
}

/** Fonts come in many small parts, and only those that a text needs are kept. */
async function keep(request: Request): Promise<Response> {
  const cache = await caches.open(fonts);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

/**
 * Says only that something arrived. The page has the keys and the saved items, and two parts that
 * change them at once could lose something. iOS takes the permission away from an app that gets a
 * push without showing a notification, so this must not depend on anything that can fail.
 */
self.addEventListener("push", (event) => {
  const locale = resolveLocale(self.navigator.languages);
  const shown = self.registration.showNotification("Sharely", {
    body: translate(locale, "webPush.arrived"),
    tag: "arrived",
    icon: "/pwa-192.png",
  });
  event.waitUntil(shown);
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const open = async () => {
    const [page] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (page) await page.focus();
    else await self.clients.openWindow("/");
  };
  event.waitUntil(open());
});
