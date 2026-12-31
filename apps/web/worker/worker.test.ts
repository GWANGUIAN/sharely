import { afterEach, expect, test, vi } from "vitest";
import worker, { type WebEnv } from "./index.ts";

const ANDROID = "Mozilla/5.0 (Linux; Android 13; SM-G986N) AppleWebKit/537.36 Chrome/143.0 Mobile";
const SAMSUNG = "Mozilla/5.0 (Linux; Android 13; SAMSUNG SM-G986N) SamsungBrowser/29.0 Mobile";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Version/27.3 Safari/604.1";
const files = new Map([
  ["/index.html", "the app"],
  ["/assets/app-1234.js", "script"],
  ["/sw.js", "worker"],
  ["/manifest.webmanifest", "{}"],
]);
const env: WebEnv = {
  RELAY: "https://relay.sharely.stream",
  VERSION: { id: "v1" },
  ASSETS: {
    async fetch(request) {
      const { pathname } = new URL(request instanceof Request ? request.url : request);
      const file = files.get(pathname);
      return file === undefined ? new Response(null, { status: 404 }) : new Response(file);
    },
  },
};
const get = (path: string, headers: Record<string, string> = { "User-Agent": IPHONE }) =>
  worker.fetch(new Request(`https://app.sharely.stream${path}`, { headers }), env);

afterEach(() => vi.unstubAllGlobals());

test.each([
  { "User-Agent": ANDROID },
  { "User-Agent": SAMSUNG },
  { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64)", "Sec-CH-UA-Platform": '"Android"' },
])("Android gets one button and no file of the web app: %j", async (headers) => {
  for (const path of ["/", "/pair"]) {
    const page = await get(path, headers);
    const text = await page.text();
    expect(page.status).toBe(200);
    expect(page.headers.get("Cache-Control")).toBe("no-store");
    expect(text.match(/<a /g)).toHaveLength(1);
    expect(text).toContain('href="/download/android"');
    expect(text).not.toMatch(/<script|assets|manifest/);
  }
  for (const path of [...files.keys(), "/pwa-192.png", "/nothing"]) {
    expect((await get(path, headers)).status, path).toBe(404);
  }
});

test("the Android page speaks the language of the phone", async () => {
  const page = await get("/", { "User-Agent": ANDROID, "Accept-Language": "ko-KR,ko;q=0.9" });
  expect(await page.text()).toContain("앱 다운로드");
  expect(await (await get("/", { "User-Agent": ANDROID })).text()).toContain("Download the app");
});

test.each([
  ["15_2", true],
  ["16_3_1", true],
  ["16_4", false],
  ["17_0", false],
  ["18_7", false],
])("iOS %s is too old for the app: %s", async (version, isOld) => {
  const userAgent = `Mozilla/5.0 (iPhone; CPU iPhone OS ${version} like Mac OS X) Safari/604.1`;
  const page = await get("/pair", { "User-Agent": userAgent });
  const text = await page.text();
  expect(text.includes("Update your iPhone")).toBe(isOld);
  // The scripts of the app do not even start there.
  if (isOld) expect(text).not.toContain("<script");
});

test("others get the app, which is checked for a new version each time", async () => {
  for (const path of ["/", "/pair", "/?from=link"]) {
    const page = await get(path);
    expect(await page.text()).toBe("the app");
    expect(page.headers.get("Cache-Control")).toBe("no-cache");
    expect(page.headers.get("Vary")).toContain("User-Agent");
  }
  expect((await get("/sw.js")).headers.get("Cache-Control")).toBe("no-cache");
  const script = await get("/assets/app-1234.js");
  expect(script.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable");
  const missing = await get("/assets/old.js");
  expect([missing.status, missing.headers.get("Cache-Control")]).toEqual([404, "no-store"]);
  expect((await get("/index.html")).status).toBe(404);
});

test("an address without encryption leads to the one with it", async () => {
  const answer = await worker.fetch(new Request("http://app.sharely.stream/pair?a=1"), env);
  expect(answer.status).toBe(301);
  expect(answer.headers.get("Location")).toBe("https://app.sharely.stream/pair?a=1");
  const local = { ...env, RELAY: "http://localhost:8787" };
  expect((await worker.fetch(new Request("http://localhost:8790/"), local)).status).toBe(200);
});

test("every answer is locked down", async () => {
  for (const path of ["/", "/nothing", "/healthz"]) {
    const { headers } = await get(path);
    const policy = headers.get("Content-Security-Policy") ?? "";
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("https://relay.sharely.stream wss://relay.sharely.stream");
    expect(policy).toMatch(/script-src 'self';/);
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Strict-Transport-Security")).toBeTruthy();
  }
  const request = new Request("https://app.sharely.stream/", { method: "POST" });
  expect((await worker.fetch(request, env)).status).toBe(405);
});

test("a download goes to the newest release, or says that there is none", async () => {
  const github = vi.fn(async () => new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", github);
  const none = await get("/download/android", { "User-Agent": ANDROID });
  expect(none.status).toBe(404);
  expect(await none.text()).toContain("nothing to download yet");

  github.mockResolvedValue(new Response(null, { status: 200 }));
  const found = await get("/download/macos");
  expect(found.status).toBe(302);
  expect(found.headers.get("Location")).toBe(
    "https://github.com/GWANGUIAN/sharely/releases/latest/download/Sharely-macos.dmg",
  );
  expect((await get("/download/toString")).status).toBe(404);
});
