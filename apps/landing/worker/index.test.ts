import { afterEach, beforeEach, expect, test, vi } from "vitest";
import worker from "./index.ts";

const env = { VERSION: { id: "v1" } };
const get = (path: string) => worker.fetch(new Request(`https://sharely.stream${path}`), env);

const RELEASES = "https://github.com/GWANGUIAN/sharely/releases";
const file = (bytes: number) => () =>
  new Response(null, { headers: { "Content-Length": String(bytes) } });
const RELEASED: Record<string, () => Response> = {
  [`GET ${RELEASES}/latest/download/latest.json`]: () => Response.json({ version: "1.0.0" }),
  [`HEAD ${RELEASES}/download/v1.0.0/Sharely-windows.exe`]: file(6_694_672),
  [`HEAD ${RELEASES}/download/v1.0.0/Sharely-macos.dmg`]: file(7_960_170),
  [`HEAD ${RELEASES}/download/v1.0.0/Sharely-android.apk`]: file(7_549_180),
};

/** GitHub with these files and nothing else. */
function github(files: Record<string, () => Response>) {
  const ask = vi.fn(
    async (address: string, { method }: { method: string }) =>
      files[`${method} ${address}`]?.() ?? new Response("Not Found", { status: 404 }),
  );
  vi.stubGlobal("fetch", ask);
  return ask;
}

beforeEach(() => {
  const kept = new Map<string, Response>();
  const cache = {
    match: async (address: string) => kept.get(address)?.clone(),
    put: async (address: string, response: Response) => void kept.set(address, response),
  };
  vi.stubGlobal("caches", { open: async () => cache });
});
afterEach(() => vi.unstubAllGlobals());

test("tells the release which version runs", async () => {
  const response = await get("/healthz");
  expect(await response.json()).toEqual({ ok: true, version: "v1" });
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});

test("has no other addresses", async () => {
  expect((await get("/other")).status).toBe(404);
});

test("tells the newest version and the sizes of its files", async () => {
  github(RELEASED);
  const response = await get("/release.json");
  expect(await response.json()).toEqual({
    version: "1.0.0",
    sizes: { windows: 6_694_672, mac: 7_960_170, android: 7_549_180 },
  });
  expect(response.headers.get("Cache-Control")).toBe("public, max-age=300");
});

test("asks GitHub once for many visitors", async () => {
  const ask = github(RELEASED);
  await get("/release.json");
  const second = await get("/release.json?again");
  expect(await second.json()).toMatchObject({ version: "1.0.0" });
  expect(ask).toHaveBeenCalledTimes(4);
});

test.each<[string, Record<string, () => Response>]>([
  ["nothing is released yet", {}],
  [
    "the version is not one",
    { ...RELEASED, [`GET ${RELEASES}/latest/download/latest.json`]: () => Response.json({}) },
  ],
  [
    "a file is missing",
    {
      ...RELEASED,
      [`HEAD ${RELEASES}/download/v1.0.0/Sharely-macos.dmg`]: () =>
        new Response(null, { status: 404 }),
    },
  ],
  [
    "GitHub cannot be reached",
    {
      [`GET ${RELEASES}/latest/download/latest.json`]: () => {
        throw new TypeError("no network");
      },
    },
  ],
])("says nothing while %s, and asks again the next time", async (_, files) => {
  github(files);
  const response = await get("/release.json");
  expect(response.status).toBe(204);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  github(RELEASED);
  expect((await get("/release.json")).status).toBe(200);
});
