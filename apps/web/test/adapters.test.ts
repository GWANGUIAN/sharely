import encodeQR from "qr";
import { expect, test } from "vitest";
import { loadDecoder } from "../src/adapters/camera.ts";
import { createClipboard } from "../src/adapters/clipboard.ts";

const copied = (parts: Record<string, string>) => ({
  types: Object.keys(parts),
  getType: async (type: string) => new Blob([parts[type] ?? ""], { type }),
});
const reading = (...items: ReturnType<typeof copied>[]) =>
  createClipboard({
    read: async () => items as unknown as ClipboardItems,
    writeText: async () => undefined,
  });

test("reads text before anything else, and links that come without text", async () => {
  const rich = copied({ "text/html": "<b>hi</b>", "text/plain": "hi" });
  expect(await reading(rich).read()).toMatchObject({
    value: { content: { kind: "text", text: "hi" } },
  });
  const link = copied({ "text/uri-list": "https://example.com" });
  expect(await reading(link).read()).toMatchObject({
    value: { content: { kind: "text", text: "https://example.com" } },
  });
  const image = copied({ "image/png": "bytes" });
  expect(await reading(image).read()).toMatchObject({
    value: { content: { kind: "image", mime: "image/png" } },
  });
});

test("tells an empty clipboard, an unknown content and a refusal apart", async () => {
  expect(await reading().read()).toEqual({ ok: false, error: "empty" });
  const other = copied({ "web application/x-other": "?" });
  expect(await reading(other).read()).toEqual({ ok: false, error: "unsupported" });
  const refused = createClipboard({
    read: () => Promise.reject(new DOMException("no", "NotAllowedError")),
    writeText: () => Promise.reject(new DOMException("no", "NotAllowedError")),
  });
  expect(await refused.read()).toEqual({ ok: false, error: "denied" });
  expect(await refused.write({ kind: "text", text: "x" })).toEqual({ ok: false, error: "denied" });
});

test("finds the code of another device in a picture, and nothing where there is none", async () => {
  const link = `https://app.sharely.stream/pair#${"a1B2".repeat(20)}`;
  const modules = encodeQR(link, "raw", { border: 4 });
  const scale = 6;
  const width = modules.length * scale;
  const data = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const isDark = modules[Math.floor(y / scale)]?.[Math.floor(x / scale)];
      if (isDark) data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  }
  const read = await loadDecoder();
  const picture = { data, width, height: width, colorSpace: "srgb" } as ImageData;
  expect(read(picture)).toBe(link);
  const blank = { ...picture, data: new Uint8ClampedArray(data.length).fill(200) } as ImageData;
  expect(read(blank)).toBeNull();
});
