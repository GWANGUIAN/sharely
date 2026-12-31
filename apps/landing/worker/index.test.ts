import { expect, test } from "vitest";
import worker from "./index.ts";

const env = { VERSION: { id: "v1" } };

test("tells the release which version runs", async () => {
  const response = worker.fetch(new Request("https://sharely.stream/healthz"), env);
  expect(await response.json()).toEqual({ ok: true, version: "v1" });
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});

test("has no other addresses", () => {
  expect(worker.fetch(new Request("https://sharely.stream/other"), env).status).toBe(404);
});
